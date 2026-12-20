// node scripts/import-dnipro.mjs [saved-dtek-page saved-cek-page]
import { readFile, writeFile } from 'node:fs/promises';
import { catalog } from '../web-data/ukraine.mjs';
import { dtekSource, cekAddresses } from '../src/dnipro.mjs';
import { readText } from '../src/source-text.mjs';

const read=(path,url)=>path ? readFile(path,'utf8') : fetch(url,{redirect:'error'}).then(r=>readText(r));
const dtek=await read(process.argv[2],dtekSource);
const cek=await read(process.argv[3],cekAddresses);
const names=JSON.parse(dtek.match(/\bDisconSchedule\.streets\s*=\s*(\{[^\r\n<]+\})/)[1]);
const lists=JSON.parse(cek.match(/\bconst locations\s*=\s*(\{[^\r\n<]+\})/)[1]);
const types={M:'м.',C:'с.',X:'с-ще'};
const places=JSON.parse(catalog).places.filter(([id])=>id.startsWith('UA12'));
const key=name=>name.normalize('NFC').replace(/['’ʼ]/g,"'").replace(/\s+/g,' ').trim();

function match(source) {
  const labels=new Map();
  for (const label of Object.keys(source)) {
    const name=key(label);
    labels.set(name,labels.has(name)?null:label);
  }
  const ids=new Map();
  for (const [id,type,name] of places) {
    const label=labels.get(key(types[type]+' '+name));
    if (label) ids.set(label,ids.has(label)?null:id);
  }
  return Object.fromEntries([...ids].filter(([,id])=>id).map(([label,id])=>[id,label]));
}

// Exclude local exceptions and temporary reassignments until these can
// be resolved by building. A town name alone is not proof of an address.
const confirmed=['м. Дніпро','м. Кривий Ріг'];
const cities=match(names);
const cekCities=Object.fromEntries(Object.entries(match(lists)).filter(([,label])=>confirmed.includes(label)));
if (!Object.values(cities).includes('м. Дніпро') || Object.keys(cekCities).length!==confirmed.length)
  throw Error('Missing network in the official address directory');
const result={asOf:new Date().toISOString().slice(0,10),dtek:cities,cek:cekCities};
await writeFile(new URL('../web-data/dnipro.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log('DTEK',Object.keys(cities).length,'CEK',Object.keys(cekCities).length);
