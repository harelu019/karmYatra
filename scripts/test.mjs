import { build } from 'esbuild';
import { readdir, mkdir } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import path from 'node:path';

// Compile tests with the same aliases as the app. No Node TypeScript loader is required.
const directory = path.resolve('node_modules/.cache/karmyatra-tests');
await mkdir(directory, { recursive: true });
const files = (await readdir('tests')).filter(name => name.endsWith('.test.ts'));
await build({ entryPoints: files.map(name => `tests/${name}`), outdir: directory, bundle: true,
  format: 'esm', platform: 'node', packages: 'external', alias: { '@': path.resolve('src') },
  outExtension: { '.js': '.mjs' }, logLevel: 'warning' });
for (const name of files) {
  const result = spawnSync(process.execPath, [path.join(directory, name.replace(/\.ts$/, '.mjs'))], { stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}
