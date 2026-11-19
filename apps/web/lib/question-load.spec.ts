import { ApiError } from './api';
import { failedAfterServe, shouldRetryLoad } from './question-load';

const http = (status: number) => new ApiError(status, 'X', 'x');

describe('shouldRetryLoad', () => {
  it('retries a dropped connection and a server error, up to twice', () => {
    expect(shouldRetryLoad(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(shouldRetryLoad(1, http(503))).toBe(true);
    expect(shouldRetryLoad(2, http(503))).toBe(false);
  });

  it('does not retry an answer that will not change', () => {
    expect(shouldRetryLoad(0, http(403))).toBe(false);
    expect(shouldRetryLoad(0, http(404))).toBe(false);
    expect(shouldRetryLoad(0, http(401))).toBe(false);
  });
});

describe('failedAfterServe', () => {
  it('can only claim the clock is running when the server may have stamped the question', () => {
    expect(failedAfterServe(new TypeError('Failed to fetch'))).toBe(true);
    expect(failedAfterServe(http(500))).toBe(true);
    // Refused before the stamp: round closed, not enrolled, not found.
    expect(failedAfterServe(http(403))).toBe(false);
    expect(failedAfterServe(http(404))).toBe(false);
  });
});
