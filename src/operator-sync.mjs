import { groupDay } from './periods.mjs';
import { kyivClock, tomorrowOf } from './kyiv-clock.mjs';
import { operators as activeOperators, trustedSource } from './operators.mjs';

export const CHECKS='checks:operators:v2';
const ttl={expirationTtl:604800};

// Preserve the existing Cherkasy key and its top-level 1.1 record for rollback.
export const dayKey=(id,date)=>id==='cherkasy'
  ? 'schedule:cherkasy:1.1:'+date : 'schedule:v2:'+id+':'+date;

function classifySyncError(error) {
  const message = String(error ?? '').toLowerCase();
  if (/http\s*(?:401|403|429|5\d\d)/.test(message)) return 'source_http_error';
  if (message.includes('fetch') || message.includes('network') || message.includes('connect')) return 'source_network_error';
  if (message.includes('no timetable')) return 'source_index_unrecognized';
  return 'sync_failed';
}

export function readRecord(stored,check,operator,date,queue) {
  const record=stored?.byQueue?.[queue] ??
    (operator.id==='cherkasy' && queue==='1.1' && !stored?.byQueue ? stored : null);
  if (!record || record.date!==date || record.queue!==queue) return null;
  const legacy=operator.id==='cherkasy' && !stored.snapshot;
  if ((record.operator??record.region)!==operator.id && !(legacy && !record.operator && !record.region)) return null;
  if (record.sourceUrl && !trustedSource(operator,record.sourceUrl)) return null;
  // KV can briefly expose different generations of the two keys. A newer
  // receipt must never grant an older schedule another 20 minutes.
  if (check && stored.snapshot!==check.snapshot) {
    if (Date.parse(check.savedAt)>=Date.parse(stored.savedAt??record.checkedAt)) return null;
    return record;
  }
  const checkedAt=check?.times?.[queue];
  return checkedAt ? {...record,checkedAt} : record;
}

function normalize(row,previous,operator,date,queue) {
  const base={operator:operator.id,region:operator.id,date,queue};
  const unknown=reason=>({...base,kind:'unknown',reason});
  if (!row || row.reason==='source_unavailable') {
    if (previous?.kind==='schedule' || previous?.reason==='suspended') return previous;
    return unknown(row?.reason??'not_published');
  }
  if (row.operator!==operator.id || !trustedSource(operator,row.sourceUrl)) return unknown('invalid_data');
  // The independent copy may predate a direct observation or be served
  // several times. Never roll back a newer table or reset the copy's age.
  if (row.sourceKind==='outage_data_ua' && previous?.sourceUrl &&
      Date.parse(previous.checkedAt)>=Date.parse(row.checkedAt)) return previous;
  const source={sourceUrl:row.sourceUrl,sourceKind:row.sourceKind??'official',
    publishedAtLocal:row.publishedAtLocal??null};
  if (row.reason==='article_unavailable' && previous?.sourceUrl===row.sourceUrl &&
      previous.publishedAtLocal===source.publishedAtLocal && previous.kind==='schedule') return previous;
  if (row.kind==='suspended') return {...unknown('suspended'),...source};
  if (row.kind==='unknown') return {...unknown('new_revision_not_verified'),...source};
  if (row.kind!=='schedule') return unknown('invalid_data');
  try {
    groupDay(row.outages,row.switching,row.possible,row.unconfirmed);
    return {...base,...source,kind:'schedule',timezone:'Europe/Kyiv',
      ...(row.switching?.length ? {switching:row.switching.map(({start,end})=>({start,end}))} : {}),
      ...(row.possible?.length ? {possible:row.possible.map(({start,end})=>({start,end}))} : {}),
      ...(row.unconfirmed?.length ? {unconfirmed:row.unconfirmed.map(({start,end})=>({start,end}))} : {}),
      outages:row.outages.map(({start,end})=>({start,end}))};
  } catch { return unknown('invalid_data'); }
}

function sameContent(a,b) {
  return a && a.kind===b.kind && a.reason===b.reason && a.sourceUrl===b.sourceUrl &&
    a.sourceKind===b.sourceKind && a.publishedAtLocal===b.publishedAtLocal &&
    JSON.stringify(a.outages)===JSON.stringify(b.outages) && JSON.stringify(a.switching)===JSON.stringify(b.switching) &&
    JSON.stringify(a.possible)===JSON.stringify(b.possible) &&
    JSON.stringify(a.unconfirmed)===JSON.stringify(b.unconfirmed);
}

