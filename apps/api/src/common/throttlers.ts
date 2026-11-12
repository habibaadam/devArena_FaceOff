import type { ThrottlerOptions } from '@nestjs/throttler';
import { ACCOUNT_THROTTLER } from './guards/user-throttler.guard';

/// The global named throttlers. Every one of them applies to every route, so a
/// route that raises its limit has to override each name, not just `default`.
export const THROTTLERS: ThrottlerOptions[] = [
  { name: 'default', ttl: 60_000, limit: 100 },
  { name: 'burst', ttl: 60_000, limit: 100 },
  { name: 'sustained', ttl: 10_000, limit: 100 },
  // Keyed per (IP, email) by UserThrottlerGuard. The global ceiling is
  // deliberately loose so it only bites on the auth routes that tighten it.
  { name: ACCOUNT_THROTTLER, ttl: 60_000, limit: 1000 },
];
