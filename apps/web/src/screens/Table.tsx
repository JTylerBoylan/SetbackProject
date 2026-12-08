import { useEffect, useState } from 'react';
import {
  type Card as CardT,
  type Seat,
  type Suit,
  isTrump,
  requiredDiscards,
  seatsOf,
} from '@setback/engine';
import type { RoomView } from '@setback/protocol';
import { Card } from '../components/Card';
import {
  BidPanel,
  DealPanel,
  DiscardPanel,
  HandSummary,
  Overlay,
  RefillPanel,
  ScoreBar,
  SeatTag,
  TrickArea,
  TrumpPanel,
} from '../components/TableParts';
import { ReactionBubbles, ReactionPicker, SpectatorReactions } from '../components/Reactions';
import { Button, Panel } from '../components/ui';
import { type Position, bidLabel, describeEvent, positionOf, statusLine } from '../lib/text';
import { navigate } from '../lib/router';
import { useStore } from '../store';

export function Table({ room }: { room: RoomView }) {
  const g = room.game!;
  const me = room.you.seat;
  const act = useStore((s) => s.act);
  const [menu, setMenu] = useState(false);
  const [selected, setSelected] = useState<CardT | null>(null);
  const [trumpSuit, setTrumpSuit] = useState<Suit | null>(null);
  const [discards, setDiscards] = useState<CardT[]>([]);

  // Reset local selections whenever the phase or turn changes.
  useEffect(() => {
    setSelected(null);
    setTrumpSuit(null);
    setDiscards([]);
  }, [g.phase, g.turn, g.handNumber]);
  useEffect(() => setDiscards([]), [trumpSuit]);

  const seatAt = (pos: Position): Seat | undefined =>
    seatsOf(room.players).find((s) => positionOf(s, me, room.players) === pos);
  const top = seatAt('top');
  const left = seatAt('left');
  const right = seatAt('right');
  const myTurn = g.turn !== null && g.turn === me;
  const choosingTrump = g.phase === 'trump' && myTurn;
  // 3 players: left holding more than 6 trump after trump was named.
  const dropping = g.phase === 'discard' && myTurn;
  const legalCards = new Set(g.legal?.cards ?? []);
  const showSummary = (g.phase === 'handOver' || g.phase === 'gameOver') && g.lastHand;

  const onCard = (card: CardT) => {
    if (dropping) {
      const needed = g.legal?.discard ?? 0;
      setDiscards((d) =>
        d.includes(card) ? d.filter((c) => c !== card) : d.length < needed ? [...d, card] : d,
      );
      return;
    }
    if (choosingTrump && trumpSuit) {
      if (!isTrump(card, trumpSuit)) return;
      const needed = requiredDiscards(g.hand, trumpSuit);
      setDiscards((d) =>
        d.includes(card) ? d.filter((c) => c !== card) : d.length < needed ? [...d, card] : d,
      );
      return;
    }
    if (!legalCards.has(card)) return;
    // Tap once to pick a card, tap again to play it.
    if (selected === card) void act({ type: 'play', card });
    else setSelected(card);
  };

  const lastEvent = room.log.at(-1);

  return (
    <div className="mx-auto flex h-dvh max-w-xl flex-col overflow-hidden">
      <ScoreBar room={room} onMenu={() => setMenu(true)} />

      {/* Table: partner on top, opponents left and right, the trick in the middle */}
      <section className="relative grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)] items-center gap-1 px-2 pt-1">
        <SpectatorReactions />
        <div className="col-start-2 row-start-1 min-h-6 justify-self-center">
          {top !== undefined && <SeatTag room={room} seat={top} />}
        </div>
        <div className="col-start-1 row-start-2 justify-self-start">
          {left !== undefined && <SeatTag room={room} seat={left} />}
        </div>
        <div className="col-start-3 row-start-2 justify-self-end">
          {right !== undefined && <SeatTag room={room} seat={right} />}
        </div>
        <div className="col-start-2 row-start-2 flex items-center justify-center pb-6">
          <TrickArea room={room} />
        </div>
      </section>

      {/* Status + actions */}
      <section className="flex flex-col gap-2 px-3 py-2">
        <div className="relative flex items-center justify-center gap-2">
          {me !== null && <MyBadges room={room} seat={me} />}
          <p
            className={`text-center font-semibold ${myTurn ? 'text-yellow-300' : 'text-green-100'}`}
            data-testid="status"
            aria-live="polite"
          >
            {statusLine(room)}
          </p>
          <div className="absolute right-0">
            <ReactionPicker />
          </div>
          {me !== null && <ReactionBubbles seat={me} />}
        </div>
        {lastEvent && (
          <p className="-mt-1 text-center text-xs text-green-300" data-testid="last-event">
            {describeEvent(lastEvent, room)}
          </p>
        )}
        {myTurn && g.phase === 'dealing' && <DealPanel room={room} />}
        {myTurn && g.phase === 'bidding' && <BidPanel room={room} />}
        {choosingTrump && (
          <TrumpPanel room={room} suit={trumpSuit} setSuit={setTrumpSuit} discards={discards} />
        )}
        {dropping && <DiscardPanel room={room} discards={discards} />}
        {myTurn && g.phase === 'refill' && <RefillPanel />}
        {myTurn && g.phase === 'playing' && selected && (
          <Button onClick={() => void act({ type: 'play', card: selected })}>Play this card</Button>
        )}
        {me === null && (
          <p className="text-center text-sm text-green-300">
            You're watching. Tap “Take seat” on a bot or an absent player to join in.
          </p>
        )}
      </section>

      {/* My hand */}
      {me !== null && (
        <section
          aria-label="Your hand"
          data-testid="hand"
          className="flex flex-wrap justify-center gap-1 px-2 pt-1 pb-[max(0.75rem,env(safe-area-inset-bottom))]"
        >
          {g.hand.map((card, i) => {
            const discardMode = (choosingTrump && trumpSuit !== null) || dropping;
            const dim = discardMode
              ? trumpSuit !== null && !isTrump(card, trumpSuit)
              : g.phase === 'playing' && myTurn && !legalCards.has(card);
            const clickable = discardMode || (g.phase === 'playing' && myTurn);
            return (
              <Card
                key={card}
                card={card}
                className="anim-deal"
                interactive
                style={{ animationDelay: `${i * 45}ms` }}
                size={g.hand.length > 6 ? 'handSmall' : 'hand'}
                dim={dim}
                selected={selected === card}
                marked={discards.includes(card)}
                onClick={clickable ? () => onCard(card) : undefined}
              />
            );
          })}
        </section>
      )}

      {showSummary && <HandSummary room={room} />}
      {menu && <Menu room={room} onClose={() => setMenu(false)} />}
    </div>
  );
}

