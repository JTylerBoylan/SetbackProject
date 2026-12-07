import { useState } from 'react';
import { REACTIONS } from '@setback/protocol/constants';
import type { Seat } from '@setback/engine';
import { useStore } from '../store';

/** Floating emoji bubbles for one seat (or for spectators, when seat is null). */
export function ReactionBubbles({ seat, memberId }: { seat?: Seat | null; memberId?: string }) {
  const reactions = useStore((s) => s.reactions).filter((r) =>
    memberId !== undefined ? r.memberId === memberId : r.seat === seat,
  );
  if (!reactions.length) return null;
  return (
    <>
      {reactions.map((r) => (
        <span
          key={r.id}
          className="anim-pop pointer-events-none absolute -top-2 left-1/2 z-10 text-3xl drop-shadow"
          aria-label={`${r.name} reacted ${r.emoji}`}
        >
          {r.emoji}
        </span>
      ))}
    </>
  );
}

/** Reactions from people watching (no seat): shown as a small line at the top of the table. */
export function SpectatorReactions() {
  const reactions = useStore((s) => s.reactions).filter((r) => r.seat === null);
  if (!reactions.length) return null;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-1 z-10 flex justify-center gap-2">
      {reactions.map((r) => (
        <span key={r.id} className="rounded-full bg-black/40 px-2 py-0.5 text-sm">
          {r.name} {r.emoji}
        </span>
      ))}
    </div>
  );
}

export function ReactionPicker() {
  const [open, setOpen] = useState(false);
  const react = useStore((s) => s.react);
  return (
    <div className="relative">
      <button
        className="rounded-full bg-white/15 px-2 py-1 text-lg hover:bg-white/25"
        aria-label="Send a reaction"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        😀
      </button>
      {open && (
        <div
          role="menu"
          className="absolute right-0 bottom-full z-20 mb-2 grid w-max grid-cols-4 gap-1 rounded-2xl bg-green-950 p-2 shadow-xl ring-1 ring-white/10"
        >
          {REACTIONS.map((e) => (
            <button
              key={e}
              role="menuitem"
              className="rounded-xl p-1.5 text-2xl hover:bg-white/10 active:scale-90"
              onClick={() => {
                setOpen(false);
                void react(e);
              }}
            >
              {e}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
