import { useSyncExternalStore } from 'react';
import { getImmersiveActivitySnapshot, subscribeImmersiveActivity } from '@/utils/immersiveActivity';

export function useImmersiveActive(): boolean {
  return useSyncExternalStore(subscribeImmersiveActivity, getImmersiveActivitySnapshot, () => false);
}
