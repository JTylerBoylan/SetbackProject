import { create } from 'zustand';
import { type PlayerCount, teamOf, type GameEvent } from '@setback/engine';
import type {
  ClientAction,
  JoinedReply,
  Reaction,
  ReactionEvent,
  RoomView,
  Seat,
} from '@setback/protocol';
import { navigate } from './lib/router';
import { request, socket } from './lib/socket';
import { buzz, isMuted, play, setMuted } from './lib/sound';
import { storage } from './lib/storage';

interface Toast {
  id: number;
  text: string;
}

export interface ShownReaction extends ReactionEvent {
  id: number;
}

interface State {
  connected: boolean;
  reactions: ShownReaction[];
  muted: boolean;
  toggleMute: () => void;
  react: (emoji: Reaction) => Promise<void>;
  room: RoomView | null;
  /** Events from the latest change (for little animations / announcements). */
  events: GameEvent[];
  toast: Toast | null;
  joining: boolean;

  showError: (text: string) => void;
  createRoom: (name: string) => Promise<boolean>;
  joinRoom: (code: string, name: string) => Promise<boolean>;
  leaveRoom: () => Promise<void>;
  sit: (seat: Seat) => Promise<void>;
  stand: () => Promise<void>;
  addBot: (seat: Seat) => Promise<void>;
  removeBot: (seat: Seat) => Promise<void>;
  setPlayers: (players: PlayerCount) => Promise<void>;
  start: () => Promise<void>;
  act: (action: ClientAction) => Promise<boolean>;
}

let toastId = 0;

export const useStore = create<State>((set, get) => {
  const run = async (event: string, ...args: unknown[]): Promise<boolean> => {
    const r = await request(event, ...args);
    if (!r.ok) get().showError(r.error);
    return r.ok;
  };

  const onJoined = (r: JoinedReply, name: string) => {
    storage.setName(name);
    storage.setToken(r.code, r.token);
    set({ room: r.room, joining: false });
  };

  return {
    connected: socket.connected,
    reactions: [],
    muted: isMuted(),
    toggleMute: () => {
      setMuted(!get().muted);
      set({ muted: !get().muted });
    },
    react: async (emoji) => void (await run('room:react', { emoji })),
    room: null,
    events: [],
    toast: null,
    joining: false,

    showError: (text) => {
      const id = ++toastId;
      set({ toast: { id, text } });
      setTimeout(() => {
        if (get().toast?.id === id) set({ toast: null });
      }, 3500);
    },

    createRoom: async (name) => {
      set({ joining: true });
      const r = await request<JoinedReply>('room:create', { name });
      if (!r.ok) {
        set({ joining: false });
        get().showError(r.error);
        return false;
      }
      onJoined(r.data, name);
      navigate(`/r/${r.data.code}`);
      return true;
    },

    joinRoom: async (code, name) => {
      set({ joining: true });
      const r = await request<JoinedReply>('room:join', {
        code,
        name,
        token: storage.getToken(code.toUpperCase()),
      });
      if (!r.ok) {
        set({ joining: false });
        get().showError(r.error);
        return false;
      }
      onJoined(r.data, name);
      navigate(`/r/${r.data.code}`, true);
      return true;
    },

    leaveRoom: async () => {
      await request('room:leave');
      set({ room: null, events: [] });
      navigate('/');
    },

    sit: async (seat) => void (await run('room:sit', { seat })),
    stand: async () => void (await run('room:stand')),
    addBot: async (seat) => void (await run('room:addBot', { seat })),
    removeBot: async (seat) => void (await run('room:removeBot', { seat })),
    setPlayers: async (players) => void (await run('room:setPlayers', { players })),
    start: async () => void (await run('room:start')),
    act: async (action) => {
      if (action.type === 'play') play('card'); // instant feedback for my own card
      return run('game:action', action);
    },
  };
});

socket.on('room:state', (room) => {
  const current = useStore.getState().room;
  // Ignore stale updates (and updates for a room we've left).
  if (current && current.code === room.code && current.version > room.version) return;
  if (!current && !useStore.getState().joining) return;
  const wasMyTurn = isMyTurn(current);
  useStore.setState({ room });
  if (!wasMyTurn && isMyTurn(room)) announceTurn();
});

function isMyTurn(room: RoomView | null): boolean {
  const g = room?.game;
  return Boolean(g && g.turn !== null && g.turn === room.you.seat);
}

/** Your turn: chime, buzz, and flash the tab title if the page is in the background. */
let titleTimer: ReturnType<typeof setInterval> | null = null;
function announceTurn(): void {
  play('turn');
  buzz();
  if (!document.hidden || titleTimer) return;
  const original = document.title;
  let on = false;
  titleTimer = setInterval(() => {
    on = !on;
    document.title = on ? '🃏 Your turn!' : original;
  }, 1000);
  const stop = () => {
    if (titleTimer) clearInterval(titleTimer);
    titleTimer = null;
    document.title = original;
    document.removeEventListener('visibilitychange', stop);
  };
  document.addEventListener('visibilitychange', stop);
}

socket.on('game:events', (events) => {
  useStore.setState({ events });
  const room = useStore.getState().room;
  const mySeat = room?.you.seat ?? null;
  const players = room?.players ?? 4;
  const myTeam = mySeat === null ? null : teamOf(mySeat, players);
  for (const e of events) {
    switch (e.type) {
      case 'played':
        if (e.seat !== mySeat) play('card'); // my own taps already feel instant
        break;
      case 'dealt':
      case 'refilled':
        play('deal');
        break;
      case 'trickWon':
        play(myTeam === null || teamOf(e.seat, players) === myTeam ? 'trickUs' : 'trickThem');
        break;
      case 'handScored': {
        const bidTeam = teamOf(e.result.bidder, players);
        const goodForMe = myTeam === null ? e.result.made : (bidTeam === myTeam) === e.result.made;
        play(goodForMe ? 'good' : 'bad');
        break;
      }
      case 'gameWon':
        play(myTeam === null || e.team === myTeam ? 'win' : 'lose');
        break;
      case 'gameDrawn':
        play('good');
        break;
    }
  }
});

let reactionId = 0;
socket.on('room:reaction', (r) => {
  const id = ++reactionId;
  useStore.setState((s) => ({ reactions: [...s.reactions, { ...r, id }] }));
  setTimeout(() => {
    useStore.setState((s) => ({ reactions: s.reactions.filter((x) => x.id !== id) }));
  }, 2600);
});
socket.on('connect', () => {
  useStore.setState({ connected: true });
  // After any reconnect, re-join the room we were in so the server knows this socket again.
  const room = useStore.getState().room;
  if (room) void useStore.getState().joinRoom(room.code, room.you.name);
});
socket.on('disconnect', () => useStore.setState({ connected: false }));