async function saveDay(kv,operator,date,rows,checks,now) {
  const key=dayKey(operator.id,date);
  const stored=await kv.get(key,'json');
  const byQueue={},times={};
  let changed=!stored?.snapshot, history=false, report;
  for (const queue of operator.queues) {
    const previous=readRecord(stored,checks[key],operator,date,queue);
    const matches=rows.filter(row=>row.date===date && row.queue===queue);
    const row=matches.length>1 ? {} : matches[0];
    const record=normalize(row,previous,operator,date,queue);
    const retained=record===previous;
    const revised=!sameContent(previous,record);
    changed ||= revised;
    history ||= revised && (record.kind==='schedule' || record.reason==='suspended');
    const revision=(previous?.revision??0)+(revised ? 1 : 0);
    const checkedAt=record.sourceKind==='outage_data_ua' ? row?.checkedAt : now;
    times[queue]=retained ? previous.checkedAt : checkedAt;
    byQueue[queue]={...record,revision,checkedAt:times[queue]};
    if (!report) {
      const verified=record.kind==='schedule'||record.reason==='suspended';
      const outcome=retained ? 'retained_previous_until_stale'
        : verified && record.sourceKind==='outage_data_ua' ? 'verified_copy'
        : verified ? (record.sourceKind==='official_telegram'?'verified_telegram':'verified')
        : record.reason==='not_published' ? 'not_found' : 'source_error';
      report={date,outcome,...(verified?{revision}:{}),...(row?.error?{reason:classifySyncError(row.error)}:{})};
    }
  }
  let snapshot=stored?.snapshot, savedAt=stored?.savedAt;
  if (changed) {
    snapshot=crypto.randomUUID();
    savedAt=now;
    const first=operator.id==='cherkasy' ? byQueue['1.1'] : {};
    const value=JSON.stringify({...first,byQueue,snapshot,savedAt});
    await kv.put(key,value,ttl);
    if (history) {
      const version=key.replace(/^schedule:/,'version:')+':'+snapshot;
      await kv.put(version,value,{expirationTtl:2592000});
    }
  }
  checks[key]={snapshot,savedAt,times};
  return report;
}

// 12 adapters × 4 external requests leaves two spare on Workers Free.
// Larger sets rotate across four-minute slots, with three collectors in flight.
export async function syncOperators(env,{at=new Date(),fetcher=fetch,operators=activeOperators}={}) {
  const kv=env?.SCHEDULES;
  if (!kv) throw Error('Missing Cloudflare KV binding SCHEDULES');
  const today=kyivClock(at).date;
  const dates=[today,tomorrowOf(today)];
  const keys=new Set(operators.flatMap(op=>dates.map(day=>dayKey(op.id,day))));
  const prior=await kv.get(CHECKS,'json');
  const checks=Object.fromEntries(Object.entries(prior??{}).filter(([key])=>keys.has(key)));
  const reports={};
  const rounds=Math.max(1,Math.ceil(operators.length/12));
  const slot=Math.floor(at.getTime()/240000)%rounds;
  const due=operators.filter((_,index)=>index%rounds===slot);
  for (let i=0;i<due.length;i+=3) {
    await Promise.all(due.slice(i,i+3).map(async operator=>{
      let calls=0;
      let rows;
      try {
        rows=await operator.collect({at,dates,kv,fetcher:(url,opts)=>{
          if (++calls>4) throw Error('Source request limit');
          return fetcher(url,{...opts,redirect:'manual',signal:opts?.signal??AbortSignal.timeout(12000)});
        }});
      } catch (error) {
        rows=dates.flatMap(date=>operator.queues.map(queue=>({
          date,queue,kind:'unknown',reason:'source_unavailable',error
        })));
      }
      try {
        const report=[];
        for (const date of dates) report.push(await saveDay(kv,operator,date,rows,checks,at.toISOString()));
        reports[operator.id]=report;
      } catch(error) {
        reports[operator.id]=dates.map(date=>({date,outcome:'source_error',reason:classifySyncError(error)}));
      }
      if (reports[operator.id].some(item=>item.outcome==='source_error' || item.reason)) {
        console.error(JSON.stringify({operator:operator.id,results:reports[operator.id]}));
      }
    }));
  }
  if (due.length) await kv.put(CHECKS,JSON.stringify(checks),ttl);
  return reports;
}
