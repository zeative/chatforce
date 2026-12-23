// Releases the Android app as it is committed. Installed apps take an update by themselves, so that is all it sends
// while the native parts are the same (fingerprint.config.js). When they changed it builds a new APK on Expo's servers
// and puts it in the repository's "android" release, where installed apps find it (src/update.ts).
//   EXPO_TOKEN=… npm run release        needs git and gh; on main .github/workflows/mobile.yml runs it
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const CHANNEL = 'preview'; // eas.json: the profile that builds an APK
const TAG = 'android';
const APK = 'Chatforce-android.apk';

// Without .env files: what is in them on your own computer must not end up in everyone's app.
const env = { ...process.env, EXPO_NO_DOTENV: '1' };
const run = (cmd, ...args) => execFileSync(cmd, args, { cwd: root, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'], maxBuffer: 1 << 28 }).trim();
const eas = (...args) => JSON.parse(run('npx', '--yes', 'eas-cli@28', ...args, '--json'));

if (run('git', 'status', '--porcelain', '.')) throw new Error('Commit your changes first.');
// 1.0.<commits to the app>: no version to raise by hand.
const version = `1.0.${run('git', 'rev-list', '--count', 'HEAD', '.')}`;
const what = `${version}: ${run('git', 'log', '-1', '--format=%s', '.')}`;
const runtime = JSON.parse(run('npx', 'expo-updates', 'runtimeversion:resolve', '--platform', 'android')).runtimeVersion;
const repo = run('gh', 'repo', 'view', '--json', 'url', '--jq', '.url');
// The APK people install now, and what native parts it has.
let out = null;
try {
  out = JSON.parse(run('gh', 'release', 'download', TAG, '--pattern', 'latest.json', '--output', '-'));
} catch {}
console.log(`${what}\nNative parts ${runtime}: ${out?.runtime === runtime ? `the same as in the APK of ${out.version}` : 'new, so this needs a new APK'}`);

// The version is written into app.json for as long as Expo reads it.
function withVersion(work) {
  const file = join(root, 'app.json');
  const before = readFileSync(file, 'utf8');
  writeFileSync(file, before.replace(/"version": "[^"]*"/, `"version": "${version}"`));
  try {
    return work();
  } finally {
    writeFileSync(file, before);
  }
}

if (out?.runtime !== runtime) {
  // Perhaps a release that was cut short has built it already.
  let [build] = eas('build:list', '--platform', 'android', '--channel', CHANNEL, '--runtime-version', runtime, '--status', 'finished', '--limit', '1', '--non-interactive');
  if (!build) {
    [build] = withVersion(() => eas('build', '--platform', 'android', '--profile', CHANNEL, '--message', what, '--no-wait', '--non-interactive'));
    console.log(`Building ${build.id}`);
    while (!['FINISHED', 'ERRORED', 'CANCELED'].includes(build.status)) {
      await new Promise((r) => setTimeout(r, 30_000));
      build = eas('build:view', build.id);
    }
  }
  if (build.status !== 'FINISHED') throw new Error(`The build ended as ${build.status}.`);
  if (build.runtime?.version !== runtime) throw new Error(`The build is for ${build.runtime?.version}, not ${runtime}: it would get no updates.`);

  const dir = mkdtempSync(join(tmpdir(), 'chatforce-'));
  const file = await fetch(build.artifacts.applicationArchiveUrl);
  if (!file.ok) throw new Error(`The APK couldn't be downloaded (${file.status}).`);
  writeFileSync(join(dir, APK), Buffer.from(await file.arrayBuffer()));
  out = { version: build.appVersion, runtime, url: `${repo}/releases/download/${TAG}/${APK}` };
  writeFileSync(join(dir, 'latest.json'), `${JSON.stringify(out, null, 2)}\n`);
  // Never "latest": that is where installed desktop apps look for theirs.
  const there = run('gh', 'release', 'list', '--json', 'tagName', '--jq', `.[] | select(.tagName == "${TAG}") | .tagName`);
  if (!there) run('gh', 'release', 'create', TAG, '--latest=false', '--title', 'Chatforce for Android', '--notes', 'The Android app. Once it is installed it keeps itself up to date.');
  // The APK first: whoever reads latest.json must find it there.
  run('gh', 'release', 'upload', TAG, join(dir, APK), '--clobber');
  run('gh', 'release', 'upload', TAG, join(dir, 'latest.json'), '--clobber');
  console.log(`The APK of ${out.version} is out: ${repo}/releases/tag/${TAG}`);
}

if (out.version !== version) {
  const [update] = withVersion(() => eas('update', '--channel', CHANNEL, '--environment', CHANNEL, '--platform', 'android', '--message', what, '--non-interactive'));
  if (update.runtimeVersion !== runtime) throw new Error(`The update is for ${update.runtimeVersion}, not ${runtime}: no app will take it.`);
  console.log(`Sent ${version} to installed apps.`);
}
