import { groups } from './kirovohrad.mjs';
import { kyivClock, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { clockOf, groupDay } from './periods.mjs';
import { readText } from './source-text.mjs';

export const vinnytsiaSource='https://disconnection.voe.com.ua/';
export const budeSource='https://budesvitlo.com.ua/grafik/vinnytska';
export const gpvSource='https://gpv-ua.com/vinnytska-oblast';

function check(condition) {
  if (!condition) throw Error('Invalid Vinnytsia schedule');
}

function fresh(stamp,at) {
  const ms=Date.parse(stamp);
  check(typeof stamp==='string' && /(?:Z|\+00:00)$/.test(stamp) && ms<=at && at-ms<FRESH_FOR_MS);
  return ms;
}

// The public page payload uses indices into a flat Nuxt array. Read only
// the known schedule fields, without evaluating scripts or expanding objects.
function bude(body,at) {
  const values=JSON.parse(body);
  check(Array.isArray(values));
  const ref=i=>{
    check(Number.isSafeInteger(i) && i>=0 && i<values.length);
    return values[i];
  };
  const wrapper=ref(values[0].data);
  check(wrapper[0]==='ShallowReactive');
  const data=ref(ref(wrapper[1])['out-vinnytska']);
  check(ref(data.slug)==='vinnytska' && ref(data.ok)===true);
  const labels=ref(data.queues).map(ref);
  check(labels.length===12 && groups.every(q=>labels.includes(q)));
  const days=new Map();
  for (const day of ref(data.days).map(ref)) {
    const date=ref(day.date),status=ref(day.status),q=ref(day.q);
    check(!days.has(date) && q && typeof q==='object' && !Array.isArray(q));
    if (status==='not_published' && !Object.keys(q).length) days.set(date,null);
    else {
      check(status==='schedule' && Object.keys(q).length===12);
      days.set(date,new Map(groups.map(queue=>[queue,ref(q[queue])])));
    }
  }
  return {time:fresh(ref(data.fetchedAt),at),days};
}

function gpv(html,at) {
  const matches=[...html.matchAll(/<script data-page="app" type="application\/json">([\s\S]*?)<\/script>/g)];
  check(matches.length===1);
  const {component,props}=JSON.parse(matches[0][1]);
  const {region,groups:rows,dates}=props;
  const health=region.health;
  check(component==='Region' && region.slug==='vinnytsia' && region.operator==='Вінницяобленерго' &&
    region.covered===true && !region.notice && health.status==='ok' && health.stale===false &&
    health.succeededAt===health.attemptedAt && Array.isArray(dates) && Array.isArray(rows) && rows.length>0);
  const queues=new Map();
  for (const {group,days} of rows) {
    check(groups.includes(group) && !queues.has(group) && Array.isArray(days) &&
      days.length===dates.length && days.every((d,i)=>d.date===dates[i]));
    queues.set(group,days);
  }
  return {time:fresh(health.succeededAt,at),dates,queues};
}

function compare(day,slots) {
  check(day?.status==='scheduled' && day.length===1440 && Number.isSafeInteger(day.start) &&
    Number.isSafeInteger(day.end) && day.end-day.start===86400000 &&
    day.start%60000===0 && kyivClock(new Date(day.start)).date===day.date &&
    kyivClock(new Date(day.start)).minutes===0 && Array.isArray(day.intervals) &&
    day.intervals.length>0 && Array.isArray(day.events) && day.events.length===day.intervals.length);
  const bits=Array(48).fill('1');
  let minutes=0;
  const outages=day.intervals.map((range,i)=>{
    const [start,end,state]=range;
    check(Array.isArray(range) && range.length===3 && state==='off' &&
      Number.isInteger(start) && Number.isInteger(end) && start>=0 && start<end &&
      end<=1440 && start%30===0 && end%30===0);
    const event=day.events[i];
    check(Array.isArray(event) && event.length===3 && event[0]===day.start+start*60000 &&
      event[1]===day.start+end*60000 && event[2]==='off');
    bits.fill('0',start/30,end/30);
    minutes+=end-start;
    return {start:clockOf(start),end:clockOf(end)};
  });
  groupDay(outages);
  check(day.minutesOff===minutes && bits.join('')===slots);
  return outages;
}

export async function collectVinnytsia({dates,fetcher,at=new Date()}) {
  const read=async (url,limit)=>readText(await fetcher(url),limit);
  const [payload,html]=await Promise.all([
    read(budeSource+'/_payload.json',65536),
    read(gpvSource,1024*1024)
  ]);
  const a=bude(payload,at),b=gpv(html,at);
  check(dates.every((date,i)=>a.days.has(date) && b.dates[i]===date));
  const checkedAt=new Date(Math.min(a.time,b.time)).toISOString();
  return dates.flatMap((date,i)=>groups.map(queue=>{
    const base={operator:'vinnytsia',date,queue,sourceKind:'vinnytsia_copy',sourceUrl:budeSource,checkedAt};
    const slots=a.days.get(date),day=b.queues.get(queue)?.[i];
    if (!slots && (!day || (day.status==='unknown' && !day.intervals?.length && !day.events?.length)))
      return {...base,kind:'unknown',reason:'not_published'};
    // GPV-UA can omit queues. Absence is never confirmation of all-day supply.
    try { return {...base,kind:'schedule',outages:compare(day,slots?.get(queue))}; }
    catch { return {...base,kind:'unknown',reason:'invalid_data'}; }
  }));
}
