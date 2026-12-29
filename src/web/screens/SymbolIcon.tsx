/** CSIM, Symbols: one symbol of `symbols.ts` as a picture in the text, in the colour of the text around it. */
import type { CSSProperties } from 'react';
import { SYMBOLS, SYMBOL_BOX, SYMBOL_STROKE, type SymbolId } from '../tactical-combat/symbols.ts';

export function SymbolIcon(props: { symbol: SymbolId; style?: CSSProperties }) {
  const shape = SYMBOLS[props.symbol];
  return (
    <svg
      className="symbol-icon"
      viewBox={`0 0 ${SYMBOL_BOX} ${SYMBOL_BOX}`}
      aria-hidden="true"
      data-symbol={props.symbol}
      style={props.style}
    >
      {shape.fill === '' ? null : <path d={shape.fill} fill="currentColor" />}
      {shape.stroke === '' ? null : (
        <path
          d={shape.stroke}
          fill="none"
          stroke="currentColor"
          strokeWidth={SYMBOL_STROKE}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}
