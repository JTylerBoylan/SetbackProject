import { type Socket, io } from 'socket.io-client';
import type { ClientToServerEvents, ServerToClientEvents } from '@setback/protocol';

export type GameSocket = Socket<ServerToClientEvents, ClientToServerEvents>;

/** One connection for the whole app; same origin as the page. */
export const socket: GameSocket = io({ transports: ['websocket', 'polling'] });

export type Reply<T> = { ok: true; data: T } | { ok: false; error: string };

/** Emit with an acknowledgement, turning timeouts into a friendly error. */
export async function request<T = unknown>(event: string, ...args: unknown[]): Promise<Reply<T>> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return await (socket as any).timeout(8000).emitWithAck(event, ...args);
  } catch {
    return { ok: false, error: 'No response from the server. Check your connection.' };
  }
}
