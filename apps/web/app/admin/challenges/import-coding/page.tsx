'use client';

import Link from 'next/link';
import { useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { AuthGate } from '@/components/auth-gate';
import { ConsoleShell } from '@/components/console-shell';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Field } from '@/components/ui/input';
import { TextAreaField } from '@/components/ui/textarea';
import { SelectField } from '@/components/ui/select';
import { useToast } from '@/components/ui/toast';
import type { CompetitionListItem } from '@/lib/types';
import { api, ApiError, apiUrl } from '@/lib/api';
import { CATEGORY_OPTIONS, DIFFICULTIES, asOptions } from '@/lib/taxonomy';
import { cn } from '@/lib/cn';
import { patchDraft } from '@/lib/patch-draft';
import { alreadyInLibrary, countByKey } from '@/lib/duplicates';
import { challengeRoute, codingBody, debuggingBody } from '@/lib/debugging-payload';
import {
  codingVerdict,
  countUnavailable,
  debuggingVerdict,
  needsBrokenRun,
  retryAfterMs,
  type DryRunOutcome,
  type Verdict,
} from '@/lib/verdict';
import { contextFileNameError } from '@/lib/context-files';
import { settleVerdict, verifiedInputs } from '@/lib/verified-inputs';
import { createGate } from '@/lib/create-gate';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';

/// Review screen for a coding-question batch: a PDF of prose and a JSON sidecar
/// of code.
///
/// Mirrors the MCQ importer next door, with one addition that carries most of
/// the weight: a question cannot be imported until its reference solution has
/// been run against its own test cases on the real judge. There is no
/// edit-after-create anywhere in the challenges API, so this screen is the only
/// chance anyone gets to catch a bad question.

// ── the shapes the API returns ──────────────────────────────────────────────
// Declared here rather than shared: the monorepo has no shared types package,
// and the MCQ importer next door does the same.

type Warning =
  | 'MISSING_FIELD'
  | 'UNKNOWN_CATEGORY'
  | 'UNKNOWN_DIFFICULTY'
  | 'UNKNOWN_LANGUAGE'
  | 'BAD_POINTS'
  | 'DUPLICATE_QUESTION_ID'
  | 'UNCLOSED_QUESTION'
  | 'MISMATCHED_END_ID'
  | 'SHORT_STATEMENT'
  | 'CODE_BLOCK_IN_PDF'
  | 'NO_SIDECAR_ENTRY'
  | 'ORPHAN_SIDECAR_ENTRY'
  | 'NO_VISIBLE_TEST'
  | 'NO_HIDDEN_TEST'
  | 'LANGUAGE_WITHOUT_STARTER'
  | 'LANGUAGE_WITHOUT_SOLUTION'
  | 'STARTER_WITHOUT_LANGUAGE'
  | 'TRAILING_WHITESPACE'
  | 'NONDETERMINISM_SUSPECTED';

const WARNING_TEXT: Record<Warning, string> = {
  MISSING_FIELD: 'A required field is missing',
  UNKNOWN_CATEGORY: 'Category is not one of the platform categories',
  UNKNOWN_DIFFICULTY: 'Difficulty is not one of the levels',
  UNKNOWN_LANGUAGE: 'A declared language is not one the judge runs',
  BAD_POINTS: 'Points is not a whole number between 1 and 1000',
  DUPLICATE_QUESTION_ID: 'Two questions share this id',
  UNCLOSED_QUESTION: 'No END QUESTION line; this may be cut short',
  MISMATCHED_END_ID: 'The END QUESTION line names a different id',
  SHORT_STATEMENT: 'Statement is very short; check it parsed fully',
  CODE_BLOCK_IN_PDF: 'Code in the PDF was ignored; it belongs in the JSON',
  NO_SIDECAR_ENTRY: 'No entry in the JSON file for this question',
  ORPHAN_SIDECAR_ENTRY: 'In the JSON file but not in the PDF',
  NO_VISIBLE_TEST: 'No visible test case; the API will refuse this',
  NO_HIDDEN_TEST: 'No hidden test case; the API will refuse this',
  LANGUAGE_WITHOUT_STARTER: 'A declared language has no starter code',
  LANGUAGE_WITHOUT_SOLUTION: 'A declared language has no reference solution',
  STARTER_WITHOUT_LANGUAGE: 'Code supplied for a language this question does not offer',
  TRAILING_WHITESPACE: 'Trailing whitespace in an expected output',
  NONDETERMINISM_SUSPECTED: 'Looks like it may print something not derived from stdin',
};

