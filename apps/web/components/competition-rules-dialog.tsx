'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import type { Competition, CompetitionListItem } from '@/lib/types';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long' });

interface Clause {
  heading: string;
  body: string;
}

/// The rules a competitor is actually held to.
///
/// Every clause describes something the server enforces, so this is a statement
/// of the system's behaviour rather than a document somebody has to remember to
/// keep in step with it. Where a rule depends on the competition's own settings
/// the value is read from the competition; where a setting is not configured
/// yet, the clause is left out rather than guessed at.
function clausesFor(competition: Competition | CompetitionListItem): Clause[] {
  const maxTeamSize = 'maxTeamSize' in competition ? competition.maxTeamSize : null;
  const opens = competition.registrationOpensAt;
  const closes = competition.registrationClosesAt;

  const clauses: Clause[] = [];

  if (opens || closes) {
    clauses.push({
      heading: 'Entry',
      body: [
        opens ? `Registration opens on ${DATE.format(new Date(opens))}.` : null,
        closes ? `It closes on ${DATE.format(new Date(closes))}.` : null,
        'Entries are not accepted after it closes, and the window is enforced by the server rather than by the page.',
      ]
        .filter(Boolean)
        .join(' '),
    });
  }

  clauses.push({
    heading: 'Teams',
    body: [
      maxTeamSize
        ? `A team may hold up to ${maxTeamSize} members.`
        : 'Teams may be formed freely until the competition starts.',
      'You may belong to one team at a time across every competition that has not finished. Anyone who enters without a team competes as a team of one, created in their own name.',
      'Membership is fixed the moment the competition goes live, and stays fixed afterwards: teams cannot be joined, left or disbanded once results exist.',
    ].join(' '),
  });

  clauses.push({
    heading: 'The clock',
    body:
      "Each round's time limit belongs to the competitor, not to the round. Your clock starts when you press Start and runs whether or not the page is open. " +
      'When it reaches zero whatever you have is submitted and the round closes for you. The server decides what is late, using its own time.',
  });

  clauses.push({
    heading: 'Answers and submissions',
    body:
      'Multiple-choice questions take one graded answer each, with no changes afterwards, and the options are ordered differently for every competitor. ' +
      'Code is executed in a sandbox with no network access against test cases you are never shown, and partial progress earns partial credit.',
  });

  clauses.push({
    heading: 'Scoring',
    body:
      'Nothing the browser sends is trusted as a score. Every point is computed on the server from what was recorded, and no interface writes to the leaderboard. ' +
      'Round weights combine into one final score. Ties break on challenges completed, then on total time, then on who got there first.',
  });

  clauses.push({
    heading: 'Conduct',
    body:
      'Work submitted under your account is taken to be yours. Sharing answers, accounts or sessions during a round is grounds for removal from the competition, ' +
      'and the organizer’s decision on any dispute is final.',
  });

  return clauses;
}

/// The rules, presented as the terms they are.
///
/// Deliberately plain: numbered clauses, a rule between each, no illustration
/// and no colour beyond the one accent. Somebody reading this is deciding
/// whether the result can be trusted, and decoration would work against that.
export function CompetitionRulesDialog({
  competition,
  open,
  onClose,
}: {
  competition: Competition | CompetitionListItem;
  open: boolean;
  onClose: () => void;
}) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (open) closeRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
        return;
      }

      if (event.key !== 'Tab') return;

      // Focus stays inside the dialog; tabbing out to the page behind a modal
      // leaves keyboard users somewhere they cannot see.
      const focusable = panelRef.current?.querySelectorAll<HTMLElement>(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      );
      if (!focusable || focusable.length === 0) return;

      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  const clauses = clausesFor(competition);

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-surface-0/80 p-4 backdrop-blur-sm sm:p-8"
          initial={reduceMotion ? { opacity: 1 } : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.16 }}
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) onClose();
          }}
        >
          <motion.div
            ref={panelRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="rules-title"
            className="my-auto w-full max-w-2xl border border-line bg-surface-1"
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          >
            <header className="flex items-start justify-between gap-4 border-b border-line px-6 py-5">
              <div className="min-w-0">
                <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
                  Competition rules
                </p>
                <h2
                  id="rules-title"
                  className="mt-2 font-display text-[22px] leading-tight font-extrabold tracking-[-0.025em]"
                >
                  {competition.name}
                </h2>
              </div>

              <button
                ref={closeRef}
                type="button"
                onClick={onClose}
                aria-label="Close the rules"
                className="-mr-2 -mt-1 grid size-9 shrink-0 place-items-center text-ink-faint transition-colors hover:text-ink"
              >
                <X aria-hidden size={18} strokeWidth={2} />
              </button>
            </header>

            <ol className="max-h-[62vh] overflow-y-auto">
              {clauses.map((clause, index) => (
                <li key={clause.heading} className="border-b border-line px-6 py-5 last:border-b-0">
                  <div className="flex gap-4">
                    <span className="shrink-0 font-mono text-[12px] tabular-nums text-live">
                      {String(index + 1).padStart(2, '0')}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-dim">
                        {clause.heading}
                      </h3>
                      <p className="mt-2 text-[14px] leading-relaxed text-ink-dim">{clause.body}</p>
                    </div>
                  </div>
                </li>
              ))}
            </ol>

            <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-line px-6 py-4">
              <p className="font-mono text-[11px] tracking-[0.08em] text-ink-faint">
                Enforced by the platform, not by agreement.
              </p>
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </footer>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
