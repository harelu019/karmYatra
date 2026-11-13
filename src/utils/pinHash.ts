/**
 * Hashes a PIN using SHA-256 (Web Crypto API).
 * Returns a hex string representation of the hash.
 */
export async function hashPIN(pin: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(pin);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Verifies a PIN string against a known SHA-256 hex string.
 */
export async function verifyPIN(pin: string, hash: string): Promise<boolean> {
  const hashedInput = await hashPIN(pin);
  return hashedInput === hash;
}
