import { useCallback, useEffect, useState } from 'react';
import type { PlayerCount } from '@setback/engine';
import type { PlayerStats, StatsReply } from '@setback/protocol';
import { Button, Panel } from '../components/ui';
import { goBack } from '../lib/router';
import { storage } from '../lib/storage';

type Load = { state: 'loading' } | { state: 'error' } | { state: 'ok'; players: PlayerStats[] };

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function percent(part: number, whole: number): string {
  return whole ? `${Math.round((100 * part) / whole)}%` : '–';
}

function Row({ rank, p, isMe }: { rank: number; p: PlayerStats; isMe: boolean }) {
  return (
    <li data-testid="stats-row">
      <Panel className={`flex items-center gap-3 ${isMe ? 'ring-2 ring-yellow-300' : ''}`}>
        <span className="w-6 text-center text-lg font-black text-green-300">{rank}</span>
        <div className="min-w-0 flex-1">
          <p className="truncate font-bold">
            {p.name.trim()}
            {isMe && <span className="ml-2 text-xs font-semibold text-yellow-300">YOU</span>}
          </p>
          <p className="text-xs text-green-200">
            {p.games} {p.games === 1 ? 'game' : 'games'} · {percent(p.wins, p.games)} won
          </p>
          <p className="text-xs text-green-200">
            Bids made {p.bidsMade} of {p.bids}
            {p.outs > 0 && (
              <>
                {' '}
                · 6 & Out {p.outsMade} of {p.outs}
              </>
            )}
          </p>
        </div>
        <div className="text-right">
          <p className="text-2xl leading-none font-black">{p.wins}</p>
          <p className="text-xs text-green-300">{p.wins === 1 ? 'win' : 'wins'}</p>
        </div>
      </Panel>
    </li>
  );
}

/** Everyone's record across all games, kept by name. */
export function Stats() {
  const [load, setLoad] = useState<Load>({ state: 'loading' });
  const [players, setPlayers] = useState<PlayerCount>(() =>
    new URLSearchParams(location.search).get('players') === '3' ? 3 : 4,
  );
  const myName = storage.getName();

  const fetchStats = useCallback(async () => {
    setLoad({ state: 'loading' });
    try {
      const res = await fetch(`/api/stats?players=${players}`);
      if (!res.ok) throw new Error(String(res.status));
      const body = (await res.json()) as StatsReply;
      setLoad({ state: 'ok', players: body.players });
    } catch {
      setLoad({ state: 'error' });
    }
  }, [players]);

  const pick = (n: PlayerCount) => {
    setPlayers(n);
    // Keep the choice in the address, so Back and reloads land on the same tab.
    history.replaceState(history.state, '', n === 3 ? '/stats?players=3' : '/stats');
  };

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  return (
    <main className="mx-auto flex max-w-md flex-col gap-3 p-4 pb-10">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-black">Stats</h1>
        <Button variant="secondary" onClick={goBack}>
          Back
        </Button>
      </header>

      <div role="tablist" className="grid grid-cols-2 gap-1 rounded-xl bg-black/20 p-1">
        {([4, 3] as const).map((n) => (
          <button
            key={n}
            role="tab"
            aria-selected={players === n}
            onClick={() => pick(n)}
            className={`rounded-lg py-1.5 text-sm font-semibold transition ${
              players === n ? 'bg-white text-green-950' : 'text-green-100 hover:bg-white/10'
            }`}
          >
            {n === 4 ? '4-player games' : '3-player games'}
          </button>
        ))}
      </div>

      {load.state === 'loading' && <p className="text-center text-green-200">Loading…</p>}
      {load.state === 'error' && (
        <Panel className="flex flex-col items-center gap-3 text-center">
          <p>Couldn't load the stats.</p>
          <Button onClick={() => void fetchStats()}>Try again</Button>
        </Panel>
      )}
      {load.state === 'ok' && load.players.length === 0 && (
        <Panel className="text-center text-green-100">
          No stats yet. They show up here once someone wins a bid or finishes a game.
        </Panel>
      )}
      {load.state === 'ok' && load.players.length > 0 && (
        <ol className="flex flex-col gap-2" aria-label="Players">
          {load.players.map((p, i) => (
            <Row key={p.name} rank={i + 1} p={p} isMe={!!myName && sameName(p.name, myName)} />
          ))}
        </ol>
      )}

      <p className="text-center text-xs text-green-300">
        Stats are kept by name, so use the same name every time you play. Bots aren't counted.
      </p>
    </main>
  );
}
