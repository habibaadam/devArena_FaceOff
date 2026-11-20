'use client';

/// The characters a phone keyboard buries behind two taps. A row that scrolls
/// sideways, pinned above the keyboard while the editor has focus.
const SYMBOLS = [
  '{', '}', '(', ')', '[', ']', ';', ':', '"', "'", '=', '<', '>', '#', '/', '\\', '_', '+', '-', '*', '&', '|', '!',
] as const;

export function SymbolRow({ onInsert }: Readonly<{ onInsert: (text: string) => void }>) {
  return (
    <div
      role="group"
      aria-label="Symbols"
      className="mb-2 flex gap-1.5 overflow-x-auto pb-1"
    >
      <button
        type="button"
        aria-label="Insert an indent"
        // Keeps focus in the editor, so tapping does not dismiss the keyboard.
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onInsert('    ')}
        className="min-h-11 min-w-12 shrink-0 rounded-xl border border-line bg-surface-1 px-3 font-mono text-[13px] text-ink active:border-brand active:bg-brand/10"
      >
        Tab
      </button>
      {SYMBOLS.map((symbol) => (
        <button
          key={symbol}
          type="button"
          aria-label={`Insert ${symbol}`}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onInsert(symbol)}
          className="min-h-11 min-w-11 shrink-0 rounded-xl border border-line bg-surface-1 font-mono text-[17px] text-ink active:border-brand active:bg-brand/10"
        >
          {symbol}
        </button>
      ))}
    </div>
  );
}
