/** Stop showing a spinner after a short wait, without cancelling or retrying
 * a write that Firestore may have durably queued while offline. Its original
 * promise still reports the eventual server acknowledgement or rejection. */
export async function observePendingWrite<T>(
  write: Promise<T>,
  onPending: () => void,
  delayMs = 10_000,
): Promise<T> {
  const timeout = setTimeout(onPending, delayMs);
  try {
    return await write;
  } finally {
    clearTimeout(timeout);
  }
}
