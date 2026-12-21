import { htmlToText, parseQueueIntervals, targetDateFromTitle } from './cherkasy.mjs';
import { classifySyncError, readText } from './source-text.mjs';
import { FRESH_FOR_MS, kyivClock } from './kyiv-clock.mjs';
import { groupDay } from './periods.mjs';

export const zaporizhzhiaSource='https://www.zoe.com.ua/outage/';

async function readRelay({relayUrl,fetcher,at,dates,queues}) {
  const url=new URL(relayUrl);
  const local=url.protocol==='http:' && url.hostname==='127.0.0.1';
  if ((!local && url.protocol!=='https:') || url.username || url.password) throw Error('Invalid relay URL');
  const response=await fetcher(url.href,{redirect:'manual',signal:AbortSignal.timeout(5000)});
  const {source,checkedAt,days}=JSON.parse(await readText(response,32*1024));
  const checked=new Date(checkedAt);
  if (source!==zaporizhzhiaSource || !Number.isFinite(+checked) || checked.toISOString()!==checkedAt ||
      checked>at || at-checked>=FRESH_FOR_MS || kyivClock(checked).date!==dates[0]) {
    throw Error('Invalid relay source or timestamp');
  }
  const rows=[];
  for (const [date,table] of Object.entries(days)) {
    if (!dates.includes(date) || Object.keys(table).length!==queues.length) throw Error('Invalid relay table');
    for (const queue of queues) {
      const outages=table[queue];
      const row={operator:'zaporizhzhia',date,queue,sourceUrl:source,sourceKind:'official_relay',checkedAt};
      if (outages===null) {
        rows.push({...row,kind:'unknown'});
        continue;
      }
      if (!Array.isArray(outages) || !outages.length) throw Error('Missing relay intervals');
      groupDay(outages);
      rows.push({...row,kind:'schedule',outages});
    }
  }
  if (!rows.length) throw Error('No relay publication');
  return rows;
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
export async function collectZaporizhzhia({dates,queues,fetcher,at=new Date(),relayUrl}) {
  if (relayUrl) {
    try {
      return await readRelay({relayUrl,fetcher,at,dates,queues});
    } catch {
      console.warn('Zaporizhzhia relay unavailable, trying the operator directly');
    }
  }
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
