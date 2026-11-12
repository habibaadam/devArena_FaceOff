import { Injectable } from '@nestjs/common';

export const MAX_STREAMS_PER_IP = 25;

/// Counts open audience streams per client address. In memory, like the
/// throttler, so it assumes a single API instance.
@Injectable()
export class StreamLimiter {
  private readonly counts = new Map<string, number>();
  private readonly max = MAX_STREAMS_PER_IP;

  /// A release function for the new slot, or null when the address is full.
  /// The release is safe to call more than once.
  acquire(key: string): (() => void) | null {
    const current = this.counts.get(key) ?? 0;
    if (current >= this.max) return null;
    this.counts.set(key, current + 1);

    let released = false;
    return () => {
      if (released) return;
      released = true;
      const left = (this.counts.get(key) ?? 0) - 1;
      if (left > 0) this.counts.set(key, left);
      else this.counts.delete(key);
    };
  }

  open(key: string): number {
    return this.counts.get(key) ?? 0;
  }

  get size(): number {
    return this.counts.size;
  }
}
