import { create } from 'zustand';
import type { GameEvent } from '@setback/engine';
import type { ClientAction, JoinedReply, RoomView, Seat } from '@setback/protocol';
import { navigate } from './lib/router';
import { request, socket } from './lib/socket';
import { storage } from './lib/storage';

interface Toast {
  id: number;
  text: string;
}

interface State {
  connected: boolean;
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
    start: async () => void (await run('room:start')),
    act: (action) => run('game:action', action),
  };
});

socket.on('room:state', (room) => {
  const current = useStore.getState().room;
  // Ignore stale updates (and updates for a room we've left).
  if (current && current.code === room.code && current.version > room.version) return;
  if (!current && !useStore.getState().joining) return;
  useStore.setState({ room });
});
socket.on('game:events', (events) => useStore.setState({ events }));
socket.on('connect', () => {
  useStore.setState({ connected: true });
  // After any reconnect, re-join the room we were in so the server knows this socket again.
  const room = useStore.getState().room;
  if (room) void useStore.getState().joinRoom(room.code, room.you.name);
});
socket.on('disconnect', () => useStore.setState({ connected: false }));
