import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^v/i, '');
}

/**
 * Extracts the Markdown body for a specific release heading (`## [1.19.21]` or `## 1.19.21`)
 * from a Keep-a-Changelog formatted document.
 */
export function extractChangelogSection(markdown, targetVersion) {
  const version = normalizeVersion(targetVersion);
  if (!version) return null;

  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const escaped = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const headingPattern = new RegExp(`^##\\s+(?:\\[${escaped}\\]|${escaped})(?:\\s*[-–—].*)?$`);

  let start = -1;
  let end = lines.length;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (start === -1) {
      if (headingPattern.test(line.trim())) start = i + 1;
    } else if (/^##\s+/.test(line.trim())) {
      end = i;
      break;
    }
  }
  if (start === -1) return null;
  const body = lines.slice(start, end).join('\n').trim();
  return body.length > 0 ? body : null;
}

function parseFlag(name) {
  const index = process.argv.indexOf(name);
  if (index === -1) return null;
  return process.argv[index + 1] ?? null;
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  const version = normalizeVersion(parseFlag('--version') || pkg.version);
  const changelogPath = parseFlag('--file') || 'CHANGELOG.md';
  const outPath = parseFlag('--out');
  const checkMode = process.argv.includes('--check');

  const markdown = readFileSync(changelogPath, 'utf8');
  const section = extractChangelogSection(markdown, version);

  if (checkMode) {
    if (!section) {
      console.error(`CHANGELOG.md is missing release notes for v${version}.`);
      process.exit(1);
    }
    console.log(`Verified CHANGELOG.md contains release notes for v${version}.`);
    process.exit(0);
  }

  const output =
    section ??
    `Desktop release v${version}. Existing installations update automatically via Check for Updates.`;

  if (outPath) {
    writeFileSync(outPath, `${output}\n`, 'utf8');
    console.log(
      section
        ? `Wrote release notes for v${version} to ${outPath}.`
        : `No CHANGELOG.md entry for v${version}; wrote fallback notes to ${outPath}.`,
    );
  } else {
    process.stdout.write(`${output}\n`);
  }
}