interface SidecarCase {
  stdin: string;
  expectedOutput: string;
  isHidden: boolean;
  weight?: number;
}

interface Joined {
  index: number;
  id: string;
  prose: {
    title: string | null;
    points: number | null;
    statement: string | null;
    inputFormat: string | null;
    outputFormat: string | null;
    constraints: string | null;
  } | null;
  code: {
    starterCode: Record<string, string>;
    referenceSolution: Record<string, string>;
    limits?: { cpuTimeLimit?: number; memoryLimitKb?: number };
    testCases: SidecarCase[];
    bugReport?: string;
    failingTestOutput?: string;
    contextFiles?: Record<string, string>;
  } | null;
  category: string | null;
  difficulty: string | null;
  languages: string[];
  debugging: boolean;
  warnings: Warning[];
}

interface Preview {
  questions: Joined[];
  summary: { found: number; ready: number; needingAttention: number; skippedLines: number };
}

/// A draft is the editable working copy. Everything on the review screen may be
/// changed before import, because there is no way to change it afterwards.
interface Draft extends Joined {
  verdict: Verdict;
}

const hasTrailingSpace = (value: string) => /[ \t]+$/m.test(value);

export default function ImportCodingPage() {
  return (
    <AuthGate requireStaff>
      <ConsoleShell>
        <ImportCoding />
      </ConsoleShell>
    </AuthGate>
  );
}

