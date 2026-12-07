import type { RoomSnapshot } from './room.js';

/**
 * Where rooms are saved so a restart doesn't lose games in progress.
 * v1 keeps them in memory; milestone 5 adds a Postgres implementation behind this interface.
 */
export interface RoomStore {
  save(snapshot: RoomSnapshot): Promise<void>;
  delete(code: string): Promise<void>;
  loadAll(): Promise<RoomSnapshot[]>;
}

export class MemoryStore implements RoomStore {
  private readonly data = new Map<string, string>();

  async save(snapshot: RoomSnapshot): Promise<void> {
    this.data.set(snapshot.code, JSON.stringify(snapshot));
  }

  async delete(code: string): Promise<void> {
    this.data.delete(code);
  }

  async loadAll(): Promise<RoomSnapshot[]> {
    return [...this.data.values()].map((s) => JSON.parse(s) as RoomSnapshot);
  }
}
