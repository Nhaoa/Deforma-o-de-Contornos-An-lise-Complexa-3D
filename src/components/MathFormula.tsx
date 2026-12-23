import { useMemo } from 'react';
import katex from 'katex';

interface MathFormulaProps {
  latex: string;
  display?: boolean;
  size?: 'md' | 'lg' | 'xl';
  className?: string;
  ariaLabel?: string;
}

export function MathFormula({
  latex,
  display = false,
  size = 'md',
  className = '',
  ariaLabel,
}: MathFormulaProps) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        strict: false,
      });
    } catch {
      return latex;
    }
  }, [latex, display]);

  const sizeClass = size === 'xl' ? 'katex-xl' : size === 'lg' ? 'katex-lg' : '';

  return (
    <span
      className={`inline-block max-w-full align-middle ${sizeClass} ${className}`}
      aria-label={ariaLabel}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