function ImportCoding() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [pdf, setPdf] = useState<File | null>(null);
  const [sidecar, setSidecar] = useState<File | null>(null);
  const [verifyingAll, setVerifyingAll] = useState(false);
  const [summary, setSummary] = useState<Preview['summary'] | null>(null);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  // Always the latest list. verify() is called from a closure created when the
  // button was pressed, so reading `drafts` inside it meant a 25-draft pass
  // checked draft 15 against whatever draft 15 looked like a minute earlier.
  const draftsRef = useRef<Draft[]>([]);
  draftsRef.current = drafts;
  const [confirmingCreate, setConfirmingCreate] = useState(false);

  // Which competition this batch was written for. Filed on every question so a
  // bank of twenty-five can be found again; it does not stop another
  // competition's round from using them.
  const [competitionId, setCompetitionId] = useState('');

  const { data: competitions } = useQuery({
    queryKey: ['competitions'],
    queryFn: () => api<CompetitionListItem[]>('/competitions'),
  });

  const upload = useMutation({
    mutationFn: async () => {
      const body = new FormData();
      body.append('pdf', pdf as File);
      body.append('sidecar', sidecar as File);

      // FormData, so no Content-Type header: the browser must set the multipart
      // boundary itself. That is why this bypasses the shared api() helper.
      const res = await fetch(apiUrl('/challenges/import/coding-document'), {
        method: 'POST',
        credentials: 'include',
        body,
      });

      const payload = await res.json().catch(() => null);
      if (!res.ok) {
        throw new ApiError(res.status, payload?.code ?? 'ERROR', payload?.message ?? 'Upload failed');
      }
      return payload as Preview | { error: string };
    },
    onSuccess: (payload) => {
      if ('error' in payload) {
        // A malformed sidecar comes back as a sentence, not a status code: the
        // organizer has to forward it to whoever wrote the file.
        toast.error('The JSON file could not be read', payload.error);
        return;
      }
      setSummary(payload.summary);
      setDrafts(payload.questions.map((q) => ({ ...q, verdict: { state: 'unverified' } })));
    },
    onError: (error) => {
      toast.error('Could not read the files', error instanceof ApiError ? error.displayMessage : '');
    },
  });

  /// Any edit to code or a test case invalidates the verdict.
  ///
  /// This is what makes "everything is editable" safe. Without it an organizer
  /// could verify green, tidy an expected value, and import on the strength of a
  /// badge describing code that was never run.
  const patch = (index: number, change: Partial<Draft>, invalidates = false) =>
    setDrafts((current) =>
      patchDraft(current, index, change, invalidates ? { state: 'unverified' } : null),
    );

  const verify = async (index: number) => {
    const draft = draftsRef.current[index];
    if (!draft) return;
    const language = draft.languages[0];
    const fix = draft.code?.referenceSolution?.[language];

    if (!draft.code || !language || !fix) {
      patch(index, {
        verdict: { state: 'unavailable', reason: 'No reference solution to run.' },
      });
      return;
    }

    // A debugging question needs its BROKEN code run as well. Proving the fix
    // works says nothing about whether there is a bug to find: starter code
    // that happens to pass every case hands full marks to anyone who submits it
    // untouched, which is the one failure a reviewer cannot see by reading.
    const broken = draft.debugging ? draft.code.starterCode?.[language] : undefined;
    if (draft.debugging && !broken) {
      patch(index, {
        verdict: { state: 'unavailable', reason: 'No broken code to run.' },
      });
      return;
    }

    patch(index, { verdict: { state: 'verifying' } });

    // What is about to be run, remembered exactly. The wait below can last a
    // full minute, and an edit in that window resets the card to unverified;
    // the late result must not then write `passed` on top of code that was
    // never run. See lib/verified-inputs.ts.
    const fingerprint = verifiedInputs(draft);
    const settle = (verdict: Verdict) =>
      setDrafts((current) => settleVerdict(current, index, fingerprint, verdict));

    const testCases = draft.code.testCases.map((c) => ({
      stdin: c.stdin,
      expectedOutput: c.expectedOutput,
    }));
    const limits = draft.code.limits ?? {};
    const once = (sourceCode: string) =>
      api<DryRunOutcome>('/execution/dry-run', {
        method: 'POST',
        body: { language, sourceCode, testCases, ...limits },
      });

    // A bank of 25 debugging drafts costs 50 dry runs against a limit of 20 a
    // minute, so a 429 part-way through Verify all is the expected path, not an
    // edge case. Recording it as `unavailable` would be worse than useless:
    // `unavailable` imports, so the bug gate would silently not have run on
    // most of the bank. Wait out the window the server asked for instead.
    const dryRun = async (sourceCode: string) => {
      try {
        return await once(sourceCode);
      } catch (error) {
        const wait = retryAfterMs(error);
        if (wait === null) throw error;
        await new Promise((resolve) => setTimeout(resolve, wait));
        return once(sourceCode);
      }
    };

    try {
      const fixedRun = await dryRun(fix);

      // Grade the fix BEFORE spending a second call. A question whose own
      // reference solution fails is wrong whatever its broken code does, and
      // `failed` carries the failing case an author needs. Issuing the second
      // call anyway meant a throw on it replaced that `failed` with
      // `unavailable` -- which imports.
      if (!broken || !needsBrokenRun(fixedRun, true)) {
        settle(codingVerdict(fixedRun));
        return;
      }

      settle(debuggingVerdict(fixedRun, await dryRun(broken)));
    } catch (error) {
      settle({
        state: 'unavailable',
        reason: error instanceof ApiError ? error.displayMessage : 'The judge could not be reached.',
      });
    }
  };

  const verifyAll = async () => {
    if (verifyingAll) return;
    setVerifyingAll(true);
    try {
      await verifyEach();
    } finally {
      setVerifyingAll(false);
    }
  };

  const verifyEach = async () => {
    // Sequential, like the create loop: each verification is a batch of Judge0
    // submissions, and the endpoint is throttled to 20 a minute. A debugging
    // question spends two of those twenty, because its broken code is run as
    // well, so a batch of debugging drafts gets through half as many per minute.
    for (let i = 0; i < draftsRef.current.length; i += 1) {
      const state = draftsRef.current[i].verdict.state;
      // `verifying` too: a card the organizer started by hand is already
      // spending its two dry runs, and a second pass over it doubles that.
      if (state === 'passed' || state === 'verifying') continue;
      await verify(i);
    }
  };

  // What the library already holds, keyed the same way the library itself
  // keys it. Prevention rather than cleanup: pressing Create twice creates
  // nothing the second time.
  const { data: library } = useQuery({
    queryKey: ['admin-challenges'],
    queryFn: () => api<{ type: string; title: string }[]>('/challenges'),
  });

  const alreadyHere = useMemo(() => {
    const counts = countByKey(library ?? []);
    return (draft: Draft) =>
      alreadyInLibrary(counts, { debugging: draft.debugging, title: draft.prose?.title });
  }, [library]);

  const importable = useMemo(
    () =>
      drafts.filter(
        (d) =>
          d.prose &&
          d.code &&
          (d.verdict.state === 'passed' || d.verdict.state === 'unavailable') &&
          !d.warnings.includes('NO_VISIBLE_TEST') &&
          !d.warnings.includes('NO_HIDDEN_TEST') &&
          !alreadyHere(d),
      ),
    [drafts, alreadyHere],
  );

  const duplicateCount = useMemo(() => drafts.filter(alreadyHere).length, [drafts, alreadyHere]);

  const blocked = drafts.length - importable.length;

  // Importable, but nothing confirmed. For a coding question that means the fix
  // was not checked; for a debugging question it also means nothing checked
  // that there is a bug to find. Counted separately because the footer used to
  // fold these into "Ready to import".
  const unchecked = useMemo(
    () => countUnavailable(importable.map((d) => d.verdict)),
    [importable],
  );

  // Anything mid-run, whether from Verify all or from a card's own button.
  const anyVerifying = verifyingAll || drafts.some((d) => d.verdict.state === 'verifying');
  const gate = createGate({
    verifying: anyVerifying,
    unchecked,
    importable: importable.length,
  });

  const create = useMutation({
    mutationFn: async () => {
      let ok = 0;
      const skipped = duplicateCount;
      const created: number[] = [];
      const failures: string[] = [];

      // Sequential on purpose: a partial failure must be reportable, and the
      // rate limiter would reject a burst of parallel creates.
      for (const draft of importable) {
        try {
          // A debugging question and a coding question arrive in the same two
          // files and differ only by the presence of a bug report, but they are
          // created through different endpoints under different field names.
          // Posting every draft to /challenges/coding created debugging
          // questions as coding challenges and silently discarded the bug
          // report, the failing output and the context files.
          await api(challengeRoute(draft), {
            method: 'POST',
            body: draft.debugging
              ? debuggingBody(draft, competitionId)
              : codingBody(draft, competitionId),
          });
          ok += 1;
          created.push(draft.index);
        } catch (err) {
          failures.push(
            `${draft.id}: ${err instanceof ApiError ? err.displayMessage : 'failed'}`,
          );
        }
      }

      return { ok, failures, skipped, created };
    },
    onSuccess: ({ ok, failures, skipped, created }) => {
      queryClient.invalidateQueries({ queryKey: ['admin-challenges'] });
      if (failures.length === 0) {
        toast.success(
          `Created ${ok} ${ok === 1 ? 'challenge' : 'challenges'}`,
          skipped > 0
            ? `${skipped} were already in the library and were left alone. The rest are drafts; publish when ready.`
            : 'They are in the library as drafts. Publish when ready.',
        );
        setDrafts([]);
        setSummary(null);
        return;
      }

      // Drop what landed and keep what did not, so pressing Create again sends
      // only the failures. Left whole, a retry after a mid-batch failure
      // re-created everything that had already succeeded.
      const landed = new Set(created);
      setDrafts((current) => current.filter((d) => !landed.has(d.index)));

      toast.error(
        `Created ${ok}, ${failures.length} refused`,
        `${failures.slice(0, 3).join(' · ')}. Only the refused are still listed.`,
      );
    },
  });

  return (
    <>
      <header className="mb-6">
        <Link
          href="/admin/challenges"
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-dim hover:text-ink"
        >
          <ArrowLeft aria-hidden size={14} />
          Back to the challenge library
        </Link>
        <h1 className="mt-3 text-2xl">Import coding problems and bug hunts</h1>
        <p className="mt-2 max-w-prose text-[14px] leading-relaxed text-ink-dim">
          Two files: the questions as a PDF or .docx, and the JSON sidecar holding the code and
          test cases. Nothing is created until each question has been run against its own tests
          on the judge.
        </p>
        <p className="mt-2 max-w-prose text-[14px] leading-relaxed text-ink-dim">
          Both kinds arrive through this one screen, because they are the same two files. A
          question whose sidecar entry carries a <strong className="text-ink">bug report</strong>{' '}
          becomes a <strong className="text-ink">bug hunt</strong>: its starter code is the broken
          source rather than a scaffold, and it is verified twice over, once to prove the fix
          works and once to prove the bug bites.
        </p>
      </header>

      <section className="panel hairline mb-6 p-4 sm:p-5">
        <div className="grid gap-4 sm:grid-cols-2">
          <FilePick
            label="Questions, as a PDF or .docx"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            file={pdf}
            onPick={setPdf}
          />
          <FilePick
            label="Code and tests, as JSON"
            accept=".json,application/json"
            file={sidecar}
            onPick={setSidecar}
          />
        </div>

        <Button
          className="mt-4"
          loading={upload.isPending}
          // Replacing the list mid-pass is what let a verdict land on a
          // different question; the fingerprint now refuses that, but starting
          // it at all is still never what the organizer meant.
          disabled={!pdf || !sidecar || anyVerifying}
          onClick={() => upload.mutate()}
        >
          Read the files
        </Button>
      </section>

      {summary && (
        <section className="panel hairline mb-5 flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Stat label="Found" value={summary.found} />
          <Stat label="Clean" value={summary.ready} />
          <Stat label="Need attention" value={summary.needingAttention} tone="warn" />
          <Stat label="Ready to import" value={importable.length} tone="success" />
          {unchecked > 0 && <Stat label="Unchecked" value={unchecked} tone="warn" />}

          <div className="ml-auto flex gap-2">
            {/* Disabled while a pass is running. A rate-limit wait is a full
                minute of no visible progress, and the natural response to that
                is to press the button again -- which started a second loop
                over the same drafts, doubled the dry-run spend, and caused
                more of the 429s the wait exists to absorb. */}
            <Button
              size="sm"
              variant="secondary"
              loading={verifyingAll}
              disabled={verifyingAll}
              onClick={verifyAll}
            >
              {verifyingAll ? 'Verifying…' : 'Verify all'}
            </Button>
          </div>
        </section>
      )}

      {summary && summary.found === 0 && (
        <div className="panel hairline p-6 text-center">
          <p className="text-[15px]">No questions found in that document.</p>
          <p className="mx-auto mt-2 max-w-prose text-[13.5px] leading-relaxed text-ink-dim">
            The parser looks for lines reading{' '}
            <code className="font-mono text-ink">=== QUESTION q1 ===</code>. If the document uses
            headings or a table instead, the markers do not survive extraction.{' '}
            {summary.skippedLines > 0 && `${summary.skippedLines} lines were read but unattributed.`}
          </p>
        </div>
      )}

      <div className="space-y-4">
        {drafts.map((draft, index) => (
          <QuestionCard
            key={`${draft.id}-${index}`}
            draft={draft}
            duplicate={alreadyHere(draft)}
            locked={verifyingAll}
            onPatch={(change, invalidates) => patch(index, change, invalidates)}
            onVerify={() => verify(index)}
          />
        ))}
      </div>

      {drafts.length > 0 && (
        <div className="sticky bottom-0 mt-6 flex flex-wrap items-center gap-3 border-t border-line bg-surface-0/95 py-4 backdrop-blur">
          <p className="text-[14px] text-ink-dim">
            <span className="text-ink">{importable.length}</span> of {drafts.length} ready
            {duplicateCount > 0 && (
              <span className="text-warn">
                {' '}
                · {duplicateCount} already in the library, so{' '}
                {duplicateCount === 1 ? 'it' : 'they'} will be skipped
              </span>
            )}
            {blocked > 0 && (
              <span className="text-ink-faint">
                {' '}
                · {blocked} still {blocked === 1 ? 'needs' : 'need'} verifying or fixing
              </span>
            )}
            {/* Counted here and not only in the summary strip, which has
                scrolled out of sight by the time there are 25 cards. These
                WILL be created: `unavailable` is importable on purpose,
                because the judge is often unreachable. The organizer should
                still know the gate did not run on them. */}
            {unchecked > 0 && (
              <span className="text-warn">
                {' '}
                · {unchecked} {unchecked === 1 ? 'was' : 'were'} never run on the judge
              </span>
            )}
          </p>
          {/* Beside the Create button, because it applies to everything that
              button is about to make. */}
          <div className="ml-auto w-full sm:w-60">
            <SelectField
              label=""
              options={[
                { value: '', label: 'Shared library' },
                ...(competitions ?? []).map((c) => ({ value: c.id, label: c.name })),
              ]}
              value={competitionId}
              onChange={(e) => setCompetitionId(e.target.value)}
            />
          </div>
          <Button
            loading={create.isPending}
            // Blocked while anything is running: Create took a snapshot of
            // whatever had been checked so far while the pass kept writing
            // verdicts underneath it.
            disabled={gate.blocked}
            onClick={() => (gate.confirm ? setConfirmingCreate(true) : create.mutate())}
          >
            {anyVerifying
              ? 'Verifying…'
              : `Create ${importable.length} ${importable.length === 1 ? 'challenge' : 'challenges'}`}
          </Button>
        </div>
      )}

      <ConfirmDialog
        open={confirmingCreate}
        title={`Create ${importable.length} without checking ${unchecked}?`}
        // Says what will happen and what cannot be undone. `unavailable` imports
        // on purpose, because the judge is often unreachable, but the cost of
        // that is not the same for a bug hunt as for a coding problem.
        description={gate.confirm ?? ''}
        confirmLabel={`Create ${importable.length} anyway`}
        cancelLabel="Go back and verify"
        destructive={false}
        loading={create.isPending}
        onCancel={() => setConfirmingCreate(false)}
        onConfirm={() => {
          setConfirmingCreate(false);
          create.mutate();
        }}
      />
    </>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' | 'success' }) {
  return (
    <div>
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">{label}</p>
      <p
        className={cn(
          'mt-0.5 font-mono text-lg tabular-nums',
          tone === 'warn' && value > 0 && 'text-warn',
          tone === 'success' && value > 0 && 'text-success',
        )}
      >
        {value}
      </p>
    </div>
  );
}

