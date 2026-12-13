import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  diagnoseSignerFailure,
  parseMinisignSignatureKeyId,
  parseUpdaterPubkey,
  validateSigningPrivateKeyInput,
} from "./releaseSigningCheck.mjs";

const require = createRequire(import.meta.url);

const tauriConfig = JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8"));
const envPubkey = (process.env.TAURI_UPDATER_PUBKEY || "").trim();
const confPubkey = (tauriConfig.plugins?.updater?.pubkey || "").trim();
const effectivePubkey = envPubkey || confPubkey;

const pubResult = parseUpdaterPubkey(effectivePubkey);
if (!pubResult.ok) {
  console.error(pubResult.error);
  process.exit(1);
}

const privResult = validateSigningPrivateKeyInput(process.env.TAURI_SIGNING_PRIVATE_KEY);
if (!privResult.ok) {
  console.error(privResult.error);
  process.exit(1);
}

const tempDir = mkdtempSync(join(tmpdir(), "karmyatra-signing-check-"));
try {
  const probePath = join(tempDir, "release-signing-probe.bin");
  writeFileSync(probePath, "karmyatra-release-signing-probe\n", "utf8");

  const tauriCliPath = require.resolve("@tauri-apps/cli/tauri.js");
  const signEnv = { ...process.env };
  // Use the exact raw secret value from CI (just like tauri-action -> tauri build)
  // so whitespace or formatting issues surface here in preflight rather than mid-release.
  const signRun = spawnSync(process.execPath, [tauriCliPath, "signer", "sign", probePath], {
    env: signEnv,
    encoding: "utf8",
    shell: false,
  });

  if (signRun.error) throw signRun.error;
  if (signRun.status !== 0) {
    console.error(diagnoseSignerFailure(`${signRun.stdout ?? ""}\n${signRun.stderr ?? ""}`));
    process.exit(1);
  }

  const signatureContent = readFileSync(`${probePath}.sig`, "utf8");
  const sigResult = parseMinisignSignatureKeyId(signatureContent);
  if (!sigResult.ok) {
    console.error(`Signing probe produced an unreadable signature: ${sigResult.error}`);
    process.exit(1);
  }

  if (sigResult.keyIdHex !== pubResult.keyIdHex) {
    console.error(
      `Updater public key ID (${pubResult.keyIdHex}) does not match TAURI_SIGNING_PRIVATE_KEY (${sigResult.keyIdHex}). ` +
        "Update TAURI_UPDATER_PUBKEY / plugins.updater.pubkey to the .key.pub from the same keypair as TAURI_SIGNING_PRIVATE_KEY.",
    );
    process.exit(1);
  }

  const pubSource = envPubkey ? "TAURI_UPDATER_PUBKEY" : "src-tauri/tauri.conf.json";
  console.log(`Verified signing keypair and password match (${pubSource}, key ID ${pubResult.keyIdHex}).`);
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
