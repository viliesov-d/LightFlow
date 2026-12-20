import index from '../web-data/dnipro.json' with {type:'json'};
import { cekAddresses } from './dnipro.mjs';
import { readText } from './source-text.mjs';

import { reply, missing, unavailable, label, options } from './address-response.mjs';

export const cekDirectory={
  asOf:index.asOf, localOnly:true,
  places:Object.fromEntries(Object.keys(index.cek).map(id=>[id,{hasStreets:true}]))
};

// The public CEK form embeds its current address table. Keep only exact
// subqueues. Some rows refer to a different supplier or an entire queue.
export function cekStreets(html,city) {
  const data=JSON.parse(html.match(/\bconst locations\s*=\s*(\{[^\r\n<]+\})/)[1]);
  const streets=new Map();
  for (const [name,houses] of Object.entries(data[city]??{})) {
    if (!label(name)) continue;
    const entries={};
    for (const [house,value] of Object.entries(houses)) {
      if (!/^\d{1,5}(?:[-/]?[а-яіїєґa-z]|\u002f\d{1,4}[а-яіїєґa-z]?)?$/iu.test(house)) continue;
      const match=/^Черга ([1-6]\.[12](?: та [1-6]\.[12])*)$/.exec(value);
      if (!match) continue;
      for (const q of match[1].split(' та ')) (entries[q]??=[]).push(house.toUpperCase().replace(/-(?=[А-ЯІЇЄҐ])/u,''));
    }
    if (Object.keys(entries).length)
      streets.set(name,Object.fromEntries(Object.entries(entries).map(([q,list])=>[q,list.join(',')])));
  }
  return Object.fromEntries(streets);
}

export async function lookupCek(request,id,date,fetcher) {
  if (request.method!=='GET' || !Object.hasOwn(index.cek,id)) return missing();
  try {
    const streets=cekStreets(await readText(await fetcher(cekAddresses,options())),index.cek[id]);
    return Object.keys(streets).length ? reply({id,operator:'cek',asOf:index.asOf,streets}) : missing();
  } catch { return unavailable(); }
}
