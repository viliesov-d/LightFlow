import { lookupKyiv } from './kyiv-backup.mjs';
import { landingResponse } from './landing.mjs';
import { directoryResponse } from './web-directory.mjs';
import { manifestResponse, touchIconResponse } from './app-assets.mjs';
import { groupDay, minuteOf } from './periods.mjs';
import { QUEUE } from './cherkasy.mjs';
import { operators as liveOperators, QUEUES } from './operators.mjs';
import { CHECKS, dayKey, readRecord, syncOperators, operatorHealth } from './operator-sync.mjs';
import { kyivClock, tomorrowOf, FRESH_FOR_MS } from './kyiv-clock.mjs';
import { svitlyachokLifetime } from './chernivtsi.mjs';
import { scheduleSources } from './source-choice.mjs';

const lifetime=data=>data.sourceKind==='svitlyachok' ? svitlyachokLifetime : FRESH_FOR_MS;

export { kyivClock, tomorrowOf, QUEUES };
const REGION = 'cherkasy';
const MONITOR_KEY = 'monitor:cherkasy:1.1';
const minutesOf = time => {
  return minuteOf(time, {allowEndOfDay: true});
};

export function viewSchedule(record, date, at = new Date(), queue = QUEUE, region = REGION) {
  const baseline = {
    region, queue, date, timezone: 'Europe/Kyiv',
    kind: 'unknown', state: 'unknown', sourceUrl: null, periods: null,
    checkedAt: null, publishedAtLocal: null, sourceKind: null, outages: null,
    nextChangeLocal: null, reason: 'not_checked'
  };
  if (!record || record.date !== date || (record.queue && record.queue !== queue)) return baseline;

  const checkedMs = Date.parse(record.checkedAt);
  const ageMs = at.getTime() - checkedMs;
  const base = {
    ...baseline,
    checkedAt: record.checkedAt,
    sourceUrl: record.sourceUrl ?? null,
    sourceKind: record.sourceKind ?? 'official_media',
    publishedAtLocal: record.publishedAtLocal ?? null
  };
  if (!Number.isFinite(checkedMs) || ageMs < -60_000 || ageMs > lifetime(record) ||
      (['svitlyachok','vinnytsia_copy','gpv','bude'].includes(record.sourceKind) && ageMs===lifetime(record))) {
    return {...base, reason: 'stale'};
  }
  if (record.kind !== 'schedule') {
    return {...base, reason: record.reason ?? 'not_published'};
  }
  if (!Array.isArray(record.outages)) return {...base, reason: 'invalid_data'};
  const outages = record.outages;
  let periods;
  try {
    periods = groupDay(outages,record.switching,record.possible,record.unconfirmed);
  } catch {
    return {...base, reason: 'invalid_data'};
  }
  const totalOutageMinutes = periods.filter(p => p.state === 'scheduled_off')
    .reduce((sum, period) => sum + period.durationMinutes, 0);
  const clock = kyivClock(at);
  if (date !== clock.date) {
    return {
      ...base, kind: 'schedule', state: 'future_schedule', reason: null,
      outages, periods, totalOutageMinutes
    };
  }
  const period = periods.find(item =>
    clock.minutes >= minutesOf(item.start) && clock.minutes < minutesOf(item.end)
  );
  const nextChangeLocal = periods.find(item => minutesOf(item.end) > clock.minutes)?.end ?? null;
  return {
    ...base, kind: 'schedule', state: period?.state ?? 'unknown',
    reason: null, outages, periods, totalOutageMinutes, nextChangeLocal
  };
}

// Public Node helper retained for the existing Cherkasy probes.
export async function syncSchedules(env,options={}) {
  return (await syncOperators(env,{...options,operators:liveOperators.filter(o=>o.id===REGION)})).cherkasy;
}

