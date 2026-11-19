'use client';

import { useState } from 'react';
import { CheckCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { useFinishSegment } from '@/lib/hooks';
import { useRoundClock } from '@/lib/use-round-clock';
import { useToast } from '@/components/ui/toast';
import { describeError } from '@/lib/api';
import { SEGMENT_LABEL } from '@/lib/taxonomy';
import { unansweredNote } from '@/lib/unanswered';
import type { ChallengeType } from '@/lib/types';

/// Closes this part of the round, so the next one can be started.
///
/// Only one part of a round is timed at a time, so without this somebody who
/// finishes the coding problem in ten of their forty-five minutes is held there
/// for thirty-five — unable to start the bug hunt, and with nothing to do.
///
/// Answering the last question closes the question set by itself
/// (`McqService.closeAttemptIfFinished`). There is no equivalent for code: a
/// participant may submit once and keep improving it, so "has submitted
/// everything" is not the same as "is finished". Hence the button.
///
/// Confirmed, because it is irreversible and forfeits whatever time is left.
export function FinishPart({
  roundId,
  segment,
  unanswered,
}: {
  roundId: string;
  segment: ChallengeType;
  /// Questions not yet answered, for the question set. Said in the confirmation
  /// so finishing early is a decision made with the number in front of them.
  unanswered?: number;
}) {
  const [confirming, setConfirming] = useState(false);
  const clock = useRoundClock(roundId, segment);
  const finish = useFinishSegment(roundId);
  const toast = useToast();

  // Nothing to close: an untimed part has no clock, and one already finished or
  // expired has nothing left to give up.
  if (!clock.isTimed || !clock.started || clock.closed) return null;

  const name = (SEGMENT_LABEL[segment] ?? segment).toLowerCase();
  const left = clock.remainingMs === null ? null : Math.round(clock.remainingMs / 60000);

  return (
    <>
      <Button
        variant="secondary"
        icon={<CheckCheck />}
        onClick={() => setConfirming(true)}
      >
        I am done with the {name}
      </Button>

      <ConfirmDialog
        open={confirming}
        title={`Finish the ${name}?`}
        // The cost stated in the units they are looking at. "You will lose your
        // remaining time" is true but abstract; "22 minutes" is the decision.
        description={
          unansweredNote(unanswered) +
          (left && left > 0
            ? `This closes the ${name} and gives up the ${left} ${
                left === 1 ? 'minute' : 'minutes'
              } you have left on it. You cannot reopen it, and anything not submitted is not counted. The other parts of this round become startable.`
            : `This closes the ${name}. You cannot reopen it, and anything not submitted is not counted.`)
        }
        confirmLabel="Finish this part"
        // Not destructive styling: this is a deliberate step forward in the
        // round, not a deletion. The cost is stated in the description.
        destructive={false}
        loading={finish.isPending}
        onCancel={() => setConfirming(false)}
        onConfirm={() =>
          finish.mutate(segment, {
            onSuccess: () => {
              setConfirming(false);
              toast.success(
                'Part finished',
                'You can start another part of this round now.',
              );
            },
            onError: (error) => {
              const { title, detail } = describeError(error, 'Could not finish this part');
              toast.error(title, detail);
            },
          })
        }
      />
    </>
  );
}
