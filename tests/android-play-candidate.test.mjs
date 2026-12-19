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

test('Android launcher displays the native OLED dashboard with both schedule dates', () => {
  const root = 'widgets/android/app/src/main/';
  const source = readFileSync(root + 'java/com/lightflow/widgets/LightFlowWidgets.kt', 'utf8');
  const activity = source.slice(source.indexOf('class OpenSiteActivity'));
  assert.match(activity, /dashboard = OledDashboard/);
  assert.match(activity, /setContentView\(dashboard.view\)/);
  assert.match(activity, /fetchSchedule\(queue, date\.plusDays\(1\)\)/);
  assert.match(activity, /R\.string\.privacy_summary/);
  assert.match(activity, /handler\.removeCallbacks\(periodicReload\)/);
  assert.match(source, /future_schedule/);
});

test('the fourth widget supports keyguard and home screen and shares the existing background updates', () => {
  const root = 'widgets/android/app/src/main/';
  const manifest = readFileSync(root + 'AndroidManifest.xml', 'utf8');
  const controller = readFileSync(root + 'java/com/lightflow/widgets/LightFlowWidgets.kt', 'utf8');
  const config = readFileSync(root + 'res/xml/widget_quick_status_info.xml', 'utf8');
  assert.match(manifest, /\.QuickStatusWidgetProvider/);
  assert.match(config, /widgetCategory="(?:keyguard\|home_screen|home_screen\|keyguard)"/);
  assert.match(controller, /QuickStatusWidget\.render\(applicationContext/);
  assert.match(controller, /!QuickStatusWidget\.hasWidgets\(context\)/);
});
