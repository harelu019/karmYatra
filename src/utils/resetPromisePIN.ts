import * as cloud from 'firebase/firestore';
import { getAuth } from 'firebase/auth';
import { collection, doc, getDocs, writeBatch } from '@/lib/dataStore';
import { LOCAL_WORKSPACE_UID, hydrateAccountDocuments, readAccountOutbox } from '@/lib/storage/localDatabase';
import { getFirestoreNetworkPaused } from '@/lib/firebaseNetwork';
import { isActiveAccount } from '@/lib/accountSync';
import { listOfflineIntents } from '@/lib/offlineIntentQueue';

/** Destructive account resets require a complete server view and acknowledged deletes. */
export async function resetPromisePIN(database: cloud.Firestore, uid: string, isCurrent: () => boolean): Promise<void> {
  const assertCurrent = () => { if (!uid || !isCurrent()) throw new Error('Your workspace changed. Reopen the PIN reset.'); };
  assertCurrent();
  const promises = collection(database, 'users', uid, 'promises');
  const security = doc(database, 'users', uid, 'userSettings', 'security');
  if (uid === LOCAL_WORKSPACE_UID) {
    const snapshot = await getDocs(promises);
    assertCurrent();
    const batch = writeBatch(database);
    snapshot.docs.forEach(item => batch.delete(item.ref));
    batch.delete(security);
    await batch.commit();
    return;
  }
  const assertConnected = () => {
    assertCurrent();
    if ((typeof navigator !== 'undefined' && navigator.onLine === false) || getFirestoreNetworkPaused()) {
      throw new Error('Connect to the internet to reset your PIN and confirm every cloud promise is deleted.');
    }
    if (!isActiveAccount(uid) || getAuth(database.app).currentUser?.uid !== uid) throw new Error('Reconnect to this account before resetting its PIN.');
  };
  const assertSynced = async () => {
    assertConnected();
    const [outbox, intents] = await Promise.all([readAccountOutbox(uid), listOfflineIntents(uid)]);
    if (outbox.length || intents.some(intent => intent.kind.startsWith('promise'))) {
      throw new Error('Finish syncing or reviewing saved changes in Sync status before resetting your PIN. Your promises and PIN are kept.');
    }
  };
  await assertSynced();
  const snapshot = await cloud.getDocsFromServer(promises);
  for (let offset = 0; offset < snapshot.docs.length; offset += 450) {
    await assertSynced();
    const batch = cloud.writeBatch(database);
    snapshot.docs.slice(offset, offset + 450).forEach(item => batch.delete(item.ref));
    await batch.commit();
  }
  await assertSynced();
  if (!(await cloud.getDocsFromServer(promises)).empty) {
    throw new Error('New promises appeared during the reset. Your PIN is kept; retry to delete the remaining promises.');
  }
  await assertSynced();
  await cloud.deleteDoc(security);
  await hydrateAccountDocuments(uid, [], { collectionPath: promises.path });
  await hydrateAccountDocuments(uid, [], { documentPath: security.path });
}
