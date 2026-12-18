import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { extractChangelogSection } from '../scripts/release-notes.mjs';
import { parseChangelog } from '../src/utils/changelog';

test('extractChangelogSection parses version headings with or without v prefix', () => {
  const sample = [
    '# Changelog',
    '',
    '## [Unreleased]',
    '',
    '## [1.19.21] - 2026-12-18',
    '',
    '### Added',
    '- Added release notes viewer.',
    '',
    '## [1.19.2] - 2026-12-17',
    '- Earlier entry.',
  ].join('\n');

  assert.equal(extractChangelogSection(sample, '1.19.21'), '### Added\n- Added release notes viewer.');
  assert.equal(extractChangelogSection(sample, 'v1.19.21'), '### Added\n- Added release notes viewer.');
  assert.equal(extractChangelogSection(sample, '1.19.2'), '- Earlier entry.');
  assert.equal(extractChangelogSection(sample, '9.9.9'), null);
  assert.equal(extractChangelogSection(sample, 'Unreleased'), null);
});

test('CHANGELOG.md covers the active package version and parses cleanly for in-app viewing', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; license?: string };
  const markdown = readFileSync('CHANGELOG.md', 'utf8');
  const currentSection = extractChangelogSection(markdown, pkg.version);
  assert.ok(currentSection, `CHANGELOG.md must contain a section for v${pkg.version}`);

  const entries = parseChangelog(markdown);
  const current = entries.find((entry) => entry.version === pkg.version);
  assert.ok(current, `parseChangelog must include v${pkg.version}`);
  assert.ok(current.blocks.length > 0, `v${pkg.version} should have parsed note blocks`);
  assert.equal(pkg.license, 'UNLICENSED');
});

test('proprietary license, release notes CI wiring, and Settings What’s New dialog stay aligned', () => {
  const license = readFileSync('LICENSE', 'utf8');
  const workflow = readFileSync('.github/workflows/release.yml', 'utf8');
  const settings = readFileSync('src/pages/settings.tsx', 'utf8');
  const readme = readFileSync('README.md', 'utf8');

  assert.match(license, /All rights reserved\./i);
  assert.match(license, /sell, resell/i);
  assert.match(workflow, /scripts\/release-notes\.mjs/);
  assert.match(workflow, /--notes-file release-notes\.md/);
  assert.match(settings, /ChangelogModal/);
  assert.match(settings, /What&apos;s New/);
  assert.match(readme, /CHANGELOG\.md/);
  assert.match(readme, /\[LICENSE\]\(LICENSE\)/);
});
