export const DEFAULT_PACKAGE_JSON_PATH: string;

export interface SemverParts {
  major: number;
  minor: number;
  patch: number;
}

export interface BumpPackageJsonResult {
  previousVersion: string;
  nextVersion: string;
  previousVersionCode: number;
  nextVersionCode: number;
  originalContent: string;
}

export function parseSemver(version: string): SemverParts;
export function computeAndroidVersionCode(version: string): number;
export function incrementPatchVersion(version: string): string;
export function replacePackageJsonVersion(rawContent: string, nextVersion: string): string;
export function bumpPackageJsonFile(
  packageJsonPath?: string,
  options?: { dryRun?: boolean }
): BumpPackageJsonResult;
export function runWithPatchBump(
  commandArgs: string[],
  options?: {
    packageJsonPath?: string;
    skipBump?: boolean;
    cwd?: string;
  }
): Promise<number>;