function FilePick({
  label,
  accept,
  file,
  onPick,
}: {
  label: string;
  accept: string;
  file: File | null;
  onPick: (file: File | null) => void;
}) {
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium text-ink-dim">{label}</p>
      <input
        type="file"
        accept={accept}
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
        className="block w-full text-[13px] text-ink-dim file:mr-3 file:border file:border-line-bright file:bg-surface-2 file:px-3 file:py-1.5 file:font-mono file:text-[11px] file:uppercase file:tracking-[0.08em] file:text-ink-dim"
      />
      {file && (
        <p className="mt-1.5 font-mono text-[11px] text-ink-faint">
          {file.name} · {(file.size / 1024).toFixed(0)} KB
        </p>
      )}
    </div>
  );
}

function VerdictBadge({ verdict }: { verdict: Verdict }) {
  if (verdict.state === 'verifying') return <Badge tone="neutral">Running on the judge…</Badge>;
  if (verdict.state === 'passed')
    return <Badge tone="success">Verified · {verdict.passed} of {verdict.total}</Badge>;
  if (verdict.state === 'failed')
    return <Badge tone="danger">Failed · {verdict.passed} of {verdict.total}</Badge>;
  if (verdict.state === 'bug-absent')
    return <Badge tone="danger">No bug · broken code passes all {verdict.total}</Badge>;
  if (verdict.state === 'unavailable') return <Badge tone="warn">Not checked</Badge>;
  return <Badge tone="neutral">Unverified</Badge>;
}

