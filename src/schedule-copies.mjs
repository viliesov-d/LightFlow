import { groups } from './kirovohrad.mjs';
import { kyivClock, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { readText } from './source-text.mjs';
import { clockOf, groupDay } from './periods.mjs';

function check(condition) {
  if (!condition) throw Error('Invalid schedule copy');
}

function timestamp(stamp,at) {
  const ms=Date.parse(stamp);
  check(typeof stamp==='string' && /(?:Z|\+00:00)$/.test(stamp) && ms<=at);
  return ms;
}

// The public page payload uses indices into a flat Nuxt array. Read only
// the known schedule fields, without evaluating scripts or expanding objects.
export function bude(body,at,slug) {
  const values=JSON.parse(body);
  check(Array.isArray(values));
  const ref=i=>{
    check(Number.isSafeInteger(i) && i>=0 && i<values.length);
    return values[i];
  };
  const wrapper=ref(values[0].data);
  check(wrapper[0]==='ShallowReactive');
  const data=ref(ref(wrapper[1])['out-'+slug]);
  check(ref(data.slug)===slug && ref(data.ok)===true);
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
  return {time:timestamp(ref(data.fetchedAt),at),days};
}

export function gpv(html,at,id,name,allowedGroups=groups) {
  const matches=[...html.matchAll(/<script data-page="app" type="application\/json">([\s\S]*?)<\/script>/g)];
  check(matches.length===1);
  const {component,props}=JSON.parse(matches[0][1]);
  const {region,groups:rows,dates}=props;
  const health=region.health;
  check(component==='Region' && region.slug===id && region.operator===name &&
    region.covered===true && !region.notice && Array.isArray(dates) && new Set(dates).size===dates.length &&
    Array.isArray(rows) && rows.length>0);
  const failed=health.status!=='ok' || health.stale!==false || health.succeededAt!==health.attemptedAt;
  check(!failed || (health.status==='error' && health.reason==='blocked' &&
    Date.parse(health.attemptedAt)>=Date.parse(health.succeededAt)));
  const queues=new Map();
  for (const {group,days} of rows) {
    check(allowedGroups.includes(group) && !queues.has(group) && Array.isArray(days) &&
      days.length===dates.length && days.every((d,i)=>d.date===dates[i]));
    queues.set(group,days);
  }
  return {time:timestamp(health.succeededAt,at),dates,queues,failed,id};
}

export function parseIntervals(day,emptyAllowed,maybeState) {
  check(!maybeState || maybeState==='switching' || maybeState==='possible');
  check(day?.status==='scheduled' && day.length===1440 && Number.isSafeInteger(day.start) &&
    Number.isSafeInteger(day.end) && day.end-day.start===86400000 &&
    day.start%60000===0 && kyivClock(new Date(day.start)).date===day.date &&
    kyivClock(new Date(day.start)).minutes===0 && Array.isArray(day.intervals) &&
    (day.intervals.length>0 || emptyAllowed) && Array.isArray(day.events) && day.events.length===day.intervals.length);
  let minutes=0;
  const outages=[],uncertain=[];
  day.intervals.forEach((range,i)=>{
    const [start,end,state]=range;
    check(Array.isArray(range) && range.length===3 && (state==='off' || maybeState && state==='maybe') &&
      Number.isInteger(start) && Number.isInteger(end) && start>=0 && start<end &&
      end<=1440 && start%30===0 && end%30===0);
    const event=day.events[i];
    check(Array.isArray(event) && event.length===3 && event[0]===day.start+start*60000 &&
      event[1]===day.start+end*60000 && event[2]===state);
    minutes+=end-start;
    (state==='off'?outages:uncertain).push({start:clockOf(start),end:clockOf(end)});
  });
  const result={outages,...(maybeState?{[maybeState]:uncertain}:{})};
  groupDay(outages,result.switching,result.possible);
  check(day.minutesOff===minutes);
  return result;
}

// Each source has its own clock. A missing or failed feed cannot refresh its peer.
export function tables(dates,a,b,{bude:budeSource,gpv:gpvSource}) {
  const result={};
  for (const date of dates) {
    const copies=result[date]=[];
    if (a?.days.has(date)) {
      const queues={};
      for (const [queue,slots] of a.days.get(date)??[]) {
        if (typeof slots!=='string' || !/^[01]{48}$/.test(slots)) continue;
        queues[queue]=Array.from(slots.matchAll(/0+/g),m=>({
          start:clockOf(m.index*30),end:clockOf((m.index+m[0].length)*30)
        }));
      }
      copies.push({sourceKind:'bude',sourceUrl:budeSource,checkedAt:new Date(a.time).toISOString(),
        unpublished:a.days.get(date)===null,queues});
    }
    if (b?.dates.includes(date)) {
      const queues={};
      // Sumy publishes a row for every queue, including empty ones. Other
      // regions can omit queues entirely. Missing is never an all-clear.
      const complete=b.id==='sumy' && b.queues.size===groups.length &&
        [...b.queues.values()].every(days=>days.some(d=>d.date===date && d.status==='scheduled' &&
          Date.parse(d.publishedAt)<=b.time && Date.parse(d.changedAt)<=b.time));
      for (const [queue,days] of b.queues) {
        const day=days.find(d=>d.date===date);
        if (day?.status!=='scheduled') continue;
        try { queues[queue]=parseIntervals(day,complete).outages; }
        catch { /* A malformed interval invalidates only this queue. */ }
      }
      copies.push({sourceKind:'gpv',sourceUrl:gpvSource,checkedAt:new Date(b.time).toISOString(),stale:b.failed,
        unpublished:[...b.queues.values()].every(days=>days.some(d=>d.date===date && d.status==='unknown' &&
          !d.intervals?.length && !d.events?.length)),queues});
    }
  }
  return result;
}

export async function compareCopies({dates,fetcher,at=new Date(),now=()=>at,onSources},
  {operator,sourceKind,slug,id,name,budeSource,gpvSource}) {
  const read=async (url,limit)=>readText(await fetcher(url),limit);
  const results=await Promise.allSettled([
    read(budeSource+'/_payload.json',65536).then(body=>bude(body,now(),slug)),
    read(gpvSource,1024*1024).then(html=>gpv(html,now(),id,name))
  ]);
  const [a,b]=results.map(r=>r.value);
  const copies=tables(dates,a,b,{bude:budeSource,gpv:gpvSource});
  onSources?.(copies);
  // Preserve the strict response for clients that don't request source choices.
  const failure=results.find(r=>r.status==='rejected');
  if (failure) throw failure.reason;
  check(!b.failed && now()-Math.min(a.time,b.time)<FRESH_FOR_MS &&
    dates.every((date,i)=>a.days.has(date) && b.dates[i]===date));
  const checkedAt=new Date(Math.min(a.time,b.time)).toISOString();
  return dates.flatMap((date,i)=>groups.map(queue=>{
    const base={operator,date,queue,sourceKind,sourceUrl:budeSource,checkedAt};
    const slots=a.days.get(date),day=b.queues.get(queue)?.[i];
    if (!slots && (!day || (day.status==='unknown' && !day.intervals?.length && !day.events?.length)))
      return {...base,kind:'unknown',reason:'not_published'};
    const [one,two]=copies[date].map(copy=>copy.queues[queue]);
    if (one && two && JSON.stringify(groupDay(one))===JSON.stringify(groupDay(two)))
      return {...base,kind:'schedule',outages:two};
    return {...base,kind:'unknown',reason:'invalid_data'};
  }));
}
