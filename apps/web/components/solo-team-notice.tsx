'use client';

import Link from 'next/link';
import { ArrowRight } from 'lucide-react';

/// What happens to somebody who enters a competition without a team.
///
/// Shared by both round gates so the two cannot drift apart — the wording of a
/// consequence is the thing most likely to be edited in one place and forgotten
/// in the other.
export function SoloTeamNotice({ competitionId }: { competitionId: string }) {
  return (
    <div className="rounded-xl border border-warn/35 bg-warn/[0.07] p-4">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-warn">
        You have no team
      </p>

      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-dim">
        Start now and you compete alone: a team in your own name is created for you, and your
        points count towards it on the team board.
      </p>

      <p className="mt-2 text-[13.5px] leading-relaxed text-ink-dim">
        Joining an existing team first is the better move if you have the time — you can still do
        that while the competition is running.
      </p>

      <Link
        href={`/competitions/${competitionId}`}
        className="mt-3 inline-flex items-center gap-1.5 text-[13.5px] font-medium text-brand-bright hover:underline"
      >
        Browse teams in this competition
        <ArrowRight aria-hidden size={14} strokeWidth={2} />
      </Link>
    </div>
  );
}