function QuestionCard({
  draft,
  duplicate,
  locked,
  onPatch,
  onVerify,
}: {
  draft: Draft;
  /// Already in the library, so the commit leaves it out.
  duplicate: boolean;
  /// A Verify all pass is running. A card's own Verify would spend its dry runs
  /// a second time and race the pass for the last write.
  locked: boolean;
  onPatch: (change: Partial<Draft>, invalidates?: boolean) => void;
  onVerify: () => void;
}) {
  const [open, setOpen] = useState(false);
  // Held here rather than in the draft: a half-typed filename is not part of
  // the question, and putting it in the draft would mark the draft edited.
  const [newFileName, setNewFileName] = useState('');
  const prose = draft.prose;
  const code = draft.code;
  const newFileNameError = contextFileNameError(newFileName, code?.contextFiles ?? {});

  const setProse = (change: Partial<NonNullable<Draft['prose']>>) =>
    onPatch({ prose: prose ? { ...prose, ...change } : prose });

  /// Bug report, failing output and context files are shown to the participant
  /// but never run, so editing one does NOT invalidate the verdict. Only the
  /// code and the test cases do, because only those change what was verified.
  const setEvidence = (change: Partial<NonNullable<Draft['code']>>) => {
    if (!code) return;
    onPatch({ code: { ...code, ...change } }, false);
  };

  const setContextFile = (name: string, contents: string | null) => {
    if (!code) return;
    const next = { ...(code.contextFiles ?? {}) };
    if (contents === null) delete next[name];
    else next[name] = contents;
    setEvidence({ contextFiles: next });
  };

  const setCase = (i: number, change: Partial<SidecarCase>) => {
    if (!code) return;
    onPatch(
      {
        code: {
          ...code,
          testCases: code.testCases.map((c, j) => (j === i ? { ...c, ...change } : c)),
        },
      },
      // Editing a case invalidates the verdict: the thing that was verified is
      // no longer the thing that would be imported.
      true,
    );
  };

  return (
    <article
      className={cn(
        'panel hairline overflow-hidden',
        draft.verdict.state === 'failed' && 'border-danger/45',
        draft.warnings.length > 0 && draft.verdict.state !== 'failed' && 'border-warn/40',
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line bg-surface-2 px-4 py-2.5">
        <span className="font-mono text-[11px] uppercase tracking-[0.12em] text-ink-faint">
          {draft.id}
        </span>
        <Badge tone="neutral">{draft.debugging ? 'Debugging' : 'Coding'}</Badge>
        <VerdictBadge verdict={draft.verdict} />
        {duplicate && <Badge tone="warn">Already in the library, will be skipped</Badge>}

        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="ghost" onClick={() => setOpen(!open)}>
            {open ? 'Collapse' : 'Review'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            loading={draft.verdict.state === 'verifying'}
            disabled={locked}
            onClick={onVerify}
          >
            Verify
          </Button>
        </div>
      </div>

      <div className="p-4">
        <p className="text-[15px]">{prose?.title ?? <em className="text-ink-faint">No title</em>}</p>

        {draft.warnings.length > 0 && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {draft.warnings.map((w) => (
              <Badge key={w} tone="warn">
                {WARNING_TEXT[w]}
              </Badge>
            ))}
          </div>
        )}

        {draft.verdict.state === 'failed' && (
          <p className="mt-2.5 border border-danger/40 bg-danger/10 px-3 py-2 text-[13px] text-danger">
            The reference solution does not pass its own tests. {draft.verdict.firstFailure}. Either
            the solution or the expected output is wrong, and importing it would put a broken
            question in front of participants.
          </p>
        )}

        {draft.verdict.state === 'unavailable' && (
          <p className="mt-2.5 border border-warn/40 bg-warn/10 px-3 py-2 text-[13px] text-warn">
            {draft.verdict.reason} This question has not been judged either way. It can still be
            imported, but nothing has confirmed it works.
          </p>
        )}

        {open && (
          <div className="mt-4 space-y-4 border-t border-line pt-4">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field
                label="Title"
                value={prose?.title ?? ''}
                onChange={(e) => setProse({ title: e.target.value })}
              />
              <SelectField
                label="Category"
                options={CATEGORY_OPTIONS}
                value={draft.category ?? ''}
                onChange={(e) => onPatch({ category: e.target.value })}
              />
              <SelectField
                label="Difficulty"
                options={asOptions(DIFFICULTIES)}
                value={draft.difficulty ?? ''}
                onChange={(e) => onPatch({ difficulty: e.target.value })}
              />
            </div>

            {draft.debugging ? (
              <div className="space-y-4 border-t border-line pt-4">
                <p className="font-mono text-[10px] uppercase tracking-[0.13em] text-ink-faint">
                  The evidence · what the participant gets in place of a statement
                </p>

                <TextAreaField
                  label="Bug report"
                  className="min-h-24"
                  value={code?.bugReport ?? ''}
                  onChange={(e) => setEvidence({ bugReport: e.target.value })}
                />

                <TextAreaField
                  label="Failing test output"
                  className="min-h-24 font-mono text-[12.5px]"
                  value={code?.failingTestOutput ?? ''}
                  onChange={(e) => setEvidence({ failingTestOutput: e.target.value })}
                />

                <div className="border-t border-line pt-4">
                  <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.13em] text-ink-faint">
                    Context files · read-only, shown beside the bug
                  </p>
                  <div className="space-y-2">
                    {Object.entries(code?.contextFiles ?? {}).map(([name, contents]) => (
                      <div key={name} className="border border-line">
                        <p className="flex items-center gap-2 border-b border-line bg-surface-2 px-3 py-1.5">
                          <span className="font-mono text-[11px] text-ink-dim">{name}</span>
                          <span className="ml-auto">
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setContextFile(name, null)}
                            >
                              Remove
                            </Button>
                          </span>
                        </p>
                        <div className="p-2">
                          <TextAreaField
                            label=""
                            className="min-h-20 font-mono text-[12.5px]"
                            value={contents}
                            onChange={(e) => setContextFile(name, e.target.value)}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={newFileNameError !== null}
                        onClick={() => {
                          setContextFile(newFileName.trim(), '');
                          setNewFileName('');
                        }}
                      >
                        Add a file
                      </Button>
                      <span className="inline-block w-56 align-middle">
                        <Field
                          label=""
                          aria-label="New context file name"
                          placeholder="RULES.md"
                          value={newFileName}
                          onChange={(e) => setNewFileName(e.target.value)}
                        />
                      </span>
                    </div>
                    {/* Shown only once something has been typed, so an empty
                        field does not read as an error. Adding a name that is
                        already here used to replace its contents with an empty
                        string, and RULES.md -- the name this placeholder
                        suggests -- is the one file every question in the bank
                        has. */}
                    {newFileName.trim() !== '' && newFileNameError !== null && (
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-warn">
                        {newFileNameError}
                      </p>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <>
                <TextAreaField
                  label="Statement"
                  className="min-h-28"
                  value={prose?.statement ?? ''}
                  onChange={(e) => setProse({ statement: e.target.value })}
                />

                <div className="grid gap-3 sm:grid-cols-2">
                  <TextAreaField
                    label="Input format"
                    className="min-h-20 font-mono text-[12.5px]"
                    value={prose?.inputFormat ?? ''}
                    onChange={(e) => setProse({ inputFormat: e.target.value })}
                  />
                  <TextAreaField
                    label="Output format"
                    className="min-h-20 font-mono text-[12.5px]"
                    value={prose?.outputFormat ?? ''}
                    onChange={(e) => setProse({ outputFormat: e.target.value })}
                  />
                </div>
              </>
            )}

            {code && (
              <div>
                <p className="mb-2 font-mono text-[10px] uppercase tracking-[0.13em] text-ink-faint">
                  Test cases · editing one clears the verification
                </p>
                <div className="space-y-2">
                  {code.testCases.map((c, i) => (
                    <div key={i} className="border border-line">
                      <p className="flex items-center gap-2 border-b border-line bg-surface-2 px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-ink-faint">
                        Case {i + 1}
                        <span className={c.isHidden ? 'text-warn' : 'text-brand-bright'}>
                          {c.isHidden ? 'hidden' : 'visible'}
                        </span>
                        {hasTrailingSpace(c.expectedOutput) && (
                          <span className="ml-auto text-danger">trailing whitespace</span>
                        )}
                      </p>
                      <div className="grid sm:grid-cols-2">
                        <TextAreaField
                          label="stdin"
                          className="min-h-20 rounded-none border-0 font-mono text-[12px]"
                          value={c.stdin}
                          onChange={(e) => setCase(i, { stdin: e.target.value })}
                        />
                        <TextAreaField
                          label="expected output"
                          className="min-h-20 rounded-none border-0 font-mono text-[12px]"
                          value={c.expectedOutput}
                          onChange={(e) => setCase(i, { expectedOutput: e.target.value })}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}
