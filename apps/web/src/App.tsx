import { roomCodeFromPath, usePath } from './lib/router';
import { Home } from './screens/Home';
import { RoomScreen } from './screens/RoomScreen';
import { Rules } from './screens/Rules';
import { Stats } from './screens/Stats';
import { useStore } from './store';

export function App() {
  const path = usePath();
  const code = roomCodeFromPath(path);
  const connected = useStore((s) => s.connected);
  const toast = useStore((s) => s.toast);

  return (
    <>
      {path === '/rules' ? (
        <Rules />
      ) : path === '/stats' ? (
        <Stats />
      ) : code ? (
        <RoomScreen code={code} />
      ) : (
        <Home />
      )}
      {!connected && (
        <div className="fixed top-0 right-0 left-0 z-30 bg-amber-500 py-1 text-center text-sm font-semibold text-amber-950">
          Reconnecting…
        </div>
      )}
      {toast && (
        <div
          role="alert"
          className="fixed bottom-24 left-1/2 z-40 -translate-x-1/2 rounded-xl bg-red-600 px-4 py-2 text-center font-semibold shadow-xl"
        >
          {toast.text}
        </div>
      )}
    </>
  );
}
