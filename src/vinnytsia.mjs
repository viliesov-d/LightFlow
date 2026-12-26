import { groups } from './kirovohrad.mjs';
import { FRESH_FOR_MS } from './kyiv-clock.mjs';
import { groupDay } from './periods.mjs';
import { bude, gpv, tables } from './schedule-copies.mjs';
import { readText } from './source-text.mjs';

export const vinnytsiaSource='https://disconnection.voe.com.ua/';
export const budeSource='https://budesvitlo.com.ua/grafik/vinnytska';
export const gpvSource='https://gpv-ua.com/vinnytska-oblast';

function check(condition) {
  if (!condition) throw Error('Invalid Vinnytsia schedule');
}

export async function collectVinnytsia({dates,fetcher,at=new Date(),onSources}) {
  const read=async (url,limit)=>readText(await fetcher(url),limit);
  const results=await Promise.allSettled([
    read(budeSource+'/_payload.json',65536).then(body=>bude(body,at,'vinnytska')),
    read(gpvSource,1024*1024).then(html=>gpv(html,at,'vinnytsia','Вінницяобленерго'))
  ]);
  const [a,b]=results.map(r=>r.value);
  const copies=tables(dates,a,b,{bude:budeSource,gpv:gpvSource});
  onSources?.(copies);
  // Preserve the strict response for clients that don't request source choices.
  const failure=results.find(r=>r.status==='rejected');
  if (failure) throw failure.reason;
  check(!b.failed && at-Math.min(a.time,b.time)<FRESH_FOR_MS &&
    dates.every((date,i)=>a.days.has(date) && b.dates[i]===date));
  const checkedAt=new Date(Math.min(a.time,b.time)).toISOString();
  return dates.flatMap((date,i)=>groups.map(queue=>{
    const base={operator:'vinnytsia',date,queue,sourceKind:'vinnytsia_copy',sourceUrl:budeSource,checkedAt};
    const slots=a.days.get(date),day=b.queues.get(queue)?.[i];
    if (!slots && (!day || (day.status==='unknown' && !day.intervals?.length && !day.events?.length)))
      return {...base,kind:'unknown',reason:'not_published'};
    const [one,two]=copies[date].map(copy=>copy.queues[queue]);
    if (one && two && JSON.stringify(groupDay(one))===JSON.stringify(groupDay(two)))
      return {...base,kind:'schedule',outages:two};
    return {...base,kind:'unknown',reason:'invalid_data'};
  }));
}
