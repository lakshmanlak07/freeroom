/**
 * Minimal Markdown for FreeRoom's own legal pages: # headings, paragraphs, "- " lists and
 * **bold**. Renders React elements (never innerHTML), so it is safe even if the text changes.
 */
import { Fragment, type ReactNode } from 'react';

function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith('**') && part.endsWith('**') ? (
        <strong key={i}>{part.slice(2, -2)}</strong>
      ) : (
        <Fragment key={i}>{part}</Fragment>
      ),
    );
}

export function Markdown({ source }: { source: string }) {
  const blocks = source.trim().split(/\n{2,}/);
  return (
    <>
      {blocks.map((b, i) => {
        if (b.startsWith('# ')) {
          return (
            <h1 key={i} className="text-3xl font-bold">
              {inline(b.slice(2))}
            </h1>
          );
        }
        if (b.startsWith('## ')) {
          return (
            <h2 key={i} className="mt-8 text-xl font-bold">
              {inline(b.slice(3))}
            </h2>
          );
        }
        if (b.startsWith('- ')) {
          return (
            <ul key={i} className="mt-3 list-disc space-y-2 pl-5">
              {b.split('\n- ').map((li, j) => (
                <li key={j}>{inline(li.replace(/^- /, ''))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="mt-3">
            {inline(b.replace(/\n/g, ' '))}
          </p>
        );
      })}
    </>
  );
}
