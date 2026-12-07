import { type FormEvent, useState } from 'react';
import { ROOM_CODE_LENGTH } from '@setback/protocol/constants';
import { Card } from '../components/Card';
import { Button, Panel } from '../components/ui';
import { navigate } from '../lib/router';
import { storage } from '../lib/storage';
import { useStore } from '../store';

export function Home() {
  const [name, setName] = useState(storage.getName());
  const [code, setCode] = useState('');
  const { createRoom, joinRoom, joining } = useStore();
  const trimmed = name.trim();

  const onJoin = (e: FormEvent) => {
    e.preventDefault();
    if (trimmed && code.length === ROOM_CODE_LENGTH) void joinRoom(code, trimmed);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 p-6">
      <header className="text-center">
        <div className="mb-3 flex justify-center gap-1" aria-hidden>
          {(['JK', 'AS', 'JH'] as const).map((c, i) => (
            <Card key={c} card={c} size="md" className={['-rotate-12', '', 'rotate-12'][i]} />
          ))}
        </div>
        <h1 className="text-5xl font-black tracking-tight">Setback</h1>
        <p className="mt-1 text-green-200">Bid, name trump, race to 21.</p>
      </header>

      <Panel className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-sm font-medium">
          Your name
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            autoComplete="nickname"
            placeholder="e.g. Grandma"
            className="rounded-lg bg-white px-3 py-2.5 text-base text-slate-900 outline-none focus:ring-4 focus:ring-yellow-300"
          />
        </label>
        <Button disabled={!trimmed || joining} onClick={() => void createRoom(trimmed)}>
          Start a new game
        </Button>
      </Panel>

      <Panel>
        <form onSubmit={onJoin} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm font-medium">
            Join with a code
            <input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ''))}
              maxLength={ROOM_CODE_LENGTH}
              placeholder="ABCD"
              autoCapitalize="characters"
              className="rounded-lg bg-white px-3 py-2.5 text-center font-mono text-2xl tracking-[0.4em] text-slate-900 uppercase outline-none focus:ring-4 focus:ring-yellow-300"
            />
          </label>
          <Button
            type="submit"
            variant="secondary"
            disabled={!trimmed || code.length !== ROOM_CODE_LENGTH || joining}
          >
            Join game
          </Button>
        </form>
      </Panel>

      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" onClick={() => navigate('/rules')}>
          How to play
        </Button>
        <Button variant="ghost" onClick={() => navigate('/stats')}>
          Stats
        </Button>
      </div>
    </main>
  );
}
