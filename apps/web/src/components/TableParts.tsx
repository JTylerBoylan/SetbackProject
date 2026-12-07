import { navigate } from '../lib/router';
import {
  type BidChoice,
  type Card as CardT,
  type Seat,
  type Suit,
  BIDS,
  SUITS,
  isTrump,
  jackOf,
  JOKER,
  offJackOf,
  requiredDiscards,
} from '@setback/engine';
import type { RoomView } from '@setback/protocol';
import {
  type Position,
  POINT_LABELS,
  SUIT_SYMBOLS,
  bidLabel,
  isRedSuit,
  positionOf,
  seatName,
  shortCard,
  teamName,
} from '../lib/text';
import { useStore } from '../store';
import { Card } from './Card';
import { ReactionBubbles } from './Reactions';
import { Button, Dot, Panel, TEAM_TEXT } from './ui';

/* ------------------------------------------------------------------ */
/* Score bar                                                           */
/* ------------------------------------------------------------------ */

export function ScoreBar({ room, onMenu }: { room: RoomView; onMenu: () => void }) {
  const g = room.game!;
  const me = room.you.seat;
  const teams: (0 | 1)[] = me !== null && me % 2 === 1 ? [1, 0] : [0, 1];
  return (
    <header className="flex items-center gap-2 bg-green-950/80 px-3 py-2 text-sm">
      <div className="flex gap-3" data-testid="scores">
        {teams.map((t) => (
          <div key={t} className="flex flex-col leading-tight">
            <span className={`text-[10px] font-bold uppercase ${TEAM_TEXT[t]}`}>
              {teamName(room, t)}
            </span>
            <span className="text-xl font-black tabular-nums">{g.scores[t]}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-1 flex-col items-center leading-tight">
        {g.trump ? (
          <span
            className="flex items-center gap-1 rounded-full bg-white px-2 py-0.5 font-bold text-slate-900"
            data-testid="trump"
          >
            <span className={isRedSuit(g.trump) ? 'text-red-600' : ''}>
              {SUIT_SYMBOLS[g.trump]}
            </span>{' '}
            trump
          </span>
        ) : (
          <span className="text-xs text-green-300">Hand {g.handNumber}</span>
        )}
        {g.highBid && (
          <span className="mt-0.5 text-xs text-green-200">
            {seatName(room, g.highBid.seat)} bid {bidLabel(g.highBid.bid)}
          </span>
        )}
      </div>
      <MuteButton />
      <button
        onClick={onMenu}
        className="rounded-lg px-2 py-1 text-lg hover:bg-white/10"
        aria-label="Menu"
      >
        ☰
      </button>
    </header>
  );
}

function MuteButton() {
  const muted = useStore((s) => s.muted);
  const toggle = useStore((s) => s.toggleMute);
  return (
    <button
      onClick={toggle}
      className="rounded-lg px-2 py-1 text-lg hover:bg-white/10"
      aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
      aria-pressed={muted}
    >
      {muted ? '🔇' : '🔊'}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Seats around the table                                              */
/* ------------------------------------------------------------------ */

export function SeatTag({ room, seat }: { room: RoomView; seat: Seat }) {
  const g = room.game!;
  const o = room.seats[seat];
  const { sit, addBot } = useStore();
  const team = (seat % 2) as 0 | 1;
  const isTurn = g.turn === seat;
  const bid = g.phase === 'bidding' ? g.bids.find((b) => b.seat === seat)?.bid : undefined;
  const isMe = room.you.seat === seat;
  const absent = o?.kind === 'human' && !o.connected;
  const replaceable = o?.kind === 'bot' || absent;
  const count = g.handCounts[seat] ?? 0;

  return (
    <div
      data-testid={`seat-${seat}`}
      className={`relative flex flex-col items-center gap-1 rounded-xl px-2 py-1 text-center transition ${
        isTurn ? 'anim-turn bg-yellow-300/20 ring-2 ring-yellow-300' : ''
      }`}
    >
      <ReactionBubbles seat={seat} />
      <div className="flex items-center gap-1 text-sm font-semibold">
        {o?.kind === 'bot' ? <span aria-label="bot">🤖</span> : <Dot on={!absent} />}
        <span className={`max-w-[22vw] truncate ${TEAM_TEXT[team]}`}>
          {isMe ? 'You' : (o?.name ?? '—')}
        </span>
        {g.dealer === seat && (
          <span
            className="rounded-full bg-white px-1.5 text-[10px] font-black text-green-900"
            title="Dealer"
          >
            D
          </span>
        )}
      </div>
      {!isMe && count > 0 && (
        <div className="flex -space-x-5 max-[360px]:-space-x-6" aria-label={`${count} cards`}>
          {Array.from({ length: Math.min(count, 12) }, (_, i) => (
            <Card key={i} faceDown size="xs" />
          ))}
        </div>
      )}
      {bid !== undefined && (
        <span
          className="rounded-full bg-white px-2 text-xs font-bold text-green-900"
          data-testid={`bid-${seat}`}
        >
          {bidLabel(bid)}
        </span>
      )}
      {g.phase !== 'bidding' && g.highBid?.seat === seat && g.phase !== 'gameOver' && (
        <span className="rounded-full bg-yellow-300 px-2 text-xs font-bold text-green-950">
          Bid {bidLabel(g.highBid.bid)}
        </span>
      )}
      {!isMe && replaceable && (
        <div className="flex gap-1">
          {room.you.seat === null && (
            <button
              className="rounded bg-white/90 px-1.5 text-xs font-semibold text-green-950"
              onClick={() => void sit(seat)}
            >
              Take seat
            </button>
          )}
          {absent && (
            <button
              className="rounded bg-white/20 px-1.5 text-xs"
              onClick={() => void addBot(seat)}
            >
              Use a bot
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* The trick in the middle                                             */
/* ------------------------------------------------------------------ */

const TRICK_POS: Record<Position, string> = {
  bottom: 'bottom-0 left-1/2 -translate-x-1/2',
  top: 'top-0 left-1/2 -translate-x-1/2',
  left: 'left-0 top-1/2 -translate-y-1/2',
  right: 'right-0 top-1/2 -translate-y-1/2',
};

export function TrickArea({ room }: { room: RoomView }) {
  const g = room.game!;
  const current = g.trick;
  const last = g.tricks.at(-1);
  const showingLast = (!current || current.cards.every((c) => c === null)) && last;
  const cards: (CardT | null)[] = showingLast
    ? last.cards
    : (current?.cards ?? [null, null, null, null]);
  const winner = showingLast ? last.winner : null;

  return (
    <div className="relative size-[min(40vw,11rem)]" data-testid="trick">
      {([0, 1, 2, 3] as Seat[]).map((seat) => {
        const c = cards[seat];
        if (!c) return null;
        return (
          <div
            // A new key per card restarts the slide-in animation for each card played.
            key={`${seat}-${c}`}
            className={`absolute ${TRICK_POS[positionOf(seat, room.you.seat)]} ${
              showingLast ? '' : `anim-from-${positionOf(seat, room.you.seat)}`
            }`}
          >
            <Card
              card={c}
              size="sm"
              highlight={winner === seat}
              className={showingLast && winner !== seat ? 'opacity-70' : ''}
            />
          </div>
        );
      })}
      {showingLast && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="rounded-full bg-black/50 px-2 py-0.5 text-xs">
            {seatName(room, last.winner)} took it
          </span>
        </div>
      )}
      {g.trump && <CapturedPoints room={room} />}
    </div>
  );
}

/** Which team has captured the Jack, Off-Jack and Joker so far this hand. */
function CapturedPoints({ room }: { room: RoomView }) {
  const g = room.game!;
  const trump = g.trump!;
  const captured = new Map<CardT, 0 | 1>();
  for (const t of g.tricks) for (const c of t.cards) captured.set(c, (t.winner % 2) as 0 | 1);
  const items = [jackOf(trump), offJackOf(trump), JOKER]
    .map((c) => ({ c, team: captured.get(c) }))
    .filter((x) => x.team !== undefined);
  if (!items.length) return null;
  return (
    <div className="pointer-events-none absolute -bottom-6 left-0 right-0 flex justify-center gap-2 text-[11px]">
      {items.map(({ c, team }) => (
        <span key={c} className={`rounded bg-black/40 px-1 ${TEAM_TEXT[team!]}`}>
          {shortCard(c)} → {teamName(room, team!)}
        </span>
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Action panels                                                       */
/* ------------------------------------------------------------------ */

export function DealPanel({ room }: { room: RoomView }) {
  const act = useStore((s) => s.act);
  const g = room.game!;
  return (
    <div className="flex justify-center gap-2">
      <Button variant="secondary" onClick={() => void act({ type: 'milk' })}>
        {g.milked ? 'Milk again 🥛' : 'Milk 🥛'}
      </Button>
      <Button onClick={() => void act({ type: 'deal' })}>Deal</Button>
    </div>
  );
}

export function BidPanel({ room }: { room: RoomView }) {
  const act = useStore((s) => s.act);
  const legal = new Set<BidChoice>(room.game!.legal?.bids ?? []);
  const all: BidChoice[] = [...BIDS, 'pass'];
  return (
    <div className="grid grid-cols-4 gap-2" role="group" aria-label="Bids">
      {all.map((b) => (
        <Button
          key={String(b)}
          variant={b === 'pass' ? 'secondary' : 'primary'}
          disabled={!legal.has(b)}
          className={`py-2 ${b === 'out' || b === 'pass' ? 'col-span-2' : ''}`}
          onClick={() => void act({ type: 'bid', bid: b })}
        >
          {b === 'out' ? '6 & Out' : b === 'pass' ? 'Pass' : b}
        </Button>
      ))}
    </div>
  );
}

export function TrumpPanel({
  room,
  suit,
  setSuit,
  discards,
}: {
  room: RoomView;
  suit: Suit | null;
  setSuit: (s: Suit | null) => void;
  discards: CardT[];
}) {
  const act = useStore((s) => s.act);
  const hand = room.game!.hand;
  const needed = suit ? requiredDiscards(hand, suit) : 0;
  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-4 gap-2" role="group" aria-label="Trump suit">
        {SUITS.map((s) => {
          const n = hand.filter((c) => isTrump(c, s)).length;
          return (
            <button
              key={s}
              onClick={() => setSuit(s === suit ? null : s)}
              aria-pressed={s === suit}
              className={`flex flex-col items-center rounded-xl py-1.5 font-bold transition ${
                s === suit ? 'bg-yellow-300 text-green-950' : 'bg-white text-slate-900'
              }`}
            >
              <span className={`text-2xl leading-none ${isRedSuit(s) ? 'text-red-600' : ''}`}>
                {SUIT_SYMBOLS[s]}
              </span>
              <span className="text-[11px] font-medium">{n} trump</span>
            </button>
          );
        })}
      </div>
      {suit && needed > 0 && (
        <p className="text-center text-sm text-yellow-200">
          You'd hold {needed + 6} trump. Tap {needed} to throw away ({discards.length}/{needed}).
        </p>
      )}
      <Button
        disabled={!suit || discards.length !== needed}
        onClick={() => suit && void act({ type: 'chooseTrump', suit, discards })}
      >
        {suit ? `Make ${SUIT_SYMBOLS[suit]} trump` : 'Pick a suit'}
      </Button>
    </div>
  );
}

export function RefillPanel() {
  const act = useStore((s) => s.act);
  return (
    <div className="flex justify-center">
      <Button onClick={() => void act({ type: 'refill' })}>Deal the rest</Button>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Hand summary & game over                                            */
/* ------------------------------------------------------------------ */

export function HandSummary({ room }: { room: RoomView }) {
  const act = useStore((s) => s.act);
  const g = room.game!;
  const r = g.lastHand!;
  const bidTeam = (r.bidder % 2) as 0 | 1;
  const over = g.phase === 'gameOver';
  return (
    <Overlay>
      <Panel className="w-full max-w-sm">
        <div data-testid="hand-summary" className="flex flex-col gap-3">
          {over ? (
            <GameOverHeader room={room} />
          ) : (
            <h2 className="text-center text-xl font-bold">Hand {r.handNumber} results</h2>
          )}
          <p className="text-center text-sm">
            {seatName(room, r.bidder)} bid {bidLabel(r.bid)} in {SUIT_SYMBOLS[r.trump]} and{' '}
            {r.made ? (
              <b className="text-green-300">made it</b>
            ) : (
              <b className="text-red-300">got set</b>
            )}
            .
          </p>
          <table className="w-full text-sm">
            <tbody>
              {r.awards.map((a) => (
                <tr key={a.point} className="border-b border-white/10">
                  <td className="py-1">{POINT_LABELS[a.point]}</td>
                  <td className="py-1 text-white/70">
                    {a.card ? shortCard(a.card) : gameCountLabel(room, r.gameCount)}
                  </td>
                  <td className={`py-1 text-right font-semibold ${TEAM_TEXT[a.team]}`}>
                    {teamName(room, a.team)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="grid grid-cols-2 gap-2 text-center">
            {([0, 1] as const).map((t) => {
              const delta = r.scoresAfter[t] - r.scoresBefore[t];
              return (
                <div key={t} className="rounded-xl bg-black/20 p-2">
                  <div className={`text-xs font-bold uppercase ${TEAM_TEXT[t]}`}>
                    {teamName(room, t)}
                    {t === bidTeam && ' (bid)'}
                  </div>
                  <div className="text-2xl font-black tabular-nums">{r.scoresAfter[t]}</div>
                  <div className={`text-xs ${delta < 0 ? 'text-red-300' : 'text-green-300'}`}>
                    {delta >= 0 ? '+' : ''}
                    {delta}
                  </div>
                </div>
              );
            })}
          </div>
          {room.you.seat !== null &&
            (over ? (
              <Button onClick={() => void act({ type: 'newGame' })}>Play again</Button>
            ) : (
              <Button onClick={() => void act({ type: 'nextHand' })}>Next hand</Button>
            ))}
          {over && (
            <Button variant="ghost" onClick={() => navigate('/stats')}>
              See everyone's stats
            </Button>
          )}
        </div>
      </Panel>
    </Overlay>
  );
}

/** Game-count totals, "ours – theirs" for players. */
function gameCountLabel(room: RoomView, count: [number, number]): string {
  const flip = room.you.seat !== null && room.you.seat % 2 === 1;
  const [a, b] = flip ? [count[1], count[0]] : count;
  return `${a} – ${b}`;
}

function GameOverHeader({ room }: { room: RoomView }) {
  const g = room.game!;
  const w = g.winner!;
  const me = room.you.seat;
  const bothOver = g.scores[0] >= 21 && g.scores[1] >= 21;
  const title =
    me === null ? `${teamName(room, w)} win!` : me % 2 === w ? 'You win! 🎉' : 'They win this time';
  return (
    <div className="text-center">
      <h2 className="text-3xl font-black">{title}</h2>
      {bothOver && (
        <p className="text-sm text-green-200">
          Both teams reached 21 — the dealer’s team goes out.
        </p>
      )}
    </div>
  );
}

export function Overlay({ children }: { children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-20 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      {children}
    </div>
  );
}
