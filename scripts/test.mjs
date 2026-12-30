import { build } from 'esbuild';
import { readdir, mkdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

const directory = path.resolve('node_modules/.cache/karmyatra-tests');
await mkdir(directory, { recursive: true });

const filters = process.argv
  .slice(2)
  .map((arg) => arg.trim().toLowerCase())
  .filter((arg) => arg && !arg.startsWith('-'));

const allFiles = (await readdir('tests')).filter((name) => name.endsWith('.test.ts')).sort();
const files = filters.length
  ? allFiles.filter((name) => {
      const lower = name.toLowerCase();
      return filters.some((filter) => lower.includes(filter));
    })
  : allFiles;

if (!files.length) {
  console.error(
    filters.length
      ? `No test files in tests/ matched filter(s): ${filters.join(', ')}`
      : 'No test files found in tests/',
  );
  process.exit(1);
}

const startedAt = Date.now();
await build({
  entryPoints: files.map((name) => path.join('tests', name)),
  outdir: directory,
  bundle: true,
  format: 'esm',
  platform: 'node',
  packages: 'external',
  alias: { '@': path.resolve('src') },
  outExtension: { '.js': '.mjs' },
  logLevel: 'warning',
});

const requestedConcurrency = Number(process.env.TEST_CONCURRENCY || 0);
const defaultConcurrency = Math.min(Math.max(2, os.availableParallelism?.() ?? os.cpus().length ?? 2), 6);
const concurrency = Number.isFinite(requestedConcurrency) && requestedConcurrency > 0
  ? Math.max(1, Math.min(requestedConcurrency, files.length))
  : Math.min(defaultConcurrency, files.length);

const TIMEOUT_MS = 90_000;

function runOneTest(name) {
  const compiled = path.join(directory, name.replace(/\.ts$/, '.mjs'));
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['--unhandled-rejections=strict', compiled], {
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    let timedOut = false;

    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, TIMEOUT_MS);

    child.stdout.on('data', (chunk) => { stdout += chunk; });
    child.stderr.on('data', (chunk) => { stderr += chunk; });
    child.on('error', (error) => {
      clearTimeout(timer);
      resolve({ name, ok: false, reason: error.message, stdout, stderr });
    });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (code === 0 && !timedOut) {
        resolve({ name, ok: true, reason: '', stdout, stderr });
      } else {
        const reason = timedOut ? `timeout after ${TIMEOUT_MS}ms` : (signal ?? `exit ${code}`);
        resolve({ name, ok: false, reason, stdout, stderr });
      }
    });
  });
}

// Each file runs in its own isolated Node process (own clock, module cache, and DOM doubles).
// Bounded concurrency cuts full-suite runtime sharply without interleaving output on failures.
const results = new Array(files.length);
let cursor = 0;

async function worker() {
  while (cursor < files.length) {
    const index = cursor;
    cursor += 1;
    results[index] = await runOneTest(files[index]);
  }
}

await Promise.all(Array.from({ length: concurrency }, () => worker()));

const failed = [];
for (const result of results) {
  if (!result.ok) {
    failed.push(`${result.name} (${result.reason})`);
    process.stderr.write(`\n--- FAIL: ${result.name} (${result.reason}) ---\n`);
    if (result.stdout) process.stderr.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
  }
}

const elapsedSec = ((Date.now() - startedAt) / 1000).toFixed(1);
console.log(
  `\n${files.length - failed.length}/${files.length} test files passed` +
    `${filters.length ? ` (filtered: ${filters.join(', ')})` : ''} in ${elapsedSec}s (concurrency=${concurrency}).`,
);
if (failed.length) {
  console.error(failed.join('\n'));
  process.exitCode = 1;
}
