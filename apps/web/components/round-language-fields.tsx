'use client';

import { ALL_LANGUAGES, LANGUAGE_LABELS } from '@/lib/taxonomy';
import { cn } from '@/lib/cn';

/// Which languages a round accepts code in.
///
/// One copy, shared by the create and edit forms. It was written out twice,
/// with different wording and a different surface colour in each, which is how
/// the create form came to warn that an empty selection blocks submissions
/// while the edit form said it in half as many words.
///
/// Only rendered when the round plans coding or debugging work: a round of
/// questions has nothing to submit in a language. The caller decides that, via
/// `plansCode`, because the caller is the one holding the plan.
export function RoundLanguageFields({
  value,
  onChange,
}: {
  value: string[];
  onChange: (languages: string[]) => void;
}) {
  return (
    <fieldset className="rounded-xl border border-line bg-surface-1 p-4">
      <legend className="px-1 text-[13px] font-medium text-ink-dim">Allowed languages</legend>
      <p className="mb-3 text-[13px] text-ink-faint">
        Participants may only submit in a language you select here. Every one is verified
        against the judge.
      </p>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ALL_LANGUAGES.map((lang) => {
          const checked = value.includes(lang);
          return (
            <label
              key={lang}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 text-[13px] transition-colors',
                checked
                  ? 'border-brand bg-brand/10 text-ink'
                  : 'border-line text-ink-dim hover:border-line-bright',
              )}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() =>
                  onChange(checked ? value.filter((l) => l !== lang) : [...value, lang])
                }
                className="size-4 accent-[var(--color-brand)]"
              />
              {LANGUAGE_LABELS[lang]}
            </label>
          );
        })}
      </div>

      {value.length === 0 && (
        <p className="mt-2.5 text-[13px] text-warn">
          Select at least one, or participants cannot submit anything.
        </p>
      )}
    </fieldset>
  );
}