// Only a failed receipt write needs an independent error marker.
async function recordSyncFailure(env,at) {
  if (!env?.SCHEDULES) return;
  try {
    await env.SCHEDULES.put(MONITOR_KEY,JSON.stringify({
      checkedAt:at.toISOString(),status:'error',reason:'sync_failed',outcomes:null
    }),{expirationTtl:604800});
  } catch (error) {
    console.error('LightFlow monitor storage failed:', String(error));
  }
}

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

// Only the underlying per-network records are cached. Resolve freshness, choices
// and current intervals at request time, even on a cache hit near midnight.
async function mobileRecords(kv,url,operator,dates,cache,ctx) {
  const keys=dates.map(d=>dayKey(operator.id,d));
  const cacheKey=new URL('/_internal/mobile-v1/'+operator.id+'/'+dates[0],url).href;
  if (cache) {
    try {
      const hit=await cache.match(cacheKey);
      if (hit) return new Map(await hit.json());
    } catch { /* KV is authoritative if the edge cache is unavailable. */ }
  }
  const values=await kv.get([...keys,CHECKS],'json');
  const receipts=values.get(CHECKS);
  if (cache && keys.every(k=>values.get(k)?.snapshot && values.get(k).snapshot===receipts?.[k]?.snapshot)) {
    const entries=keys.map(k=>[k,values.get(k)]);
    entries.push([CHECKS,Object.fromEntries(keys.map(k=>[k,receipts[k]]))]);
    const save=async()=>{
      try {
        await cache.put(cacheKey,Response.json(entries,{headers:{'Cache-Control':'public, max-age=120'}}));
      } catch { /* A cache write is optional. */ }
    };
    if (ctx?.waitUntil) ctx.waitUntil(save());
    else await save();
  }
  return values;
}

