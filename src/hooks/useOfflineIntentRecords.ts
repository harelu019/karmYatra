import { useEffect, useState } from 'react';
import { listOfflineIntents, subscribeOfflineIntents, type OfflineIntentRecord } from '@/lib/offlineIntentQueue';
import { LOCAL_WORKSPACE_UID } from '@/lib/storage/localDatabase';

const emptyItems: OfflineIntentRecord[] = [];

export function useOfflineIntentRecords(uid: string | undefined): { uid: string | undefined; items: OfflineIntentRecord[]; error?: string } {
  const [snapshot, setSnapshot] = useState<{ uid: string; items: OfflineIntentRecord[]; error?: string }>();
  useEffect(() => {
    if (!uid || uid === LOCAL_WORKSPACE_UID) return;
    let active = true;
    let request = 0;
    const refresh = () => {
      const current = ++request;
      void listOfflineIntents(uid).then(items => {
        if (active && current === request) setSnapshot({ uid, items });
      }).catch(() => {
        if (active && current === request) setSnapshot(previous => ({ uid, items: previous?.uid === uid ? previous.items : [], error: 'Could not read queued changes. Reload before making more changes.' }));
      });
    };
    const stop = subscribeOfflineIntents(refresh);
    refresh();
    return () => { active = false; stop(); };
  }, [uid]);
  return snapshot && snapshot.uid === uid ? snapshot : { uid, items: emptyItems };
}
