export type PubkeyParseResult =
  | { ok: true; pubkey: string; keyIdHex: string | null }
  | { ok: false; error: string };

export type SignatureKeyIdResult =
  | { ok: true; keyIdHex: string | null }
  | { ok: false; error: string };

export type PrivateKeyValidationResult =
  | { ok: true; key: string }
  | { ok: false; error: string };

export function parseUpdaterPubkey(rawPubkey: unknown): PubkeyParseResult;
export function parseMinisignSignatureKeyId(rawSignature: unknown): SignatureKeyIdResult;
export function validateSigningPrivateKeyInput(rawPrivateKey: unknown): PrivateKeyValidationResult;
export function diagnoseSignerFailure(output: unknown): string;
