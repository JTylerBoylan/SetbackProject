import { useState } from 'react';
import { type Seat, SEATS } from '@setback/engine';
import type { RoomView } from '@setback/protocol';
import { Button, Dot, Panel, TEAM_BG, TEAM_TEXT } from '../components/ui';
import { roomUrl } from '../lib/router';
import { type Position, positionOf } from '../lib/text';
import { useStore } from '../store';

const GRID: Record<Position, string> = {
  top: 'col-start-2 row-start-1',
  left: 'col-start-1 row-start-2',
  right: 'col-start-3 row-start-2',
  bottom: 'col-start-2 row-start-3',
};

export function Lobby({ room }: { room: RoomView }) {
  const { sit, stand, addBot, removeBot, start, leaveRoom } = useStore();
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

      <section aria-label="Seats" className="grid grid-cols-3 grid-rows-3 gap-2">
        <div className="col-start-2 row-start-2 flex items-center justify-center rounded-full bg-green-700/60 text-center text-xs text-green-100 ring-4 ring-amber-900/60">
          Partners sit across
        </div>
        {SEATS.map((seat) => (
          <SeatBox
            key={seat}
            seat={seat}
            room={room}
            className={GRID[positionOf(seat, me)]}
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
  const team = (seat % 2) as 0 | 1;
  const isMe = room.you.seat === seat;
  return (
    <div
      data-testid={`seat-${seat}`}
      className={`${className} flex min-h-20 flex-col items-center justify-center gap-1 rounded-xl p-2 text-center ring-2 ${TEAM_BG[team]}`}
    >
      <span className={`text-[10px] font-bold tracking-wider uppercase ${TEAM_TEXT[team]}`}>
        {team === 0 ? 'Red team' : 'Blue team'}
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
