import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Play candidate targets API 36 and produces both review bundle and device APK', () => {
  const gradle = readFileSync('widgets/android/app/build.gradle.kts', 'utf8');
  const ci = readFileSync('.github/workflows/android-apk.yml', 'utf8');
  assert.match(gradle, /targetSdk = 36/);
  assert.match(ci, /assembleDebug bundleRelease/);
  assert.match(ci, /app-release\.aab/);
});

test('Android launcher shows its own verified schedule and in-app privacy notice', () => {
  const source = readFileSync('widgets/android/app/src/main/java/com/lightflow/widgets/LightFlowWidgets.kt', 'utf8');
  const activity = source.slice(source.indexOf('class OpenSiteActivity'));
  assert.match(activity, /setContentView\(scroll\)/);
  assert.match(activity, /val schedule = fetchSchedule\(queue\)/);
  assert.match(activity, /summary\.text = "Графік недоступний"/);
  assert.match(activity, /R\.string\.privacy_summary/);
  assert.match(activity, /handler\.removeCallbacks\(periodicReload\)/);
});
