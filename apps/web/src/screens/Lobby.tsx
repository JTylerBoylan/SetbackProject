import { useState } from 'react';
import { type Seat, seatsOf } from '@setback/engine';
import type { RoomView } from '@setback/protocol';
import { Button, Dot, Panel, TEAM_BG, TEAM_TEXT } from '../components/ui';
import { roomUrl } from '../lib/router';
import { type Position, positionOf, seatTeam } from '../lib/text';
import { useStore } from '../store';

const GRID: Record<Position, string> = {
  top: 'col-start-2 row-start-1',
  left: 'col-start-1 row-start-2',
  right: 'col-start-3 row-start-2',
  bottom: 'col-start-2 row-start-3',
};
/** With 3 players nobody sits across, so drop the top row. */
const GRID_3: Record<Position, string> = {
  top: 'hidden',
  left: 'col-start-1 row-start-1',
  right: 'col-start-3 row-start-1',
  bottom: 'col-start-2 row-start-2',
};

export function Lobby({ room }: { room: RoomView }) {
  const { sit, stand, addBot, removeBot, setPlayers, start, leaveRoom } = useStore();
  const [copied, setCopied] = useState(false);
  const me = room.you.seat;
  const full = room.seats.every((s) => s !== null);
  const url = roomUrl(room.code);

  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Play Setback', text: `Join my Setback game!`, url });
        return;
      } catch {
        /* cancelled — fall through to copy */
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard blocked; the link is visible anyway */
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-3 p-3">
      <header className="flex items-center justify-between">
        <h1 className="text-xl font-bold">Setback</h1>
        <Button variant="ghost" className="text-sm" onClick={() => void leaveRoom()}>
          Leave
        </Button>
      </header>

      <Panel className="py-3 text-center">
        <p className="text-sm text-green-200">Game code</p>
        <p className="font-mono text-4xl font-black tracking-[0.3em]" data-testid="room-code">
          {room.code}
        </p>
        <p className="mt-1 truncate text-xs text-green-300/80">{url}</p>
        <Button variant="secondary" className="mt-2 w-full py-2" onClick={() => void share()}>
          {copied ? 'Link copied!' : 'Invite people'}
        </Button>
      </Panel>

      <div
        role="radiogroup"
        aria-label="Number of players"
        className="grid grid-cols-2 gap-1 rounded-xl bg-black/20 p-1"
      >
        {([4, 3] as const).map((n) => (
          <button
            key={n}
            role="radio"
            aria-checked={room.players === n}
            onClick={() => void setPlayers(n)}
            className={`rounded-lg py-1.5 text-sm font-semibold transition ${
              room.players === n ? 'bg-white text-green-950' : 'text-green-100 hover:bg-white/10'
            }`}
          >
            {n === 4 ? '4 players · teams' : '3 players · solo'}
          </button>
        ))}
      </div>

      <section
        aria-label="Seats"
        className={`grid grid-cols-3 gap-2 ${room.players === 3 ? 'grid-rows-2' : 'grid-rows-3'}`}
      >
        <div
          className={`col-start-2 ${room.players === 3 ? 'row-start-1' : 'row-start-2'} flex items-center justify-center rounded-full bg-green-700/60 text-center text-xs text-green-100 ring-4 ring-amber-900/60`}
        >
          {room.players === 3 ? 'Everyone for themselves' : 'Partners sit across'}
        </div>
        {seatsOf(room.players).map((seat) => (
          <SeatBox
            key={seat}
            seat={seat}
            room={room}
            className={(room.players === 3 ? GRID_3 : GRID)[positionOf(seat, me, room.players)]}
            onSit={() => void sit(seat)}
            onBot={() => void addBot(seat)}
            onRemoveBot={() => void removeBot(seat)}
          />
        ))}
      </section>

      {room.spectators.length > 0 && (
        <p className="text-center text-sm text-green-200">
          Watching: {room.spectators.map((s) => s.name).join(', ')}
        </p>
      )}

      <div className="mt-auto flex flex-col gap-1">
        {me !== null && (
          <Button variant="ghost" className="text-sm" onClick={() => void stand()}>
            Stand up (watch instead)
          </Button>
        )}
        <Button disabled={!full || me === null} onClick={() => void start()}>
          {full ? 'Start game' : `Waiting for ${room.seats.filter((s) => !s).length} more…`}
        </Button>
      </div>
    </main>
  );
}

function SeatBox({
  seat,
  room,
  className,
  onSit,
  onBot,
  onRemoveBot,
}: {
  seat: Seat;
  room: RoomView;
  className: string;
  onSit: () => void;
  onBot: () => void;
  onRemoveBot: () => void;
}) {
  const o = room.seats[seat] ?? null;
  const team = seatTeam(room, seat);
  const isMe = room.you.seat === seat;
  return (
    <div
      data-testid={`seat-${seat}`}
      className={`${className} flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl p-2 text-center ring-2 ${TEAM_BG[team]}`}
    >
      <span className={`text-[10px] font-bold tracking-wider uppercase ${TEAM_TEXT[team]}`}>
        {room.players === 3 ? `Player ${seat + 1}` : team === 0 ? 'Red team' : 'Blue team'}
      </span>
      {o === null ? (
        <div className="flex flex-col gap-1">
          <button
            className="rounded-lg bg-white/90 px-2 py-1 text-sm font-semibold text-green-950"
            onClick={onSit}
          >
            Sit here
          </button>
          <button className="text-xs text-white/80 underline" onClick={onBot}>
            Add bot
          </button>
        </div>
      ) : o.kind === 'bot' ? (
        <>
          <span className="font-semibold">🤖 {o.name}</span>
          <button className="text-xs text-white/80 underline" onClick={onRemoveBot}>
            Remove
          </button>
        </>
      ) : (
        <span className="flex items-center gap-1.5 font-semibold">
          <Dot on={o.connected} />
          {o.name}
          {isMe && <span className="text-xs font-normal text-yellow-300">(you)</span>}
        </span>
      )}
    </div>
  );
}
