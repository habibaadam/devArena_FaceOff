/// The last seconds of a question are ticked, so the clock is felt as well as seen.
export const TICK_FROM_SECONDS = 10;

/// The whole second to tick on, counting down from 10 to 1, or null when it
/// should be silent: more than 10 s left, out of time, late, or no clock.
export function tickSecond(remainingMs: number | null, late: boolean): number | null {
  if (remainingMs === null || late || remainingMs <= 0) return null;
  const second = Math.ceil(remainingMs / 1000);
  return second <= TICK_FROM_SECONDS ? second : null;
}

/// Tick once for each new second in the final stretch, and never when muted.
export function shouldTick(last: number | null, ticking: number | null, muted: boolean): boolean {
  return ticking !== null && ticking !== last && !muted;
}

let context: AudioContext | null = null;

/// One short click. Browsers allow audio only after the person has interacted
/// with the page, which starting the round has already done; anywhere sound is
/// unavailable this does nothing, because the visual cue carries the meaning.
export function playTick(urgent = false): void {
  try {
    const AudioCtor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtor) return;
    context ??= new AudioCtor();
    if (context.state === 'suspended') void context.resume();

    const osc = context.createOscillator();
    const gain = context.createGain();
    const now = context.currentTime;
    osc.type = 'square';
    osc.frequency.value = urgent ? 1400 : 1000;
    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain).connect(context.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // No audio is not an error worth showing.
  }
}
