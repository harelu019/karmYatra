import { copyFile, chmod, mkdir, readFile, rename, rm, stat } from 'node:fs/promises';
import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

// Replace the existing per-user executable atomically. Leave account data,
// launcher configuration, and any currently running process untouched.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'src-tauri/target/release/karmyatra');
const destination = path.join(os.homedir(), '.local/opt/karmyatra/karmyatra');
const temporary = `${destination}.${randomUUID()}.new`;
const backup = path.join(root, 'src-tauri/target/install-backup/karmyatra-before-update');
let staged = false;
try {
  const built = await stat(source);
  if (!built.isFile() || built.size < 1000) throw new Error('Build the native application before installing.');
  const header = await readFile(source);
  if (header[0] !== 0x7f || header.subarray(1, 4).toString() !== 'ELF') throw new Error('Expected a Linux native executable.');
  // Only update the installation already identified by the existing launcher.
  await stat(destination);
  await mkdir(path.dirname(backup), { recursive: true });
  await copyFile(destination, backup);
  await copyFile(source, temporary); staged = true;
  await chmod(temporary, 0o755);
  const digest = data => createHash('sha256').update(data).digest('hex');
  if (digest(header) !== digest(await readFile(temporary))) throw new Error('Installed copy failed verification.');
  await rename(temporary, destination); staged = false;
  console.log(`Updated ${destination}`);
  console.log(`Verified SHA-256: ${digest(header)}`);
  console.log('Reopen karmyatra. to use the update. A running session was left intact.');
} catch (error) {
  if (staged) await rm(temporary, { force: true }).catch(() => {});
  console.error(`Installation could not finish: ${error.message}`);
  process.exitCode = 1;
}
