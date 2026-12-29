/**
 * Pure, dependency-free manifest and lockfile root-version helpers.
 * These run cleanly on any platform (including web-only environments without Rust/Cargo)
 * and intentionally never mutate third-party dependency entries or checksums.
 */

const SEMVER_RE = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;

export function isValidSemver(version) {
  return typeof version === 'string' && SEMVER_RE.test(version.trim());
}

function findCargoPackageSection(tomlText) {
  const headerMatch = /^\[package\][ \t]*\r?\n/m.exec(tomlText);
  if (!headerMatch) return null;
  const bodyStart = headerMatch.index + headerMatch[0].length;
  const nextHeaderMatch = /^\[/m.exec(tomlText.slice(bodyStart));
  const bodyEnd = nextHeaderMatch ? bodyStart + nextHeaderMatch.index : tomlText.length;
  return {
    bodyStart,
    bodyEnd,
    body: tomlText.slice(bodyStart, bodyEnd),
  };
}

/**
 * Extract the `[package] version` from Cargo.toml text.
 */
export function parseCargoTomlVersion(tomlText) {
  const pkgSection = findCargoPackageSection(tomlText);
  if (!pkgSection) return null;
  const match = pkgSection.body.match(/^version\s*=\s*"([^"]+)"/m);
  return match ? match[1] : null;
}

/**
 * Update only the `[package] version` field inside Cargo.toml text.
 */
export function reconcileCargoTomlVersion(tomlText, targetVersion) {
  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}". Expected semver (e.g. 1.2.3).`);
  }
  const pkgSection = findCargoPackageSection(tomlText);
  const versionMatch = pkgSection?.body.match(/^(version\s*=\s*")([^"]+)(")/m);
  if (!pkgSection || !versionMatch) {
    throw new Error('Could not find [package] version in Cargo.toml.');
  }
  const previousVersion = versionMatch[2];
  if (previousVersion === targetVersion) {
    return { changed: false, previousVersion, nextText: tomlText };
  }
  const updatedBody = pkgSection.body.replace(
    /^(version\s*=\s*")([^"]+)(")/m,
    `$1${targetVersion}$3`,
  );
  const nextText = tomlText.slice(0, pkgSection.bodyStart) + updatedBody + tomlText.slice(pkgSection.bodyEnd);
  return { changed: nextText !== tomlText, previousVersion, nextText };
}

/**
 * Find the version of a specific crate block inside Cargo.lock text.
 * Matches only the `[[package]]` block whose `name` matches `packageName` exactly.
 */
export function parseCargoLockPackageVersion(lockText, packageName = 'karmyatra') {
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRe = new RegExp(
    `(\\[\\[package\\]\\]\\s*\\r?\\nname\\s*=\\s*"${escaped}"\\s*\\r?\\nversion\\s*=\\s*")([^"]+)(")`,
  );
  const match = lockText.match(blockRe);
  return match ? match[2] : null;
}

/**
 * Update only the root application crate version in Cargo.lock.
 * Never alters any third-party crate, dependency list, source, or checksum.
 */
export function reconcileCargoLockRootVersion(lockText, targetVersion, packageName = 'karmyatra') {
  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}". Expected semver (e.g. 1.2.3).`);
  }
  const escaped = packageName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const blockRe = new RegExp(
    `(\\[\\[package\\]\\]\\s*\\r?\\nname\\s*=\\s*"${escaped}"\\s*\\r?\\nversion\\s*=\\s*")([^"]+)(")`,
  );
  const matches = lockText.match(new RegExp(blockRe.source, 'g'));
  if (!matches || matches.length === 0) {
    throw new Error(`Could not find [[package]] entry for "${packageName}" in Cargo.lock.`);
  }
  if (matches.length > 1) {
    throw new Error(`Found multiple [[package]] entries for "${packageName}" in Cargo.lock; refusing ambiguous edit.`);
  }
  const previousVersion = lockText.match(blockRe)[2];
  if (previousVersion === targetVersion) {
    return { changed: false, previousVersion, nextText: lockText };
  }
  const nextText = lockText.replace(blockRe, `$1${targetVersion}$3`);
  return { changed: nextText !== lockText, previousVersion, nextText };
}

/**
 * Update only the root `version` and `packages[""].version` fields in package-lock.json.
 * Preserves line endings and trailing newline without modifying any dependency entry.
 */
