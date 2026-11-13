import { Injectable, type OnModuleDestroy } from '@nestjs/common';
import { Subject, defer, filter, finalize, map, take, type Observable } from 'rxjs';
import type { StageItem } from './stage-item';

export type StageEvent = { type: 'activity'; item: StageItem } | { type: 'ping' };

/// In-process fan-out for the audience stream. Single API instance only: a
/// second instance would neither see nor deliver the other's events.
@Injectable()
export class StageBus implements OnModuleDestroy {
  private readonly events = new Subject<{ competitionId: string; ev: StageEvent }>();
  /// A competition id to end its streams, or null to end them all.
  private readonly closes = new Subject<string | null>();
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

  close(competitionId: string): void {
    this.closes.next(competitionId);
  }

  /// Emits once, then completes, when this competition's streams must end.
  closing(competitionId: string): Observable<void> {
    return this.closes.pipe(
      filter((id) => id === null || id === competitionId),
      take(1),
      map(() => undefined),
    );
  }

  /// Open streams would otherwise hold a graceful shutdown open indefinitely.
  onModuleDestroy(): void {
    this.closes.next(null);
  }

  hasSubscribers(competitionId: string): boolean {
    return (this.listeners.get(competitionId) ?? 0) > 0;
  }

  hasAnySubscribers(): boolean {
    return this.listeners.size > 0;
  }

  private release(competitionId: string): void {
    const left = (this.listeners.get(competitionId) ?? 0) - 1;
    if (left > 0) this.listeners.set(competitionId, left);
    else this.listeners.delete(competitionId);
  }
}
