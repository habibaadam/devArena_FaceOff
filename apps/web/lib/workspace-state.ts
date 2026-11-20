/// One line saying how a run went, for the chip above the phone dock. Null when
/// nothing has run, so the chip is simply absent rather than reading "0 of 0".
export function summarizeRun(
  results: readonly { passed: boolean }[] | null | undefined,
  noun = 'cases',
): string | null {
  if (!results || results.length === 0) return null;
  const passed = results.filter((result) => result.passed).length;
  return `${passed} of ${results.length} ${noun} passing`;
}
