import { useEffect, useState } from 'react';
import { io } from 'socket.io-client';
import { FULL_DECK, cardName } from '@setback/engine';

/** M0 placeholder: proves the client builds, imports the shared engine and reaches the server. */
export function App() {
  const [status, setStatus] = useState('connecting…');

  useEffect(() => {
    const socket = io();
    socket.on('hello', (msg: { message: string }) => setStatus(msg.message));
    socket.on('connect_error', () => setStatus('cannot reach server'));
    return () => {
      socket.close();
    };
  }, []);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 p-6 text-center">
      <h1 className="text-5xl font-bold tracking-tight">Setback</h1>
      <p className="text-green-200">
        Coming soon — {FULL_DECK.length} cards, one {cardName('JK')}.
      </p>
      <p className="rounded bg-green-950/60 px-3 py-1 text-sm" data-testid="status">
        {status}
      </p>
    </main>
  );
}
