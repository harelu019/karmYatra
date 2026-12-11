import { build } from 'esbuild';
import { readdir, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

const directory = path.resolve('node_modules/.cache/karmyatra-tests');
await mkdir(directory, { recursive: true });
const files = (await readdir('tests')).filter(name => name.endsWith('.test.ts')).sort();
if (!files.length) throw new Error('No test files found in tests/');

await build({
  entryPoints: files.map(name => path.join('tests', name)),
  outdir: directory,
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  alias: { '@': path.resolve('src') },
  outExtension: { '.js': '.mjs' },
  logLevel: 'warning',
});

// Each file has its own process, clock, module cache and global browser doubles.
// Run the whole suite even when one file fails so the report lists every affected area.
const failed = [];
for (const name of files) {
  const compiled = path.join(directory, name.replace(/\.ts$/, '.mjs'));
  const result = spawnSync(process.execPath, ['--unhandled-rejections=strict', compiled], {
    stdio: 'inherit',
    timeout: 90_000,
    killSignal: 'SIGKILL',
  });
  if (result.status !== 0) {
    const reason = result.error?.message ?? result.signal ?? `exit ${result.status}`;
    failed.push(`${name} (${reason})`);
  }
}
console.log(`\n${files.length - failed.length}/${files.length} test files passed.`);
if (failed.length) {
  console.error(failed.join('\n'));
  process.exitCode = 1;
}
