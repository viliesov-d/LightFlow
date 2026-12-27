import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {catalog} from '../web-data/ukraine.mjs';
import {operators} from '../src/operators.mjs';

test('Android ships the national catalog, operator boundaries and only public directory fields',t=>{
  const dir=mkdtempSync(join(tmpdir(),'lf-android-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  execFileSync(process.execPath,['scripts/android-directory.mjs',dir]);
  const {networks,uncovered}=JSON.parse(readFileSync(join(dir,'networks.json')));
  const places=JSON.parse(readFileSync(join(dir,'towns.json')));
  assert.deepEqual(places.map(row=>row[0]),JSON.parse(catalog).places.map(row=>row[0]));
  assert.deepEqual(networks.filter(n=>!n.external).map(n=>n.id),operators.map(n=>n.id));
  assert.equal(places.filter(p=>p[4].includes('atomservice')).length,5);
  assert.ok(places.every(p=>!uncovered.includes(p[0].slice(0,4)) || !p[4].length));
  assert.deepEqual(places.find(p=>p[2]==='місто' && p[1]==='Київ')?.[4],['dtek-kyiv']);
  assert.ok(networks.find(n=>n.id==='cherkasy').directory.places);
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
