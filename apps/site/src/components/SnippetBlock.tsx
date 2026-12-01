import { CopyButton } from './CopyButton';

interface SnippetBlockProps {
  text: string;
  label: string;
}

export function SnippetBlock({ text, label }: SnippetBlockProps) {
  return (
    <div className="snippet">
      <pre>
        <code>{text}</code>
      </pre>
      <CopyButton text={text} label={label} />
    </div>
  );
}
