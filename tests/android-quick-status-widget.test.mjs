import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = 'widgets/android/app/src/main/';
const source = readFileSync(root + 'java/com/lightflow/widgets/QuickStatusWidget.kt', 'utf8');
const info = readFileSync(root + 'res/xml/widget_quick_status_info.xml', 'utf8');
const layout = readFileSync(root + 'res/layout/widget_quick_status.xml', 'utf8');

test('compact fourth widget declares lock and launcher support without lock bypass', () => {
  assert.match(info, /android:widgetCategory="home_screen\|keyguard"/);
  assert.match(info, /android:targetCellHeight="1"/);
  assert.match(info, /android:initialKeyguardLayout="@layout\/widget_quick_status"/);
  assert.match(layout, /android:id="@android:id\/background"/);
  assert.match(source, /Intent\(context, OpenSiteActivity::class\.java\)/);
  assert.doesNotMatch(source, /showWhenLocked|dismissKeyguard|SYSTEM_ALERT_WINDOW/i);
});

test('quick widget presents only the next interval with a same-queue tomorrow fallback', () => {
  assert.match(source, /it\.date == now\.toLocalDate\(\)/);
  assert.match(source, /tomorrow\.queue == today\?\.queue/);
  assert.match(source, /tomorrow\.date == now\.toLocalDate\(\)\.plusDays\(1\)/);
  assert.match(source, /val range = next\?\.let/);
  assert.doesNotMatch(source, /current\.(start|end)/);
  assert.match(source, /Далі невідомо/);
});
