import { useEffect, useState } from 'react';
import { runDarkroom } from '../lib/darkroom';
import { applyTheme, currentTheme, onThemeChange } from '../lib/theme';
import type { Theme } from '../lib/theme';

export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme>(currentTheme);

  useEffect(() => onThemeChange(() => setTheme(currentTheme())), []);

  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="bar-button"
      aria-label={`Switch to ${next} theme`}
      onClick={() => runDarkroom(() => applyTheme(next))}
    >
      {next === 'dark' ? 'Dark' : 'Light'}
    </button>
  );
}
