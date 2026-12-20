// node scripts/import-dnipro.mjs [saved-dtek-page saved-cek-page]
import { readFile, writeFile } from 'node:fs/promises';
import { dtekMenu, dtekNetworks } from '../src/dtek.mjs';
import { matchCities } from './import-dtek.mjs';
import { cekAddresses } from '../src/dnipro.mjs';
import { readText } from '../src/source-text.mjs';

const read=(path,url)=>path ? readFile(path,'utf8') : fetch(url,{redirect:'error'}).then(r=>readText(r));
const network=dtekNetworks.find(n=>n.id==='dtek-dnipro');
const dtek=await read(process.argv[2],network.source);
const cek=await read(process.argv[3],cekAddresses);
const names=dtekMenu(dtek,network);
const lists=JSON.parse(cek.match(/\bconst locations\s*=\s*(\{[^\r\n<]+\})/)[1]);
// Exclude local exceptions and temporary reassignments until these can
// be resolved by building. A town name alone is not proof of an address.
const confirmed=['м. Дніпро','м. Кривий Ріг'];
const cities=matchCities(names,'UA12');
const cekCities=Object.fromEntries(Object.entries(matchCities(lists,'UA12')).filter(([,label])=>confirmed.includes(label)));
if (!Object.values(cities).includes('м. Дніпро') || Object.keys(cekCities).length!==confirmed.length)
  throw Error('Missing network in the official address directory');
const result={asOf:new Date().toISOString().slice(0,10),dtek:cities,cek:cekCities};
await writeFile(new URL('../web-data/dnipro.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log('DTEK',Object.keys(cities).length,'CEK',Object.keys(cekCities).length);
