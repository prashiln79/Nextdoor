import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const DEFAULT_PACKAGE_JSON_PATH = path.resolve(__dirname, '../package.json');

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

/**
 * Parses a strict `major.minor.patch` version string into integer components.
 */
export function parseSemver(version) {
  const match = SEMVER_RE.exec(String(version).trim());
  if (!match) {
    throw new Error(
      `Invalid semver version "${version}". Expected "major.minor.patch" (e.g. "0.1.0").`
    );
  }
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

/**
 * Computes Android `versionCode` matching `app.config.ts`:
 * `major * 10000 + minor * 100 + patch`.
 */
export function computeAndroidVersionCode(version) {
  const { major, minor, patch } = parseSemver(version);
  return major * 10000 + minor * 100 + patch;
}

/**
 * Increments the patch component while keeping `versionCode` strictly monotonic
 * (rolling 99 -> next minor/major so patch never collides with `minor * 100`).
 */
export function incrementPatchVersion(version) {
  const { major, minor, patch } = parseSemver(version);
  if (patch < 99) {
    return `${major}.${minor}.${patch + 1}`;
  }
  if (minor < 99) {
    return `${major}.${minor + 1}.0`;
  }
  return `${major + 1}.0.0`;
}

/**
 * Replaces the top-level `"version"` string inside raw `package.json` text while
 * preserving existing formatting and trailing newline.
 */
export function replacePackageJsonVersion(rawContent, nextVersion) {
  parseSemver(nextVersion);
  const parsed = JSON.parse(rawContent);
  if (typeof parsed.version !== 'string') {
    throw new Error('package.json is missing a string "version" field.');
  }
  const versionPattern = /^(\s*"version"\s*:\s*")[^"]+(")/m;
  if (versionPattern.test(rawContent)) {
    return rawContent.replace(versionPattern, `$1${nextVersion}$2`);
  }
  parsed.version = nextVersion;
  return `${JSON.stringify(parsed, null, 2)}\n`;
}

/**
 * Increments the patch version in the target `package.json` unless `dryRun` is true.
 */
export function bumpPackageJsonFile(
  packageJsonPath = DEFAULT_PACKAGE_JSON_PATH,
  { dryRun = false } = {}
) {
  const originalContent = fs.readFileSync(packageJsonPath, 'utf8');
  const parsed = JSON.parse(originalContent);
  const previousVersion = parsed.version;
  const nextVersion = incrementPatchVersion(previousVersion);
  const previousVersionCode = computeAndroidVersionCode(previousVersion);
  const nextVersionCode = computeAndroidVersionCode(nextVersion);
  const updatedContent = replacePackageJsonVersion(originalContent, nextVersion);

  if (!dryRun) {
    fs.writeFileSync(packageJsonPath, updatedContent, 'utf8');
  }

  return {
    previousVersion,
    nextVersion,
    previousVersionCode,
    nextVersionCode,
    originalContent,
  };
}

/**
 * Runs a build command with a temporary patch version bump and reverts `package.json`
 * if the build fails or is interrupted.
 */
export async function runWithPatchBump(
  commandArgs,
  {
    packageJsonPath = DEFAULT_PACKAGE_JSON_PATH,
    skipBump = process.env.SKIP_VERSION_BUMP === 'true' || process.env.SKIP_VERSION_BUMP === '1',
    cwd = path.dirname(packageJsonPath),
  } = {}
) {
  if (!Array.isArray(commandArgs) || commandArgs.length === 0) {
    throw new Error('Missing build command after "--run".');
  }

  let bumpResult = null;
  if (!skipBump) {
    bumpResult = bumpPackageJsonFile(packageJsonPath);
    console.log(
      `[version] Bumped mobile version: ${bumpResult.previousVersion} (versionCode ${bumpResult.previousVersionCode}) -> ${bumpResult.nextVersion} (versionCode ${bumpResult.nextVersionCode})`
    );
  } else {
    console.log('[version] SKIP_VERSION_BUMP enabled; keeping current package.json version.');
  }

  const restoreOriginal = () => {
    if (!bumpResult) return;
    fs.writeFileSync(packageJsonPath, bumpResult.originalContent, 'utf8');
    bumpResult = null;
  };

  const [cmd, ...args] = commandArgs;

  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      cwd,
      stdio: 'inherit',
      shell: process.platform === 'win32',
    });

    const handleSignal = (signal) => {
      if (!child.killed) {
        child.kill(signal);
      }
      restoreOriginal();
      console.error(`\n[version] Build interrupted (${signal}); reverted package.json version.`);
      resolve(signal === 'SIGINT' ? 130 : 143);
    };

    process.once('SIGINT', handleSignal);
    process.once('SIGTERM', handleSignal);

    const cleanupListeners = () => {
      process.removeListener('SIGINT', handleSignal);
      process.removeListener('SIGTERM', handleSignal);
    };

    child.on('error', (err) => {
      cleanupListeners();
      const revertedTo = bumpResult?.previousVersion;
      restoreOriginal();
      console.error(
        `[version] Failed to start "${cmd}": ${err.message}${revertedTo ? ` (reverted to ${revertedTo})` : ''}`
      );
      resolve(1);
    });

    child.on('close', (code) => {
      cleanupListeners();
      if (code === 0) {
        if (bumpResult) {
          console.log(
            `[version] Build succeeded; kept ${bumpResult.nextVersion} (versionCode ${bumpResult.nextVersionCode}) in ${path.basename(packageJsonPath)}.`
          );
        }
        resolve(0);
        return;
      }

      const revertedTo = bumpResult?.previousVersion;
      const exitCode = typeof code === 'number' ? code : 1;
      restoreOriginal();
      if (revertedTo) {
        console.error(
          `[version] Build failed (exit ${exitCode}); reverted ${path.basename(packageJsonPath)} to ${revertedTo}.`
        );
      }
      resolve(exitCode);
    });
  });
}

function isExecutedDirectly() {
  if (!process.argv[1]) return false;
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(__filename);
  } catch {
    return false;
  }
}

async function main() {
  const args = process.argv.slice(2);
  const runIdx = args.indexOf('--run');
  if (runIdx !== -1) {
    const exitCode = await runWithPatchBump(args.slice(runIdx + 1));
    process.exit(exitCode);
  }

  const dryRun = args.includes('--dry-run');
  const result = bumpPackageJsonFile(DEFAULT_PACKAGE_JSON_PATH, { dryRun });
  console.log(
    `[version] ${dryRun ? 'Next' : 'Bumped'} mobile version: ${result.previousVersion} (versionCode ${result.previousVersionCode}) -> ${result.nextVersion} (versionCode ${result.nextVersionCode})`
  );
}

if (isExecutedDirectly()) {
  main().catch((err) => {
    console.error(`[version] ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  });
}
