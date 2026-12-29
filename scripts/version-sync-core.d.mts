export interface VersionReconcileResult {
  changed: boolean;
  previousVersion: string | null;
  nextText: string;
}

export interface NpmLockReconcileResult extends VersionReconcileResult {
  previousRoot: string | null;
}

export function isValidSemver(version: string): boolean;
export function parseCargoTomlVersion(tomlText: string): string | null;
export function reconcileCargoTomlVersion(tomlText: string, targetVersion: string): VersionReconcileResult;
export function parseCargoLockPackageVersion(lockText: string, packageName?: string): string | null;
export function reconcileCargoLockRootVersion(
  lockText: string,
  targetVersion: string,
  packageName?: string,
): VersionReconcileResult;
export function reconcileNpmLockRootVersion(lockJsonText: string, targetVersion: string): NpmLockReconcileResult;
export function reconcileJsonManifestVersion(jsonText: string, targetVersion: string): VersionReconcileResult;
export function checkNpmLockManifestSync(packageJsonText: string, lockJsonText: string): string[];
