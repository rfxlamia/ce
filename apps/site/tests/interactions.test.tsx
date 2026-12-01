import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { App } from '../src/App';
import { OutcomeTabs } from '../src/components/OutcomeTabs';
import { SnippetBlock } from '../src/components/SnippetBlock';
import { createFakeClipboard, type FakeClipboard } from './helpers/clipboard';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('outcome tabs', () => {
  it('selects SKIPPED first and hides the other panels', () => {
    render(<OutcomeTabs />);
    expect(screen.getAllByRole('tab')).toHaveLength(3);
    expect(screen.getByRole('tab', { name: 'SKIPPED' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'EVIDENCED' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tab', { name: 'UNSUPPORTED' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
    expect(screen.getAllByRole('tabpanel', { hidden: true })).toHaveLength(3);
    expect(screen.getByRole('tabpanel', { name: 'SKIPPED' }).hasAttribute('hidden')).toBe(false);
    const panels = screen.getAllByRole('tabpanel', { hidden: true });
    expect(panels.map((p) => p.hasAttribute('hidden'))).toEqual([false, true, true]);
  });

  it('activates a tab by click', () => {
    render(<OutcomeTabs />);
    fireEvent.click(screen.getByRole('tab', { name: 'EVIDENCED' }));
    expect(screen.getByRole('tab', { name: 'EVIDENCED' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tab', { name: 'SKIPPED' }).getAttribute('aria-selected')).toBe('false');
    expect(screen.getByRole('tabpanel', { name: 'EVIDENCED' })).toBeTruthy();
  });

  // Tabs are native <button> elements. A browser turns Enter (keydown) and Space (keyup)
  // into a click on a focused button; happy-dom does not, so the test dispatches the key
  // events and then the click the browser would synthesize.
  it.each([
    ['Enter', 'keyDown'],
    [' ', 'keyUp'],
  ] as const)('activates a tab with the %j key', (key, phase) => {
    render(<OutcomeTabs />);
    const tab = screen.getByRole('tab', { name: 'UNSUPPORTED' });
    tab.focus();
    fireEvent[phase](tab, { key });
    fireEvent.click(tab);
    expect(tab.getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel', { name: 'UNSUPPORTED' })).toBeTruthy();
    expect(screen.getAllByRole('tabpanel')).toHaveLength(1);
  });
});

describe('copy buttons', () => {
  let clipboard: FakeClipboard;

  beforeEach(() => {
    clipboard = createFakeClipboard('resolve');
    clipboard.install();
  });
  afterEach(() => {
    clipboard.restore();
  });

  it('renders Copy ce.yml once, Copy workflow once and Copy install once, as plain buttons', () => {
    render(<App />);
    expect(screen.getAllByRole('button', { hidden: true, name: 'Copy ce.yml' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Copy workflow' })).toHaveLength(1);
    expect(screen.getAllByRole('button', { name: 'Copy install' })).toHaveLength(1);
    const copyButtons = screen
      .getAllByRole('button', { hidden: true })
      .filter((b) => /^Copy /.test(b.textContent ?? ''));
    expect(copyButtons).toHaveLength(3);
    for (const b of copyButtons) {
      expect(b.getAttribute('type')).toBe('button');
      expect(b.hasAttribute('aria-label')).toBe(false);
    }
  });

  it('starts with an empty status element', () => {
    render(<SnippetBlock text="x" label="Copy workflow" />);
    const button = screen.getByRole('button', { name: 'Copy workflow' });
    const status = button.nextElementSibling as HTMLElement;
    expect(status.getAttribute('aria-live')).toBe('polite');
    expect(status.textContent).toBe('');
  });

  it('shows "Copied" after a successful write', async () => {
    render(<SnippetBlock text="x" label="Copy workflow" />);
    const button = screen.getByRole('button', { name: 'Copy workflow' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.nextElementSibling?.textContent).toBe('Copied');
    expect(clipboard.calls).toEqual(['x']);
  });

  it('shows "Copy failed" when the write is rejected', async () => {
    clipboard.setMode('reject');
    render(<SnippetBlock text="x" label="Copy workflow" />);
    const button = screen.getByRole('button', { name: 'Copy workflow' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.nextElementSibling?.textContent).toBe('Copy failed. Select the text and copy it by hand.');
  });

  it('shows "Copy failed" when the clipboard is absent', async () => {
    clipboard.setMode('absent');
    render(<SnippetBlock text="x" label="Copy workflow" />);
    const button = screen.getByRole('button', { name: 'Copy workflow' });
    await act(async () => {
      fireEvent.click(button);
    });
    expect(button.nextElementSibling?.textContent).toBe('Copy failed. Select the text and copy it by hand.');
  });
});
