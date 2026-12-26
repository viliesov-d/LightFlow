import { groupDay } from './periods.mjs';
import { kyivClock, tomorrowOf } from './kyiv-clock.mjs';
import { operators as activeOperators, trustedSource } from './operators.mjs';
import { classifySyncError } from './source-text.mjs';

export const CHECKS='checks:operators:v2';
const ttl={expirationTtl:604800};
const isCopy=row=>['outage_data_ua','svitlyachok','vinnytsia_copy','bude','gpv'].includes(row.sourceKind);

// Preserve the existing Cherkasy key and its top-level 1.1 record for rollback.
export const dayKey=(id,date)=>id==='cherkasy'
  ? 'schedule:cherkasy:1.1:'+date : 'schedule:v2:'+id+':'+date;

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
  if (isCopy(row) && previous?.sourceUrl) {
    const delta=Date.parse(row.checkedAt)-Date.parse(previous.checkedAt);
    // Either copy can change while the older of the two timestamps stays fixed.
    if (operator.copySources ? delta<0 && row.kind==='schedule' && previous.sourceUrl===row.sourceUrl : delta<=0) return previous;
  }
  const source={sourceUrl:row.sourceUrl,sourceKind:row.sourceKind??'official',
    publishedAtLocal:row.publishedAtLocal??null};
  if (row.reason==='article_unavailable' && previous?.sourceUrl===row.sourceUrl &&
      previous.publishedAtLocal===source.publishedAtLocal && previous.kind==='schedule') return previous;
  if (row.kind==='suspended') return {...unknown('suspended'),...source};
  if (row.kind==='unknown' && row.reason==='not_published') return {...unknown('not_published'),...source};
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

// The daily tables are small and self-contained. Keep each with its original
// time in the shared receipt, even when the strict schedule hasn't changed.
function mergeCopies(current,previous=[]) {
  const copies=new Map(previous.map(c=>[c.sourceKind,{...c,stale:true}]));
  for (const c of current) {
    const prior=copies.get(c.sourceKind);
    if (!prior || c.checkedAt>=prior.checkedAt) copies.set(c.sourceKind,c);
  }
  return [...copies.values()];
}

async function saveDay(kv,operator,date,rows,checks,now,sources) {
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
    const checkedAt=isCopy(record) ? row?.checkedAt : now;
    times[queue]=retained ? previous.checkedAt : checkedAt;
    byQueue[queue]={...record,revision,checkedAt:times[queue]};
    if (!report) {
      const verified=record.kind==='schedule'||record.reason==='suspended';
      const outcome=retained ? 'retained_previous_until_stale'
        : verified && isCopy(record) ? 'verified_copy'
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
  const copies=sources && mergeCopies(sources,checks[key]?.copies);
  checks[key]={snapshot,savedAt,times,...(copies?{copies}:{})};
  return report;
}

// Reserve four calls unless the adapter declares a different enforced cap.
const requestLimit=op=>op.maxRequests??4;
export async function syncOperators(env,{at=new Date(),now=()=>at,fetcher=fetch,operators=activeOperators}={}) {
  const kv=env?.SCHEDULES;
  if (!kv) throw Error('Missing Cloudflare KV binding SCHEDULES');
  const today=kyivClock(at).date;
  const dates=[today,tomorrowOf(today)];
  const keys=new Set(operators.flatMap(op=>dates.map(day=>dayKey(op.id,day))));
  const prior=await kv.get(CHECKS,'json');
  const checks=Object.fromEntries(Object.entries(prior??{}).filter(([key])=>keys.has(key)));
  const reports={};
  const budget=operators.reduce((sum,op)=>sum+requestLimit(op),0);
  let due=operators;
  if (budget>48) {
    // A batch of 12 no longer guarantees a fit with multi-query sources.
    const batches=Array.from({length:Math.ceil(budget/48)},()=>({calls:0,ops:[]}));
    for (const op of [...operators].sort((a,b)=>requestLimit(b)-requestLimit(a))) {
      const batch=batches.reduce((a,b)=>a.calls<=b.calls?a:b);
      if (batch.calls+requestLimit(op)>48) batches.push({calls:requestLimit(op),ops:[op]});
      else { batch.calls+=requestLimit(op); batch.ops.push(op); }
    }
    due=batches[Math.floor(at.getTime()/240000)%batches.length].ops;
  }
  // Share an iterator so one slow request only holds its own slot.
  const pending=due.values();
  async function runSlot() {
    for (const operator of pending) {
      let calls=0;
      let rows,sources;
      try {
        rows=await operator.collect({at,now,dates,kv,onSources:tables=>{sources=tables;},fetcher:(url,opts)=>{
          if (++calls>requestLimit(operator)) throw Error('Source request limit');
          return fetcher(url,{...opts,redirect:'manual',signal:opts?.signal??AbortSignal.timeout(12000)});
        }});
      } catch (error) {
        rows=dates.flatMap(date=>operator.queues.map(queue=>({
          date,queue,kind:'unknown',reason:'source_unavailable',error
        })));
      }
      try {
        const report=[];
        for (const date of dates) report.push(await saveDay(kv,operator,date,rows,checks,at.toISOString(),sources?.[date]));
        reports[operator.id]=report;
      } catch(error) {
        reports[operator.id]=dates.map(date=>({date,outcome:'source_error',reason:classifySyncError(error)}));
      }
      if (reports[operator.id].some(item=>item.outcome==='source_error' || item.reason)) {
        console.error(JSON.stringify({operator:operator.id,results:reports[operator.id]}));
      }
    }
  }
  await Promise.all(Array.from({length:Math.min(3,due.length)},runSlot));
  if (due.length) await kv.put(CHECKS,JSON.stringify(checks),ttl);
  return reports;
}
