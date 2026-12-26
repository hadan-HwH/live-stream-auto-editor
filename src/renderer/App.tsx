import { Activity, useState } from 'react';
import { EditScreen } from './screens/EditScreen';
import { FindScreen } from './screens/FindScreen';
import { HomeScreen } from './screens/HomeScreen';
import { LibraryScreen } from './screens/LibraryScreen';
import { useMaking } from './use-making';

export function App() {
  const [broadcastId, setBroadcastId] = useState<number | null>(null);
  const [editId, setEditId] = useState<number | null>(null);
  /** 보관함을 열었으면 어느 방송인을 보다가 열었는지. 첫 화면에서 열었으면 방송인이 없다 */
  const [library, setLibrary] = useState<{ channel?: string } | null>(null);
  const { making, make, stop } = useMaking();
  const openLibrary = (channel?: string) => setLibrary({ channel });
  // 편집이나 보관함을 보고 돌아와도 고르던 후보와 적던 이름이 그대로 있도록 숨겨만 둔다.
  const showIf = (isShown: boolean) => (isShown ? 'visible' : 'hidden');
  return (
    <>
      <Activity mode={showIf(editId === null && !library)}>
        {broadcastId === null ? (
          <HomeScreen
            onOpen={setBroadcastId}
            onOpenEdit={setEditId}
            onOpenLibrary={() => openLibrary()}
            isBusy={making?.status === 'running'}
          />
        ) : (
          <FindScreen
            key={broadcastId}
            id={broadcastId}
            onBack={() => setBroadcastId(null)}
            onOpenEdit={setEditId}
            onOpenLibrary={openLibrary}
          />
        )}
      </Activity>
      {editId !== null && (
        <Activity mode={showIf(!library)}>
          <EditScreen
            key={editId}
            id={editId}
            making={making}
            onMake={(choice, what) => void make(editId, choice, what)}
            onStopMaking={stop}
            onBack={() => setEditId(null)}
            onOpenEdit={setEditId}
            onOpenLibrary={openLibrary}
          />
        </Activity>
      )}
      {library && <LibraryScreen channel={library.channel} onBack={() => setLibrary(null)} />}
    </>
  );
}