/** Dealer / bid badges for my own seat (the other seats show theirs around the table). */
function MyBadges({ room, seat }: { room: RoomView; seat: Seat }) {
  const g = room.game!;
  const bid = g.phase === 'bidding' ? g.bids.find((b) => b.seat === seat)?.bid : undefined;
  return (
    <span className="flex gap-1" data-testid={`seat-${seat}`}>
      {g.dealer === seat && (
        <span
          className="rounded-full bg-white px-1.5 text-[10px] font-black text-green-900"
          title="You are the dealer"
        >
          D
        </span>
      )}
      {bid !== undefined && (
        <span className="rounded-full bg-white px-2 text-xs font-bold text-green-900">
          {bidLabel(bid)}
        </span>
      )}
      {g.phase !== 'bidding' && g.highBid?.seat === seat && g.phase !== 'gameOver' && (
        <span className="rounded-full bg-yellow-300 px-2 text-xs font-bold text-green-950">
          Bid {bidLabel(g.highBid.bid)}
        </span>
      )}
    </span>
  );
}

function Menu({ room, onClose }: { room: RoomView; onClose: () => void }) {
  const leaveRoom = useStore((s) => s.leaveRoom);
  return (
    <Overlay>
      <Panel className="flex max-h-[80dvh] w-full max-w-sm flex-col gap-3">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold">
            Game <span className="font-mono tracking-widest">{room.code}</span>
          </h2>
          <Button variant="ghost" onClick={onClose} aria-label="Close">
            ✕
          </Button>
        </div>
        <ol className="flex-1 overflow-y-auto text-sm text-green-100" aria-label="Game log">
          {[...room.log].reverse().map((e, i) => (
            <li key={room.log.length - i} className="border-b border-white/5 py-1">
              {describeEvent(e, room)}
            </li>
          ))}
        </ol>
        <Button variant="secondary" onClick={() => navigate('/rules')}>
          How to play
        </Button>
        <Button variant="secondary" onClick={() => navigate('/stats')}>
          Stats
        </Button>
        <Button variant="danger" onClick={() => void leaveRoom()}>
          Leave game
        </Button>
      </Panel>
    </Overlay>
  );
}
