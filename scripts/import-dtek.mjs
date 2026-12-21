// node scripts/import-dtek.mjs [kyiv.html kyiv-region.html odesa.html]
import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { catalog } from '../web-data/ukraine.mjs';
import { dtekMenu, dtekNetworks } from '../src/dtek.mjs';
import { kyivClock } from '../src/kyiv-clock.mjs';
import { readText } from '../src/source-text.mjs';

const types={M:'м.',K:'м.',C:'с.',X:'с-ще'};
const places=JSON.parse(catalog).places;
const key=name=>name.normalize('NFC').replace(/['’ʼ]/g,"'").replace(/\s+/g,' ').trim();

export function matchCities(source,region) {
  const labels=new Map();
  for (const label of Object.keys(source)) {
    const name=key(label);
    labels.set(name,labels.has(name)?null:label);
  }
  const ids=new Map();
  for (const [id,type,name] of places) {
    if (!id.startsWith(region)) continue;
    const current=key(types[type]+' '+name);
    let label=labels.get(current);
    if (type==='X' && ['UA32','UA51'].includes(region) && !labels.has(current)) {
      const legacy=['смт ','смт. ','сел '].map(prefix=>key(prefix+name)).filter(k=>labels.has(k));
      if (legacy.length===1) label=labels.get(legacy[0]);
    }
    if (label) ids.set(label,ids.has(label)?null:id);
  }
  return Object.fromEntries([...ids].filter(([,id])=>id).map(([label,id])=>[id,label]));
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const result={asOf:kyivClock().date};
  const networks=dtekNetworks.filter(n=>n.id!=='dtek-dnipro');
  for (const [i,network] of networks.entries()) {
    const file=process.argv[2+i];
    const html=file ? await readFile(file,'utf8') : await readText(await fetch(network.source,{redirect:'error'}));
    const menu=dtekMenu(html,network);
    const cities=matchCities(menu,network.region);
    if (!Object.values(cities).includes(network.center) || !menu[network.center]?.length)
      throw Error('Missing network in the official address directory: '+network.id);
    result[network.id]=cities;
    console.log(network.id,Object.keys(cities).length);
  }
  await writeFile(new URL('../web-data/dtek.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
}
