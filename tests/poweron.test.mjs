import test from 'node:test';
import assert from 'node:assert/strict';
import { crc32, deflateSync } from 'node:zlib';
import { operators, trustedSource } from '../src/operators.mjs';
import { decodePng, sha256 } from '../src/schedule-png.mjs';
import { outageIntervals } from '../src/poweron.mjs';
import { readDate, readRows, zakarpattiaGrid } from '../src/zakarpattia-grid.mjs';
import { volynGrid } from '../src/volyn-grid.mjs';

const dates=['2026-12-26','2026-12-27'];
const lookup=id=>operators.find(op=>op.id===id);
function index(today,tomorrow='') {
  return Response.json({'hydra:totalItems':2,'hydra:member':[
    {option_key:'pw_gpv_image_today',value:today},
    {option_key:'pw_gpv_image_tomorrow',value:tomorrow}
  ]});
}

test('PowerOn empty paths are unpublished, and only same-operator media may be requested',async()=>{
  for (const id of ['volyn','zakarpattia']) {
    const op=lookup(id);
    assert.ok(!trustedSource(op,op.source+'other'));
    for (const path of ['','https://other.example/a.png','/media/2026/12/../fake.png','//example.com/a.png']) {
      let requests=0;
      const rows=await op.collect({dates,fetcher:()=>{requests++;return index(path)}});
      assert.equal(requests,1);
      assert.equal(rows.length,24);
      assert.ok(rows.every(r=>r.kind==='unknown' && !r.outages));
      assert.equal(rows[0].reason,path?'invalid_data':'not_published');
    }
  }
});

test('image cache is scoped to operator, date and file contents, never to an old URL alone',async()=>{
  const bytes=new Uint8Array([1,2,3]);
  const hash=await sha256(bytes);
  const op=lookup('volyn');
  const grid=Object.fromEntries(op.queues.map(q=>[q,Array(48).fill('on')]));
  grid['1.1'].fill('off',23,25);
  const kv={get:async key=>key==='poweron:v1:volyn:'+dates[0]?{grid,hash}:null};
  const path='/media/2026/12/schedule.png';
  const run=async()=>op.collect({dates,kv,fetcher:async url=>{
    if (url.includes('/api/options?')) return index(path,path);
    assert.equal(url,'https://api-voe-poweron.inneti.net'+path);
    return new Response(bytes);
  }});
  const first=await run();
  assert.deepEqual(first[0].outages,[{start:'11:30',end:'12:30'}]);
  assert.deepEqual(first[1].outages,[]);
  assert.equal(first[12].kind,'unknown');
  bytes[0]++;
  assert.ok((await run()).every(row=>row.kind==='unknown'));
});

function chunk(name,body) {
  const data=Buffer.alloc(12+body.length);
  data.writeUInt32BE(body.length);
  data.write(name,4);
  body.copy(data,8);
  data.writeUInt32BE(crc32(data.subarray(4,-4)),data.length-4);
  return data;
}
test('PNG decoder verifies checksums, bounds and every scanline filter',async()=>{
  const header=Buffer.from('00000002000000050802000000','hex');
  const raw=Buffer.from([0,1,2,3,4,5,6,1,1,2,3,3,3,3,2,0,0,0,0,0,0,
    3,1,1,2,2,2,2,4,0,0,0,0,0,0]);
  const png=Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),chunk('IHDR',header),
    chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
  const image=await decodePng(png,2,5);
  assert.deepEqual([...image.data],Array(5).fill([1,2,3,255,4,5,6,255]).flat());
  await assert.rejects(decodePng(png,2,6));
  await assert.rejects(decodePng(png.subarray(0,-1),2,5));
  png[43]^=1;
  await assert.rejects(decodePng(png,2,5));
  await assert.rejects(volynGrid(image,dates[0]));
});

// Synthetic layout adapted from outage-data-ua/tests/zakarpattia.test.js
// (MIT, Alexander Tartmin, see docs/outage-data-license.txt).
test('Zakarpattia checks its date, colored half-hours, row boundaries and changed labels',async()=>{
  const width=2020,data=new Uint8Array(width*530*4).fill(255),pixels=new DataView(data.buffer);
  const image={width,data,pixels};
  const paint=(x,y,w,h,color=0x000000ff)=>{
    for (let j=y;j<y+h;j++) for(let i=x;i<x+w;i++) pixels.setUint32((j*width+i)*4,color);
  };
  const columns=Array.from({length:25},(_,i)=>202+Math.round(75.25*i));
  for (let i=0;i<10;i++) paint(columns[i]+11+i,92,1,7);
  [1316,1325,1338,1347,1360,1369,1378,1387].forEach((x,i)=>paint(x+1,24+Number('26122026'[i]),7,1));
  for (let i=0;i<12;i++) {
    const group=i>>1,top=127+group*66+(i%2)*30,color=0x10ff00ff+0x18000000*group;
    paint(12,top,183,28,color);
    paint(202,top-2,1808,2);
    paint(202,top+28,1808,2);
    for (const x of columns) paint(x,top,2,28);
    if (i===0) paint(204,top,36,28,color);
    if (i===11) paint(1971,top,37,28,color);
  }
  assert.equal(readDate(image,columns),dates[0]);
  const rows=readRows(image);
  assert.deepEqual(outageIntervals(rows['1.1']),[{start:'00:00',end:'00:30'}]);
  assert.deepEqual(outageIntervals(rows['6.2']),[{start:'23:30',end:'24:00'}]);
  await assert.rejects(zakarpattiaGrid(image,dates[0]),/layout/);
  paint(204,127,1,1);
  assert.throws(()=>readRows(image));
});