function schedulePayload(values,operator,date,queue,at,web,withSources,mobile=false) {
  const key=dayKey(operator.id,date);
  const stored=values.get(key), check=values.get(CHECKS)?.[key];
  const sourcesFor=q=>scheduleSources(operator,check?.copies,readRecord(stored,check,operator,date,q),date,q,at);
  const scheduleFor=q=>{
    const record=readRecord(stored,check,operator,date,q);
    if (withSources && check?.copies && !check.copies.some(c=>c.queues[q])) {
      const missing=check.copies.find(c=>c.unpublished && !c.stale);
      const age=at-Date.parse(missing?.checkedAt);
      if (age>=0 && age<FRESH_FOR_MS)
        return viewSchedule({date,queue:q,kind:'unknown',reason:'not_published',
          sourceKind:operator.id==='vinnytsia'?'vinnytsia_copy':missing.sourceKind,
          sourceUrl:missing.sourceUrl,checkedAt:missing.checkedAt},date,at,q,operator.id);
    }
    return viewSchedule(record,date,at,q,operator.id);
  };
  const identity={operator:operator.id,operatorName:operator.name,date};
  const expiry=data=>data.kind==='schedule' || data.reason==='suspended'
    ? new Date(Date.parse(data.checkedAt)+lifetime(data)).toISOString() : null;
  if (queue==='all') {
    const views=operator.queues.map(scheduleFor);
    const queues=Object.fromEntries(views.map(v=>[v.queue,v.outages]));
    if (!web) return {date,queues};
    const reasons=Object.fromEntries(views.map(v=>[v.queue,v.reason]));
    const trust={},deadlines=[],summaries=[],alerts={};
    const addAlerts=(queue,periods)=>{
      const spans=periods?.filter(p=>p.state==='possible_off' || p.state==='switching');
      if (spans?.length) alerts[queue]=spans;
    };
    const showAlerts=mobile || operator.id==='atomservice' || operator.id==='poltava';
    if (showAlerts && !withSources) {
      for (const view of views) addAlerts(view.queue,view.periods);
    }
    if (withSources) for (const q of operator.queues) {
      const result=sourcesFor(q);
      if (!result) continue;
      const first=result.choices[0];
      if (showAlerts) addAlerts(q,first.periods);
      if (result.choices.length===1) {
        const {name,trust,refs,checkedAt,stale}=first;
        summaries.push({name,trust,refs,checkedAt,stale});
      }
      if (result.expiresAt) deadlines.push(result.expiresAt);
      if (first.trust==='official' && result.choices.length===1) continue;
      trust[q]=result.choices.length>1?'conflict':first.trust;
      queues[q]=first.outages;
      reasons[q]=null;
    }
    const unconfirmed={};
    for (const view of views) {
      const gaps=view.periods?.filter(p=>p.state==='unconfirmed');
      if (gaps?.length) unconfirmed[view.queue]=gaps.map(({start,end})=>({start,end}));
    }
    const expiresAt=views.map(expiry).concat(deadlines).filter(Boolean).sort()[0]??null;
    const backup=views.find(v=>v.sourceKind==='vinnytsia_copy' ||
      (v.sourceKind==='yasno' && v.reason==='suspended') ||
      (operator.id==='rivne' && v.reason==='not_published' && v.sourceKind==='outage_data_ua') ||
      (operator.id==='chernivtsi' && v.reason==='not_published' && v.sourceKind==='gpv') ||
      (v.kind==='schedule' && ['yasno','outage_data_ua','svitlyachok','gpv','bude'].includes(v.sourceKind)));
    const showTime=backup && (operator.backupSources || operator.id==='rivne' || ['svitlyachok','vinnytsia_copy'].includes(backup.sourceKind));
    const sharedSource=summaries.length===operator.queues.length &&
      summaries.every(s=>JSON.stringify(s)===JSON.stringify(summaries[0])) ? summaries[0] : null;
    return {...identity,queues,reasons,expiresAt,
      ...(sharedSource?{sharedSource}:{}),
      ...(Object.keys(alerts).length?{alerts}:{}),
      ...(Object.keys(trust).length?{trust}:{}),
      ...(Object.keys(unconfirmed).length?{unconfirmed}:{}),...(backup?{sourceUrl:backup.sourceUrl}:{}),
      ...(showTime?{checkedAt:backup.checkedAt}:{})};
  }
  const view=scheduleFor(queue);
  if (!web) {
    if (view.reason==='not_published') view.reason='not_found_in_recent_publications';
    return view;
  }
  // Midnight alone is never evidence of an actual change.
  if (view.nextChangeLocal==='24:00') view.nextChangeLocal=null;
  const sources=withSources && sourcesFor(queue);
  if (sources) return {...identity,queue,kind:'schedule',...sources};
  return {...view,...identity,expiresAt:expiry(view)};
}

