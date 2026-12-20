import directory from '../web-data/kirovohrad.json' with {type:'json'};
import { groups,openForm } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

export const addressIndex={
  asOf:directory.asOf,start:directory.start,end:directory.end,remote:true,
  places:Object.fromEntries(Object.keys(directory.cities).map(id=>[id,{hasStreets:true}]))
};

const reply=(body,status=200)=>Response.json(body,{status,headers:{
  'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'
}});
const missing=()=>reply({error:'not_found'},404);
const invalid=()=>reply({error:'invalid_address'},400);
const numeric=value=>typeof value==='string' && /^[1-9]\d{0,9}$/.test(value);
const label=value=>typeof value==='string' && value.trim() && value.length<=160 && !/[<>\x00-\x1f]/u.test(value);

// Never forward free-form user input. Resolve the supplied IDs to a confirmed
// city, street and house before asking the operator for all matching queues.
export async function addressLookup(request,placeId,date,fetcher) {
  const post=request.method==='POST';
  let id=placeId,streetId,houseId;
  if (post) {
    const origin=request.headers.get('origin');
    if (origin && origin!==new URL(request.url).origin) return invalid();
    if (request.headers.get('content-type')?.split(';')[0]!=='application/json') return invalid();
    try {
      const input=JSON.parse(await readText(new Response(request.body),512));
      if (Object.keys(input).some(k=>!['id','streetId','houseId'].includes(k))) return invalid();
      ({id,streetId,houseId}=input);
      if (!numeric(streetId) || (houseId!==undefined && !numeric(houseId))) return invalid();
    } catch { return invalid(); }
  }
  if (typeof id!=='string' || !Object.hasOwn(directory.cities,id) ||
      date<directory.start || date>=directory.end) return missing();
  const cityId=directory.cities[id];
  try {
    const {read}=await openForm(fetcher);
    if (!post) {
      const {data}=await read('street/'+cityId);
      const streets=new Map();
      for (const item of data) {
        if (item.CityId!==cityId || !numeric(item.StreetId) || !label(item.StreetName)) continue;
        const name=[item.StreetType,item.StreetName].filter(Boolean).join(' ').trim();
        if (!label(name)) continue;
        const previous=streets.get(name);
        streets.set(name,previous!==undefined && previous!==item.StreetId ? null : item.StreetId);
      }
      const entries=[...streets].filter(([,value])=>value);
      return entries.length ? reply({id,operator:'kirovohrad',asOf:directory.asOf,streets:Object.fromEntries(entries)}) : missing();
    }
    const {data}=await read('house/'+streetId);
    const houses=data.filter(h=>h.CityId===cityId && h.StreetId===streetId && numeric(h.id) && label(h.HouseName));
    if (!houses.length) return missing();
    if (!houseId) return reply({houses:houses.map(h=>[h.id,h.HouseName.trim()])});
    const house=houses.find(h=>h.id===houseId);
    if (!house) return missing();
    const result=await read('get-house-queues',{cityId,streetId,houseName:house.HouseName});
    const candidates=result.data.queues;
    if (!Array.isArray(candidates) || candidates.some(q=>!groups.includes(q.chergGpv))) return missing();
    const queues=groups.filter(q=>candidates.some(c=>c.chergGpv===q));
    return queues.length ? reply({queues}) : missing();
  } catch {
    return reply({error:'address_source_unavailable'},503);
  }
}