export function reconcileNpmLockRootVersion(lockJsonText, targetVersion) {
  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}". Expected semver (e.g. 1.2.3).`);
  }
  const parsed = JSON.parse(lockJsonText);
  const previousVersion = typeof parsed.version === 'string' ? parsed.version : null;
  const previousRoot = typeof parsed.packages?.['']?.version === 'string'
    ? parsed.packages[''].version
    : null;
  if (previousVersion === targetVersion && previousRoot === targetVersion) {
    return { changed: false, previousVersion, previousRoot, nextText: lockJsonText };
  }
  const usesCrlf = lockJsonText.includes('\r\n');
  const trailingNewline = lockJsonText.endsWith('\n');
  parsed.version = targetVersion;
  if (parsed.packages && parsed.packages[''] && typeof parsed.packages[''] === 'object') {
    parsed.packages[''].version = targetVersion;
  }
  let nextText = JSON.stringify(parsed, null, 2);
  if (trailingNewline) nextText += '\n';
  if (usesCrlf) nextText = nextText.replace(/\n/g, '\r\n');
  return { changed: true, previousVersion, previousRoot, nextText };
}

/**
 * Update only the top-level `version` field in a JSON manifest (package.json or tauri.conf.json).
 */
export function reconcileJsonManifestVersion(jsonText, targetVersion) {
  if (!isValidSemver(targetVersion)) {
    throw new Error(`Invalid target version "${targetVersion}". Expected semver (e.g. 1.2.3).`);
  }
  const parsed = JSON.parse(jsonText);
  const previousVersion = typeof parsed.version === 'string' ? parsed.version : null;
  if (previousVersion === targetVersion) {
    return { changed: false, previousVersion, nextText: jsonText };
  }
  const usesCrlf = jsonText.includes('\r\n');
  const trailingNewline = jsonText.endsWith('\n');
  parsed.version = targetVersion;
  let nextText = JSON.stringify(parsed, null, 2);
  if (trailingNewline) nextText += '\n';
  if (usesCrlf) nextText = nextText.replace(/\n/g, '\r\n');
  return { changed: true, previousVersion, nextText };
}

const DEPENDENCY_SECTIONS = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
  'peerDependencies',
];

function sortedEntries(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return [];
  return Object.entries(obj).sort(([a], [b]) => a.localeCompare(b));
}

function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const parts = sortedEntries(value).map(([k, v]) => `${JSON.stringify(k)}:${stableStringify(v)}`);
  return `{${parts.join(',')}}`;
}

/**
 * Compare dependency specifiers between package.json and package-lock.json's root
 * entry (`packages[""]`) offline so CI and local checks catch `npm ci` EUSAGE drift
 * immediately with actionable messages.
 */
export function checkNpmLockManifestSync(packageJsonText, lockJsonText) {
  const pkg = JSON.parse(packageJsonText);
  const lock = JSON.parse(lockJsonText);
  const root = lock?.packages?.[''];
  const issues = [];

  if (!root || typeof root !== 'object') {
    issues.push('package-lock.json is missing the root packages[""] entry.');
    return issues;
  }

  for (const section of DEPENDENCY_SECTIONS) {
    const pkgMap = pkg[section] && typeof pkg[section] === 'object' ? pkg[section] : {};
    const lockMap = root[section] && typeof root[section] === 'object' ? root[section] : {};
    const keys = new Set([...Object.keys(pkgMap), ...Object.keys(lockMap)]);
    for (const name of [...keys].sort((a, b) => a.localeCompare(b))) {
      const inPkg = Object.prototype.hasOwnProperty.call(pkgMap, name);
      const inLock = Object.prototype.hasOwnProperty.call(lockMap, name);
      if (inPkg && !inLock) {
        issues.push(`${section}.${name}: present in package.json (${pkgMap[name]}) but missing from package-lock.json`);
      } else if (!inPkg && inLock) {
        issues.push(`${section}.${name}: present in package-lock.json (${lockMap[name]}) but removed from package.json`);
      } else if (pkgMap[name] !== lockMap[name]) {
        issues.push(`${section}.${name}: package.json has "${pkgMap[name]}" but package-lock.json has "${lockMap[name]}"`);
      }
    }
  }

  const pkgOverrides = pkg.overrides ?? null;
  const lockOverrides = root.overrides ?? lock.overrides ?? null;
  // npm lockfile v3 omits top-level `overrides` from package-lock.json, so only
  // compare overrides when the lockfile explicitly records them.
  if (lockOverrides !== null) {
    if (stableStringify(pkgOverrides) !== stableStringify(lockOverrides)) {
      issues.push('overrides: package.json overrides differ from package-lock.json.');
    }
  }

  return issues;
}

