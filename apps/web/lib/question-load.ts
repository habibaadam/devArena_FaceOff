import { ApiError } from './api';

const MAX_RETRIES = 2;

/// Retry a dropped connection or a server error, which can pass. Never retry an
/// answer that will not change: a closed round, someone not enrolled, a question
/// that is not in the round, or a lapsed sign-in.
export function shouldRetryLoad(failureCount: number, error: unknown): boolean {
  if (failureCount >= MAX_RETRIES) return false;
  if (error instanceof ApiError) return error.status >= 500;
  return true;
}

/// Whether the server may already have started this question's clock when the
/// load failed. A refusal (403, 404) comes before it stamps the question, so
/// then the clock is not running and the page must not say it is.
export function failedAfterServe(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500;
  return true;
}
