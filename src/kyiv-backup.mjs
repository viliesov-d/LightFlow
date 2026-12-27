import { reply, missing, unavailable, invalid, options } from './address-response.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { readText } from './source-text.mjs';

// YASNO identifies Kyiv city as region 25, DTEK Kyiv Electric Networks as
// DSO 902. The surrounding Kyiv region has a different DSO.
export const yasnoSource='https://static.yasno.ua/kyiv/outages/';
const url='https://app.yasno.ua/api/blackout-service/public/shutdowns/regions/25/dsos/902/planned-outages';
const time=m=>String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');

function decode(day) {
  if (day.status!=='ScheduleApplies' || !Array.isArray(day.slots)) return null;
  let cursor=0;
  const outages=[];
  for (const slot of day.slots) {
    if (!slot || slot.start!==cursor || !Number.isInteger(slot.end) || slot.end<=cursor ||
        slot.end>1440 || !['Definite','NotPlanned'].includes(slot.type)) return null;
    if (slot.type==='Definite') {
      const start=time(slot.start),end=time(slot.end);
      if (outages.at(-1)?.end===start) outages.at(-1).end=end;
      else outages.push({start,end});
    }
    cursor=slot.end;
  }
  return cursor===1440 ? outages : null;
}

export async function kyivBackup({fetcher,dates},queues) {
  const data=JSON.parse(await readText(await fetcher(url),512*1024));
  const rows=new Map();
  for (const queue of queues) {
    for (const key of ['today','tomorrow']) {
      const day=data?.[queue]?.[key];
      if (!/^\d{4}-\d\d-\d\dT00:00:00[+]0[23]:00$/.test(day?.date)) continue;
      const instant=new Date(day.date);
      if (!Number.isFinite(instant.getTime())) continue;
      const {date,minutes}=kyivClock(instant);
      if (date!==day.date.slice(0,10)) continue;
      if (minutes!==0 || !dates.includes(date)) continue;
      const suspended=day.status==='EmergencyShutdowns' && Array.isArray(day.slots) && !day.slots.length;
      const outages=decode(day);
      const id=date+':'+queue;
      if (suspended || outages) rows.set(id,rows.has(id) ? null : {operator:'dtek-kyiv',date,queue,
        ...(suspended?{kind:'suspended'}:{kind:'schedule',outages}),
        sourceKind:'yasno',sourceUrl:yasnoSource});
    }
  }
  return [...rows.values()].filter(Boolean);
}

// Use the public Kyiv address form only on an explicit submission. The
// provider can return partial search matches, so require one exact match.
const key=s=>s.normalize('NFC').trim().toLowerCase().replace(/[’ʼ]/g,"'")
  .replace(/^вулиця /,'вул. ').replace(/^провулок /,'пров. ').replace(/^проспект /,'просп. ')
  .replace(/\./g,'').replace(/\s+/g,' ');
const bare=s=>s.replace(/^(вул|просп|бул|пров|пл|шосе|набережна|майдан|узвіз) /,'');
const building=s=>s.trim().toUpperCase().replace(/\s+/g,'').replace(/-(?=[А-ЯІЇЄҐ]$)/u,'');

function singleId(list,match) {
  if (!Array.isArray(list)) return null;
  const found=list.filter(item=>Number.isSafeInteger(item?.id) && item.id>0 && typeof item.value==='string' && match(item.value));
  return found.length===1 ? found[0].id : null;
}

export async function lookupKyiv(request,fetcher,queues) {
  const origin=request.headers.get('origin');
  if (request.method!=='POST' || (origin && origin!==new URL(request.url).origin) ||
      request.headers.get('content-type')?.split(';')[0]!=='application/json') return invalid();
  let street,number;
  try {
    const data=JSON.parse(await readText(new Response(request.body),512));
    if (data?.id!=='UA80000000000093317' || Object.keys(data).some(k=>!['id','street','number'].includes(k))) return invalid();
    street=key(data.street);
    number=building(data.number);
    if (!/^[а-яіїєґ0-9 '-]{2,100}$/u.test(street) || bare(street).length<2 ||
        !/^[1-9]\d{0,4}[А-ЯІЇЄҐ]?(?:[/-]\d{1,4}[А-ЯІЇЄҐ]?)?$/u.test(number)) return invalid();
  } catch { return invalid(); }
  async function read(action,params) {
    const query=new URLSearchParams({regionId:'25',...params,dsoId:'902'});
    const path='https://app.yasno.ua/api/blackout-service/public/shutdowns/addresses/v2/'+action+'?'+query;
    return JSON.parse(await readText(await fetcher(path,{...options(),cache:'no-store'}),65536));
  }
  try {
    const streets=await read('streets',{query:bare(street)});
    const streetId=singleId(streets,v=>key(v)===street || bare(key(v))===street);
    if (!streetId) return missing();
    const houses=await read('houses',{streetId,query:number});
    const houseId=singleId(houses,v=>building(v)===number);
    if (!houseId) return missing();
    const result=await read('group',{streetId,houseId});
    const queue=result?.group+'.'+result?.subgroup;
    return queues.includes(queue) ? reply({queue}) : missing();
  } catch { return unavailable(); }
}
