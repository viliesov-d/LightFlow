import { groupDay } from './periods.mjs';
import { kyivClock, tomorrowOf, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { svitlyachokLifetime } from './chernivtsi.mjs';
import { operators as activeOperators, trustedSource } from './operators.mjs';
import { classifySyncError } from './source-text.mjs';

export const CHECKS='checks:operators:v2';
const ttl={expirationTtl:604800};
const isCopy=row=>['outage_data_ua','svitlyachok','vinnytsia_copy','bude','gpv'].includes(row.sourceKind);
const pending=row=>row?.kind==='unknown' && ['not_published','source_unavailable'].includes(row.reason);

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
  const status=check?.pending;
  if (status && pending(record) && checkedAt && status.revisions[queue]!=null) {
    if (status.sourceUrl && !trustedSource(operator,status.sourceUrl)) return null;
    const {revisions,...fields}=status;
    return {operator:operator.id,region:operator.id,date,queue,kind:'unknown',...fields,
      revision:revisions[queue],checkedAt};
  }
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

// Record one clock per distinct source, not another copy of the tables.
function monitorDay(byQueue,copies,attemptedAt,error,previous,httpStatus) {
  const clocks=new Map();
  let suspended=0,unpublished=0,invalid=0;
  for (const [queue,record] of Object.entries(byQueue)) {
    const row=copies ? copies.filter(c=>Array.isArray(c.queues[queue]))
      .sort((a,b)=>Number(!!a.stale)-Number(!!b.stale) || b.checkedAt.localeCompare(a.checkedAt))[0]
      : record.kind==='schedule'?record:null;
    if (row) {
      const {sourceKind,checkedAt}=row;
      const key=sourceKind+checkedAt+!!row.stale;
      if (!clocks.has(key)) clocks.set(key,{sourceKind,checkedAt,stale:!!row.stale,count:0});
      clocks.get(key).count++;
    } else if (record.reason==='suspended') suspended++;
    else if (record.reason==='not_published') unpublished++;
    else invalid++;
  }
  const sources=[...clocks.values()];
  const fresh=s=>!s.stale && Date.parse(attemptedAt)-Date.parse(s.checkedAt)<
    (s.sourceKind==='svitlyachok'?svitlyachokLifetime:FRESH_FOR_MS);
  const available=sources.some(fresh);
  // A single healthy feed can explicitly report an unpublished day even
  // when the strict two-source check failed. Match the website's result.
  const pending=!sources.length && copies?.some(c=>c.unpublished && fresh(c));
  const failed=!pending && ((!!error && !(copies && available)) ||
    (!suspended && !available && (invalid>0 || sources.length>0)));
  const reason=failed ? error??(sources.length?'stale':'invalid_data')
    : suspended?'suspended':!sources.length?'not_published':invalid+unpublished?'partial':null;
  return {attemptedAt,sources,reason,httpStatus,failures:failed?(previous?.failures??0)+1:0};
}

export function operatorHealth(operators,checks,at) {
  const today=kyivClock(at).date;
  const alerts=[],networks={};
  const age=stamp=>Math.max(0,Math.floor((at-Date.parse(stamp))/60000));
  for (const operator of operators) {
    const days=networks[operator.id]={};
    for (const date of [today,tomorrowOf(today)]) {
      const monitor=checks?.[dayKey(operator.id,date)]?.monitor;
      const {attemptedAt=null,sources=[],reason='not_seen',failures=0,httpStatus}=monitor??{};
      let fresh=0,stale=0;
      for (const source of sources) {
        const limit=source.sourceKind==='svitlyachok'?svitlyachokLifetime:FRESH_FOR_MS;
        if (source.stale || at-Date.parse(source.checkedAt)>=limit) stale+=source.count;
        else fresh+=source.count;
      }
      const missed=attemptedAt && age(attemptedAt)>=16;
      const alert=!!missed || failures>=2;
      const status=missed?'sync_overdue':!fresh && stale && !failures?'stale':reason;
      if (alert) alerts.push({operator:operator.id,date,reason:status});
      days[date]={attemptedAt,total:operator.queues.length,fresh,stale,reason:status,failures,alert,httpStatus,
        sources:sources.map(({sourceKind,checkedAt,count})=>({sourceKind,checkedAt,count,ageMinutes:age(checkedAt)}))};
    }
  }
  return {networks,alerts};
}

async function saveDay(kv,operator,date,rows,checks,now,sources,httpStatus) {
  const key=dayKey(operator.id,date);
  const stored=await kv.get(key,'json');
  const byQueue={},times={};
  let changed=!stored?.snapshot, history=false, report, error, received=false;
  for (const queue of operator.queues) {
    const previous=readRecord(stored,checks[key],operator,date,queue);
    const matches=rows.filter(row=>row.date===date && row.queue===queue);
    const row=matches.length>1 ? {} : matches[0];
    if (row?.reason==='source_unavailable') error=row.error?classifySyncError(row.error):row.reason;
    else if (row) received=true;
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
  // A missing publication and a failed check often alternate for hours.
  // Only overlay a uniform pending day on another pending day of the same
  // generation. Publishing, withdrawing or suspending always writes the table.
  let status;
  const firstRow=byQueue[operator.queues[0]];
  if (snapshot && snapshot===checks[key]?.snapshot && (changed || checks[key].pending) &&
      pending(firstRow) && operator.queues.every(q=>pending(stored.byQueue?.[q]) && sameContent(firstRow,byQueue[q]))) {
    const {reason,sourceKind,sourceUrl,publishedAtLocal}=firstRow;
    status={reason,sourceKind,sourceUrl,publishedAtLocal,
      revisions:Object.fromEntries(operator.queues.map(q=>[q,byQueue[q].revision]))};
    changed=false;
  }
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
  // A web choice must respect the same rollback guard as the legacy record.
  // Only compare copies newer than the direct or grid observation they replace.
  let copies=sources && mergeCopies(sources,checks[key]?.copies);
  if (copies && operator.backupSources) {
    const prior=Object.values(byQueue).filter(r=>r.sourceKind?.startsWith('official') || r.sourceKind==='outage_data_ua');
    copies=copies.filter(c=>prior.every(r=>c.checkedAt>r.checkedAt));
    if (!copies.length) copies=undefined;
  }
  const monitor=monitorDay(byQueue,copies,now,received?null:error,checks[key]?.monitor,httpStatus);
  if (monitor.failures===2) console.error(JSON.stringify({operator:operator.id,date,alert:monitor.reason}));
  checks[key]={snapshot,savedAt,times,monitor,...(status?{pending:status}:{}),...(copies?{copies}:{})};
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
      let rows,sources,httpStatus;
      try {
        rows=await operator.collect({at,now,dates,kv,onSources:tables=>{sources=tables;},fetcher:async(url,opts)=>{
          if (++calls>requestLimit(operator)) throw Error('Source request limit');
          const response=await fetcher(url,{...opts,redirect:'manual',signal:opts?.signal??AbortSignal.timeout(12000)});
          if (response?.ok===false) httpStatus??=response.status;
          return response;
        }});
      } catch (error) {
        rows=dates.flatMap(date=>operator.queues.map(queue=>({
          date,queue,kind:'unknown',reason:'source_unavailable',error
        })));
      }
      try {
        const report=[];
        for (const date of dates) report.push(await saveDay(kv,operator,date,rows,checks,at.toISOString(),sources?.[date],httpStatus));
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
  // Preserve the original /health.sync contract inside the existing cron write.
  const outcomes=reports.cherkasy;
  if (outcomes) {
    const failed=outcomes.every(item=>item.outcome==='source_error' || item.outcome==='retained_previous_until_stale');
    checks.sync={checkedAt:at.toISOString(),status:failed?'error':'ok',
      reason:failed?(outcomes[0].reason??'source_unavailable'):null,outcomes};
  } else if (prior?.sync) checks.sync=prior.sync;
  if (due.length) await kv.put(CHECKS,JSON.stringify(checks),ttl);
  return reports;
}
