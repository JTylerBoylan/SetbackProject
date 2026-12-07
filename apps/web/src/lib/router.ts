import { useSyncExternalStore } from 'react';

/** Tiny router: "/" is home, "/r/CODE" is a room, plus "/rules" and "/stats". */
const listeners = new Set<() => void>();
window.addEventListener('popstate', () => listeners.forEach((l) => l()));

export function navigate(path: string, replace = false): void {
  if (location.pathname === path) return;
  if (replace) history.replaceState(history.state, '', path);
  else history.pushState({ inApp: true }, '', path);
  listeners.forEach((l) => l());
}

/** Go back if we got here from inside the app; otherwise (opened directly) go home. */
export function goBack(): void {
  if ((history.state as { inApp?: boolean } | null)?.inApp) history.back();
  else navigate('/', true);
}

export function usePath(): string {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => location.pathname,
  );
}

export function roomCodeFromPath(path: string): string | null {
  const m = /^\/r\/([A-Za-z]{4})\/?$/.exec(path);
  return m ? m[1]!.toUpperCase() : null;
}

export const roomUrl = (code: string) => `${location.origin}/r/${code}`;
