import { cn } from '@/lib/cn';
import { LANGUAGE_LABELS } from '@/lib/taxonomy';
import type { Language } from '@/lib/types';

/// Which language the answer is written in. Buttons are 44px tall because this is
/// pressed with a thumb, and the row scrolls sideways rather than wrapping if a
/// round allows more languages than fit.
export function LanguageSwitch({
  languages,
  language,
  onLanguage,
}: Readonly<{
  languages: Language[];
  language: Language;
  onLanguage: (language: Language) => void;
}>) {
  return (
    <div
      role="group"
      aria-label="Language"
      className="inline-flex max-w-full overflow-x-auto rounded-full border border-line bg-surface-1 p-0.5"
    >
      {languages.map((lang) => (
        <button
          key={lang}
          type="button"
          aria-pressed={language === lang}
          onClick={() => onLanguage(lang)}
          className={cn(
            'min-h-10 shrink-0 rounded-full px-4 text-[13.5px] font-medium transition-colors duration-150',
            language === lang ? 'bg-brand text-white' : 'text-ink-dim hover:text-ink',
          )}
        >
          {LANGUAGE_LABELS[lang] ?? lang}
        </button>
      ))}
    </div>
  );
}
