import { htmlToText, parseQueueIntervals, targetDateFromTitle } from './cherkasy.mjs';
import { classifySyncError, readText } from './source-text.mjs';
import { bude, tables } from './schedule-copies.mjs';
import { FRESH_FOR_MS } from './kyiv-clock.mjs';

export const zaporizhzhiaSource='https://www.zoe.com.ua/outage/';
export const zaporizhzhiaBackup='https://budesvitlo.com.ua/grafik/zaporizka';

export async function collectWithBackup(options) {
  try { return await collectZaporizhzhia(options); }
  catch (primaryError) {
    const {fetcher,dates,queues,at=new Date(),now=()=>at}=options;
    try {
      const body=await readText(await fetcher(zaporizhzhiaBackup+'/_payload.json'),65536);
      const checked=now();
      const copy=bude(body,checked,'zaporizka');
      if (checked-copy.time>=FRESH_FOR_MS) throw primaryError;
      const days=tables(dates,copy,null,{bude:zaporizhzhiaBackup});
      return dates.flatMap(date=>{
        const [table]=days[date];
        if (!table || (!table.unpublished && !Object.values(table.queues).some(row=>row.length)))
          return queues.map(queue=>({date,queue,kind:'unknown',reason:'source_unavailable',error:primaryError}));
        // The article lists affected queues only. An empty mirror row proves nothing.
        return queues.map(queue=>({
          operator:'zaporizhzhia',date,queue,sourceKind:'bude',sourceUrl:zaporizhzhiaBackup,checkedAt:table.checkedAt,
          ...(table.queues[queue]?.length ? {kind:'schedule',outages:table.queues[queue]}
            : {kind:'unknown',reason:table.unpublished?'not_published':'invalid_data'})
        }));
      });
    } catch { throw primaryError; }
  }
}

async function downloadPage(fetcher) {
  for (let attempt=1;;attempt++) {
    const signal=AbortSignal.timeout(30_000);
    let response;
    try {
      response=await fetcher(zaporizhzhiaSource,{signal});
      const html=await readText(response);
      return {html,served:Date.parse(response.headers.get('date'))};
    } catch (cause) {
      // A timed-out stream can reject with AbortError instead of TimeoutError.
      const error=signal.aborted ? new DOMException('Source timed out','TimeoutError') : cause;
      const reason=classifySyncError(error);
      const transient=!response || response.status===408 || response.status>=500 ||
        reason==='source_timeout' || reason==='source_network_error';
      if (attempt===2 || !transient || response?.headers.has('retry-after')) throw error;
      if (response?.body && !response.body.locked) await response.body.cancel();
      console.warn(JSON.stringify({operator:'zaporizhzhia',retry:true,reason}));
      await new Promise(resolve=>setTimeout(resolve,400));
    }
  }
}

// The first article for each day is the latest revision. Its clock alone
// cannot order updates, since the first schedule can appear the day before.
export async function collectZaporizhzhia({dates,queues,fetcher,at=new Date()}) {
  const {html,served}=await downloadPage(fetcher);
  if (!Number.isFinite(served) || Math.abs(+at-served)>300000) throw Error('Stale schedule page');
  const latest=new Map();
  let recognized=false;
  for (const [,article] of html.matchAll(/<article\b[^>]*>([\s\S]*?)<\/article>/gi)) {
    const [title,...lines]=htmlToText(article).split('\n');
    if (!/ГПВ/i.test(title)) continue;
    const day=title.match(/(?:^|\s)(\d{1,2}\s+[а-яіїєґ]+)(?:\s+(\d{4}))?/iu);
    if (!day) continue;
    const date=targetDateFromTitle('на '+day[1],dates[0]);
    if (!date || (day[2] && day[2]!==date.slice(0,4))) continue;
    recognized=true;
    if (!dates.includes(date) || latest.has(date) || /^прогноз\s/iu.test(title)) continue;
    const header=lines.findIndex(line=>/^Години відсутності електропостачання/i.test(line));
    latest.set(date,header<0 ? [] : lines.slice(header+1));
  }
  if (!recognized) throw Error('No timetable on Zaporizhzhia page');

  const records=[];
  for (const [date,lines] of latest) {
    for (const queue of queues) {
      const row={operator:'zaporizhzhia',date,queue,sourceUrl:zaporizhzhiaSource,sourceKind:'official_media'};
      const matches=lines.filter(line=>line.startsWith(queue+':'));
      if (matches.length===1) {
        try {
          const outages=parseQueueIntervals(matches[0].replace(':',' '),queue);
          records.push({...row,kind:'schedule',outages});
          continue;
        } catch { /* An invalid row does not invalidate the other queues. */ }
      }
      records.push({...row,kind:'unknown'});
    }
  }
  return records;
}
