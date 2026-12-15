import test from 'node:test';
import assert from 'node:assert/strict';
import { settlements } from '../src/settlements.mjs';
import { landingResponse } from '../src/landing.mjs';
test('settlements include all four districts and preserve unique official codes',()=>{
  assert.equal(settlements.length,854);
  assert.equal(new Set(settlements.map(s=>s.id)).size,settlements.length);
  assert.equal(new Set(settlements.map(s=>s.district)).size,4);
  assert.equal(settlements.filter(s=>s.type==='місто').length,16);
  assert.ok(settlements.every(s=>s.id.startsWith('UA71')&&s.name&&s.community&&s.district&&!('queue' in s)));
});
test('website offers a settlement search, separate manual queue selection and official address verification',async()=>{
  const html=await (await landingResponse()).text();
  assert.match(html,/id="settlement-search"/);
  assert.match(html,/id="settlement-select"/);
  assert.match(html,/id="queue-select"/);
  assert.match(html,/lightflow\.settlement/);
  assert.match(html,/https:\/\/www\.cherkasyoblenergo\.com\/off/);
  assert.match(html,/Підчергу потрібно визначити за адресою/);
});