export function createWorker({now = () => new Date(), fetcher = fetch, operators = liveOperators, cache} = {}) {
  return {
    async fetch(request, env, ctx) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {status: 204, headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400'
        }});
      }
      const url = new URL(request.url);
      if (request.method==='POST' && url.pathname==='/ukraine/addresses/yasno-kyiv') {
        const city=operators.find(op=>op.id==='dtek-kyiv');
        return city ? lookupKyiv(request,fetcher,city.queues) : jsonResponse({error:'not_found'},404);
      }
      const addressPost=/^\/ukraine\/addresses\/([a-z][a-z0-9-]+)$/.exec(url.pathname);
      if (request.method==='POST' && addressPost) {
        const op=operators.find(o=>o.id===addressPost[1]);
        return op?.directory?.remote && op.addressLookup ? op.addressLookup(request,null,kyivClock(now()).date,fetcher) : jsonResponse({error:'not_found'},404);
      }
      if (request.method !== 'GET') return jsonResponse({error: 'method_not_allowed'}, 405);

      if (url.pathname === '/') return landingResponse({operators});
      if (url.pathname==='/ukraine' || url.pathname==='/ukraine/') return landingResponse({preview:true,operators});
      if (url.pathname.startsWith('/ukraine/')) {
        if (url.searchParams.getAll('operator').length>1) return jsonResponse({error:'invalid_parameters'},400);
        const id=url.searchParams.get('operator')??'cherkasy';
        const op=operators.find(o=>o.id===id);
        const placeId=/^\/ukraine\/addresses\/(UA\d{17})$/.exec(url.pathname)?.[1];
        if (op?.addressLookup && placeId) return op.addressLookup(request,placeId,kyivClock(now()).date,fetcher,env?.SCHEDULES);
        return directoryResponse(url.pathname,id,operators);
      }
      if (url.pathname === '/manifest.webmanifest') return manifestResponse();
      if (url.pathname === '/apple-touch-icon.png') return touchIconResponse();
      const at = now();
      if (url.pathname === '/health') {
        if (!env?.SCHEDULES) return jsonResponse({
          service: 'lightflow', status: 'not_configured', serverTime: at.toISOString()
        }, 503);
        try {
          const [monitor,checks]=await Promise.all([MONITOR_KEY,CHECKS].map(key=>env.SCHEDULES.get(key,'json')));
          const sync=checks?.sync && (!monitor || checks.sync.checkedAt>=monitor.checkedAt)?checks.sync:monitor;
          return jsonResponse({
            service: 'lightflow', status: 'configured', serverTime: at.toISOString(),
            sync: sync ?? {status: 'not_seen'}, ...operatorHealth(operators,checks,at)
          });
        } catch (error) {
          console.error('LightFlow health KV read failed:', String(error));
          return jsonResponse({service: 'lightflow', status: 'storage_unavailable'}, 503);
        }
      }
      const mobile=url.pathname==='/api/v2/days';
      const web=mobile || url.pathname==='/api/v2/schedule';
      if (!web && url.pathname!=='/api/v1/schedule') return jsonResponse({error:'not_found'},404);
      const params=url.searchParams;
      if (web && ['operator','queue','date'].some(k=>params.getAll(k).length!==1 || !params.get(k))) {
        return jsonResponse({error:'invalid_parameters'},400);
      }
      const operator=web ? operators.find(o=>o.id===params.get('operator')) : liveOperators.find(o=>o.id===REGION);
      if (!operator) return jsonResponse({error:'unknown_operator'},404);
      if (!env?.SCHEDULES) return jsonResponse({error:'storage_not_configured'},503);
      const queue=params.get('queue')??QUEUE;
      if (queue!=='all' && !operator.queues.includes(queue)) {
        return jsonResponse({error:'invalid_queue',allowed:operator.queues},400);
      }
      const today=kyivClock(at).date;
      const date=params.get('date')??today;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return jsonResponse({error:'invalid_date'},400);
      const allowed=[today,tomorrowOf(today)];
      if (!allowed.includes(date)) return jsonResponse({error:'date_out_of_window',allowed},400);

      try {
        if (mobile) {
          if (date!==today) return jsonResponse({error:'today_required',today},400);
          const values=await mobileRecords(env.SCHEDULES,url,operator,allowed,cache??globalThis.caches?.default,ctx);
          const days=allowed.map(d=>schedulePayload(values,operator,d,queue,at,true,true,true));
          return jsonResponse({operator:operator.id,queue,serverTime:at.toISOString(),days});
        }
        const values=await env.SCHEDULES.get([dayKey(operator.id,date),CHECKS],'json');
        const withSources=web && request.headers.get('X-LightFlow-Sources')==='1';
        return jsonResponse(schedulePayload(values,operator,date,queue,at,web,withSources));
      } catch (error) {
        console.error('LightFlow KV read failed', String(error));
        return jsonResponse({error:'storage_unavailable'},503);
      }
    },
    async scheduled(_controller, env, ctx) {
      const at=now();
      ctx.waitUntil((async()=>{
        try {
          await syncOperators(env,{at,now,fetcher,operators});
        } catch(error) {
          console.error('LightFlow cron sync failed:',String(error));
          await recordSyncFailure(env,at);
        }
      })());
    }
  };
}

export default createWorker();
