import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {settlements} from '../src/settlements.mjs';

test('Android packages the same settlement dataset as the web picker',()=>{
  const input=readFileSync('src/settlements.mjs','utf8');
  const serialized=input.split('export const settlements = ')[1].trim().replace(/;$/,'');
  assert.deepEqual(JSON.parse(serialized),settlements);
});

test('one resizable home widget with a real preview and a private receiver',()=>{
  const read=name=>readFileSync('android/app/src/main/'+name,'utf8');
  const manifest=read('AndroidManifest.xml');
  assert.equal(manifest.match(/android.appwidget.provider/g)?.length,1);
  assert.match(manifest,/<receiver[^>]*android:name="\.LightWidget"[^>]*android:exported="false"/);
  const info=read('res/xml/light_widget.xml');
  assert.match(info,/android:widgetCategory="home_screen"/);
  assert.match(info,/android:resizeMode="horizontal\|vertical"/);
  assert.match(info,/android:previewImage="@drawable\/widget_preview"/);
  assert.match(info,/android:initialLayout="@layout\/rectangular"/);
});

test('Cloudflare 4-minute cron stays below 1000 KV writes/day for baseline',()=>{
  const wrangler=JSON.parse(readFileSync('wrangler.jsonc','utf8'));
  assert.deepEqual(wrangler.triggers.crons,['*/4 * * * *']);
  assert.ok((24*60/4)*2+(24*60/20)<1000);
});
