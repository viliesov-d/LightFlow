import { writeFile } from 'node:fs/promises';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { catalog } from '../web-data/ukraine.mjs';
import { openForm } from '../src/kirovohrad.mjs';
import { kyivClock } from '../src/kyiv-clock.mjs';

const key=value=>value.toLowerCase().replace(/[^а-яіїґє]/gu,'');
export function matchCities(external) {
  const {places,areas}=JSON.parse(catalog);
  const matches=[];
  for (const [code,,...names] of places) {
    if (!code.startsWith('UA35')) continue;
    const community=key(areas[code.slice(0,9)][0]);
    const aliases=names.map(key);
    const candidates=external.filter(p=>key(p.area)===community && aliases.includes(key(p.name)));
    if (candidates.length===1) matches.push([code,candidates[0].id]);
  }
  const used=new Map();
  for (const [,id] of matches) used.set(id,(used.get(id)??0)+1);
  return Object.fromEntries(matches.filter(([,id])=>used.get(id)===1));
}

export async function saveCities(external) {
  const cities=matchCities(external);
  if (Object.keys(cities).length<939) throw Error('Review incomplete directory before updating');
  const result={asOf:kyivClock().date,start:'2026-10-01',end:'2027-04-01',cities};
  await writeFile(new URL('../web-data/kirovohrad.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  let form=await openForm();
  const select=form.html.match(/<select id="fn_office"[^>]*>([\s\S]*?)<\/select>/)?.[1];
  const entries=select.matchAll(/<option value="(\d+)">([^<]+)/g);
  const external=[];
  for (const [,id,name] of entries) {
    await pause(850);
    let {data}=await form.read('city/'+id);
    if (!data.length) {
      form=await openForm();
      data=(await form.read('city/'+id)).data;
    }
    if (!data.length) throw Error('No cities for '+name);
    for (const c of data) {
      if (c.OfficeId!==id || !/^\d+$/.test(c.CityId)) throw Error('Invalid place');
      if(c.visible==='1') external.push({area:name.replaceAll('&#039;',"'"),id:c.CityId,name:c.CityName});
    }
  }
  await saveCities(external);
}
