import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  bumpPackageJsonFile,
  computeAndroidVersionCode,
  incrementPatchVersion,
  parseSemver,
  replacePackageJsonVersion,
  runWithPatchBump,
} from '../scripts/bump-version.mjs';

console.log('--- RUNNING BUILD-TIME PATCH VERSION BUMP TESTS ---');

async function runTests() {
  // 1. Verify semver parsing & Android versionCode formula
  {
    assert.deepEqual(parseSemver('0.1.0'), { major: 0, minor: 1, patch: 0 });
    assert.equal(computeAndroidVersionCode('0.1.0'), 100);
    assert.equal(computeAndroidVersionCode('0.1.1'), 101);
    assert.equal(computeAndroidVersionCode('4.0.47'), 40047);
    assert.throws(() => parseSemver('1.2'), /Invalid semver/);
    console.log('PASS 1: Semver parsing & Android versionCode calculation verified');
  }

  // 2. Verify patch increment & base-100 rollover safety
  {
    assert.equal(incrementPatchVersion('0.1.0'), '0.1.1');
    assert.equal(incrementPatchVersion('0.1.98'), '0.1.99');
    assert.equal(incrementPatchVersion('0.1.99'), '0.2.0');
    assert.equal(incrementPatchVersion('0.99.99'), '1.0.0');
    assert.ok(computeAndroidVersionCode('0.2.0') > computeAndroidVersionCode('0.1.99'));
    assert.ok(computeAndroidVersionCode('1.0.0') > computeAndroidVersionCode('0.99.99'));
    console.log('PASS 2: Patch increment & rollover monotonicity verified');
  }

  // 3. Verify package.json replacement preserves indentation & trailing newline
  {
    const sample = '{\n  "name": "@goa-connect/mobile",\n  "version": "0.1.0",\n  "private": true\n}\n';
    const updated = replacePackageJsonVersion(sample, '0.1.1');
    assert.equal(
      updated,
      '{\n  "name": "@goa-connect/mobile",\n  "version": "0.1.1",\n  "private": true\n}\n'
    );
    console.log('PASS 3: package.json minimal diff replacement verified');
  }

  // 4. Verify dry-run vs write and rollback on failed build / commit on succeeded build
  {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goa-connect-version-test-'));
    try {
      const pkgPath = path.join(tempDir, 'package.json');
      const initialContent = '{\n  "name": "@goa-connect/mobile",\n  "version": "0.1.0"\n}\n';
      fs.writeFileSync(pkgPath, initialContent, 'utf8');

      // Dry run does not mutate disk
      const dry = bumpPackageJsonFile(pkgPath, { dryRun: true });
      assert.equal(dry.previousVersion, '0.1.0');
      assert.equal(dry.nextVersion, '0.1.1');
      assert.equal(fs.readFileSync(pkgPath, 'utf8'), initialContent);

      // Failed child command reverts package.json back to 0.1.0
      const failExit = await runWithPatchBump(
        [process.execPath, '-e', 'process.exit(2)'],
        { packageJsonPath: pkgPath, skipBump: false, cwd: tempDir }
      );
      assert.equal(failExit, 2);
      assert.equal(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version, '0.1.0');

      // Successful child sees 0.1.1 during execution and persists 0.1.1 after exit 0
      const okExit = await runWithPatchBump(
        [
          process.execPath,
          '-e',
          'const fs=require("fs"); if(JSON.parse(fs.readFileSync("package.json","utf8")).version!=="0.1.1") process.exit(3);',
        ],
        { packageJsonPath: pkgPath, skipBump: false, cwd: tempDir }
      );
      assert.equal(okExit, 0);
      assert.equal(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version, '0.1.1');

      // SKIP_VERSION_BUMP=true leaves 0.1.1 unchanged
      const skipExit = await runWithPatchBump(
        [process.execPath, '-e', 'process.exit(0)'],
        { packageJsonPath: pkgPath, skipBump: true, cwd: tempDir }
      );
      assert.equal(skipExit, 0);
      assert.equal(JSON.parse(fs.readFileSync(pkgPath, 'utf8')).version, '0.1.1');
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    console.log('PASS 4: Build success persistence, failure rollback, dry-run & skip flag verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
