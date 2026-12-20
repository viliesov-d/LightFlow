// node scripts/import-zhytomyr.mjs [folder-with-saved-public-pages]
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { zhytomyrSource, publicForm, menu, householdRows, readPage } from '../src/zhytomyr.mjs';
import { matchPlaces } from './match-places.mjs';

async function load(name,request) {
  if (process.argv[2]) return readPage(new Response(await readFile(join(process.argv[2],name))));
  await pause(500);
  return request();
}
const page=url=>fetch(url,{redirect:'error'}).then(readPage);
const main=await load('main',()=>page(zhytomyrSource));
const districts=menu(main,'rem_id');
const areas=Object.fromEntries(districts.map(({id,name})=>[id,name]));
const rows=[];
for (const area of districts) {
  const html=await load('rem'+area.id,()=>publicForm(fetch,area.id));
  if (!menu(html,'rem_id').some(d=>d.id===area.id && d.selected && d.name===area.name))
    throw Error('Unexpected district '+area.id);
  for (const {id,name} of menu(html,'naspunkt_id')) rows.push([name,area.id,id]);
}

const groups=new Map();
for (const [,id,queue] of main.matchAll(/pidcherga_id=(\d+)"[^>]*><b[^>]*>([1-6]\.[12])<\/b>/g))
  groups.set(id,queue);
if (groups.size!==12 || new Set(groups.values()).size!==12) throw Error('Incomplete group directory');
const membership=new Map();
for (const [id,expected] of groups) {
  const html=await load('group'+id,()=>page(zhytomyrSource+'?pidcherga_id='+id));
  let size=0;
  for (const {area,place,queue} of householdRows(html)) {
    if (queue!==expected) throw Error('Unexpected queue in '+id);
    const key=area+'|'+place;
    if (!membership.has(key)) membership.set(key,new Set());
    membership.get(key).add(queue);
    size++;
  }
  if (!size) throw Error('Missing household data for '+expected);
}

const cities={};
for (const [code,[name,area,id]] of matchPlaces('UA18',rows)) {
  const queues=[...(membership.get(areas[area]+'|'+name)??[])].sort();
  cities[code]=[area,id,name,queues];
}
if (!Object.values(cities).some(([,id,name])=>id && name==='місто Житомир')) throw Error('Missing Zhytomyr');
const result={asOf:new Date().toISOString().slice(0,10),areas,cities};
const compact=JSON.stringify(result,null,2).replace(
  /("UA18\d{15}": )(\[[\s\S]*?\]\s*\])/g,(_,prefix,row)=>prefix+JSON.stringify(JSON.parse(row)));
await writeFile(new URL('../web-data/zhytomyr.json',import.meta.url),compact+'\n');
console.log('Zhytomyr',Object.keys(cities).length,'Places with household subqueues',Object.values(cities).filter(row=>row[3].length).length);
