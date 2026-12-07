import { type Card as CardT, isJoker, suitOf } from '@setback/engine';
import { SUIT_SYMBOLS, isRedSuit, rankLabel, shortCard } from '../lib/text';

const SIZES = {
  xs: 'w-7 h-10 text-[10px] rounded',
  sm: 'w-11 h-16 text-sm rounded-md',
  md: 'w-14 h-20 text-base rounded-lg',
  hand: 'w-[14vw] max-w-20 aspect-[5/7] text-[clamp(0.9rem,4vw,1.25rem)] rounded-lg',
  handSmall: 'w-[12vw] max-w-16 aspect-[5/7] text-[clamp(0.75rem,3.4vw,1.05rem)] rounded-md',
} as const;

export type CardSize = keyof typeof SIZES;

interface Props {
  card?: CardT;
  size?: CardSize;
  faceDown?: boolean;
  dim?: boolean;
  selected?: boolean;
  marked?: boolean;
  highlight?: boolean;
  onClick?: () => void;
  /**
   * Always render as a button (disabled while there's no onClick). Keeps the element stable
   * when a card becomes tappable, so its entrance animation doesn't replay.
   */
  interactive?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/** A playing card drawn with CSS (no images). */
export function Card({
  card,
  size = 'md',
  faceDown,
  dim,
  selected,
  marked,
  highlight,
  onClick,
  interactive,
  className = '',
  style,
}: Props) {
  const base = `${SIZES[size]} relative shrink-0 select-none border shadow-md transition-transform duration-150`;
  if (faceDown || !card) {
    return (
      <div
        style={style}
        className={`${base} border-white/40 bg-[repeating-linear-gradient(45deg,#7f1d1d_0_4px,#991b1b_4px_8px)] ${className}`}
        aria-hidden
      />
    );
  }
  const joker = isJoker(card);
  const suit = suitOf(card);
  const color = joker ? 'text-purple-700' : isRedSuit(suit) ? 'text-red-600' : 'text-slate-900';
  const state = [
    dim ? 'opacity-40 saturate-50' : '',
    selected ? '-translate-y-3 ring-4 ring-yellow-300' : '',
    marked ? 'translate-y-2 opacity-60 ring-4 ring-red-500' : '',
    highlight ? 'ring-4 ring-yellow-300' : '',
    onClick && !dim ? 'cursor-pointer active:scale-95' : '',
  ].join(' ');
  const isButton = Boolean(onClick || interactive);
  const Tag = isButton ? 'button' : 'div';
  return (
    <Tag
      type={isButton ? 'button' : undefined}
      onClick={onClick}
      disabled={isButton ? !onClick || dim : undefined}
      aria-label={shortCard(card)}
      aria-pressed={onClick ? Boolean(selected || marked) : undefined}
      data-card={card}
      style={style}
      className={`${base} border-slate-300 bg-white font-bold ${color} ${state} ${className}`}
    >
      {joker ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="text-[1.6em]">★</span>
          <span className="text-[0.55em] tracking-widest">JOKER</span>
        </span>
      ) : (
        <>
          <span className="absolute top-0.5 left-1 flex flex-col items-center leading-none">
            <span>{rankLabel(card)}</span>
            <span className="text-[0.85em]">{SUIT_SYMBOLS[suit!]}</span>
          </span>
          <span className="absolute right-1 bottom-0.5 text-[1.6em] leading-none">
            {SUIT_SYMBOLS[suit!]}
          </span>
        </>
      )}
    </Tag>
  );
}
