import { type FormEvent, useEffect, useRef, useState } from 'react';
import { Button, Panel } from '../components/ui';
import { navigate } from '../lib/router';
import { storage } from '../lib/storage';
import { useStore } from '../store';
import { Lobby } from './Lobby';
import { Table } from './Table';

/** /r/CODE — joins automatically if we know your name, otherwise asks for it. */
export function RoomScreen({ code }: { code: string }) {
  const room = useStore((s) => s.room);
  const joinRoom = useStore((s) => s.joinRoom);
  const joining = useStore((s) => s.joining);
  const [name, setName] = useState(storage.getName());
  const [failed, setFailed] = useState(false);
  const attempted = useRef(false);
  const inThisRoom = room?.code === code;

  useEffect(() => {
    if (inThisRoom || attempted.current) return;
    const saved = storage.getName();
    if (!saved) return;
    attempted.current = true;
    void joinRoom(code, saved).then((ok) => setFailed(!ok));
  }, [code, inThisRoom, joinRoom]);

  if (inThisRoom) return room.status === 'lobby' ? <Lobby room={room} /> : <Table room={room} />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    attempted.current = true;
    void joinRoom(code, name.trim()).then((ok) => setFailed(!ok));
  };

  const needsName = !storage.getName() || failed;
  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 p-6">
      <Panel className="flex flex-col gap-3 text-center">
        <h1 className="text-2xl font-bold">
          Game <span className="font-mono tracking-widest">{code}</span>
        </h1>
        {needsName ? (
          <form onSubmit={submit} className="flex flex-col gap-3">
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={20}
              placeholder="Your name"
              aria-label="Your name"
              className="rounded-lg bg-white px-3 py-2.5 text-base text-slate-900 outline-none focus:ring-4 focus:ring-yellow-300"
            />
            <Button type="submit" disabled={!name.trim() || joining}>
              Join game
            </Button>
          </form>
        ) : (
          <p className="text-green-200">Joining…</p>
        )}
        <Button variant="ghost" onClick={() => navigate('/')}>
          Back home
        </Button>
      </Panel>
    </main>
  );
}
