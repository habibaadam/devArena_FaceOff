import { Injectable } from '@nestjs/common';
import { Subject, defer, filter, finalize, map, type Observable } from 'rxjs';
import type { StageItem } from './stage-item';

export type StageEvent = { type: 'activity'; item: StageItem } | { type: 'ping' };

/// In-process fan-out for the audience stream. Single API instance only: a
/// second instance would neither see nor deliver the other's events.
@Injectable()
export class StageBus {
  private readonly events = new Subject<{ competitionId: string; ev: StageEvent }>();
  private readonly listeners = new Map<string, number>();

  publish(competitionId: string, ev: StageEvent): void {
    this.events.next({ competitionId, ev });
  }

  stream(competitionId: string): Observable<StageEvent> {
    return defer(() => {
      this.listeners.set(competitionId, (this.listeners.get(competitionId) ?? 0) + 1);
      return this.events.pipe(
        filter((e) => e.competitionId === competitionId),
        map((e) => e.ev),
        finalize(() => this.release(competitionId)),
      );
    });
  }

  hasSubscribers(competitionId: string): boolean {
    return (this.listeners.get(competitionId) ?? 0) > 0;
  }

  private release(competitionId: string): void {
    const left = (this.listeners.get(competitionId) ?? 0) - 1;
    if (left > 0) this.listeners.set(competitionId, left);
    else this.listeners.delete(competitionId);
  }
}
