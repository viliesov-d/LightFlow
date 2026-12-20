import index from '../web-data/zhytomyr.json' with {type:'json'};
import { publicForm, menu, householdRows } from './zhytomyr.mjs';
import { readText } from './source-text.mjs';
import { reply, missing, unavailable, invalid, label } from './address-response.mjs';

export const zhytomyrDirectory={
  asOf:index.asOf,remote:true,
  places:Object.fromEntries(Object.entries(index.cities).map(([code,[,,,queues]])=>
    [code,queues.length ? {hasStreets:true,queues} : {hasStreets:true}]))
};

function selected(html,field,id,name) {
  const entries=menu(html,field).filter(item=>item.selected);
  return entries.length===1 && entries[0].id===id && (!name || entries[0].name===name) ? entries[0] : null;
}

function building(value) {
  const number=value.trim().toUpperCase().replace(/^№\s*/,'').replace(/\s+/g,'').replace(/-(?=[А-ЯІЇЄҐ]$)/u,'');
  return /^[1-9]\d{0,4}[А-ЯІЇЄҐ]?(?:\/\d{1,4}[А-ЯІЇЄҐ]?)?$/u.test(number) ? number : null;
}

export function housesFor(html,area,place,street) {
  const groups=new Map();
  for (const row of householdRows(html)) {
    if (row.area!==area || row.place!==place || row.street!==street) continue;
    for (const token of row.numbers.split(/[,;]/)) {
      const name=building(token);
      if (!name) continue;
      if (!groups.has(name)) groups.set(name,new Set());
      groups.get(name).add(row.queue);
    }
  }
  return Array.from(groups,([name,queues])=>[name,name,[...queues].sort()]);
}

// Public menus use operator IDs. The typed house number stays in the browser.
export async function lookupZhytomyr(request,id,date,fetcher) {
  const post=request.method==='POST';
  let streetId;
  if (post) {
    const origin=request.headers.get('origin');
    if ((origin && origin!==new URL(request.url).origin) ||
        request.headers.get('content-type')?.split(';')[0]!=='application/json') return invalid();
    try {
      const body=JSON.parse(await readText(new Response(request.body),512));
      if (Object.keys(body).some(k=>!['id','streetId'].includes(k))) return invalid();
      ({id,streetId}=body);
      if (typeof streetId!=='string' || !/^[1-9]\d{0,9}$/.test(streetId)) return invalid();
    } catch { return invalid(); }
  }
  if (typeof id!=='string' || !Object.hasOwn(index.cities,id)) return missing();
  const [district,city,place]=index.cities[id],area=index.areas[district];
  try {
    const html=await publicForm(fetcher,district,city,streetId);
    if (!selected(html,'rem_id',district,area) || !selected(html,'naspunkt_id',city,place)) return missing();
    if (!post) {
      const names=new Map();
      for (const item of menu(html,'vulica_id')) {
        if (!label(item.name)) continue;
        names.set(item.name,names.has(item.name)?null:item.id);
      }
      const entries=[...names].filter(([,value])=>value);
      return entries.length ? reply({id,operator:'zhytomyr',asOf:index.asOf,streets:Object.fromEntries(entries)}) : missing();
    }
    const street=selected(html,'vulica_id',streetId);
    if (!street) return missing();
    const houses=housesFor(html,area,place,street.name);
    return houses.length ? reply({houses}) : missing();
  } catch { return unavailable(); }
}
