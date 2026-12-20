import { landingResponse } from './landing.mjs';
import { directoryResponse } from './web-directory.mjs';
import { manifestResponse, touchIconResponse } from './app-assets.mjs';
import { groupDay, minuteOf } from './periods.mjs';
import {OFFICIAL_TELEGRAM,parseTelegramChannel,newestTelegramForDate} from './telegram.mjs';

import {
  SOURCE_BASE,
  QUEUE,
  parseMediaIndex,
  newestPublicationForDate,
  parseArticle
} from './cherkasy.mjs';

const REGION = 'cherkasy';
export const QUEUES = Object.freeze(Array.from({length:12}, (_, i) => `${Math.floor(i/2)+1}.${i%2+1}`));
const MONITOR_KEY = 'monitor:cherkasy:1.1';
const MONITOR_INTERVAL_MS = 20 * 60 * 1000;
const FRESH_FOR_MS = 20 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const pad = value => String(value).padStart(2, '0');

export function kyivClock(at = new Date()) {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Kyiv', year: 'numeric', month: '2-digit',
    day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  });
  const parts = Object.fromEntries(formatter.formatToParts(at).map(part => [part.type, part.value]));
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute)
  };
}

export function tomorrowOf(date) {
  const tomorrow = new Date(`${date}T12:00:00Z`);
  tomorrow.setTime(tomorrow.getTime() + DAY_MS);
  return tomorrow.toISOString().slice(0, 10);
}

const keyFor = date => `schedule:${REGION}:${QUEUE}:${date}`;
const minutesOf = time => {
  return minuteOf(time, {allowEndOfDay: true});
};

export function viewSchedule(record, date, at = new Date(), queue = QUEUE) {
  const baseline = {
    region: REGION, queue, date, timezone: 'Europe/Kyiv',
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
  if (!Number.isFinite(checkedMs) || ageMs < -60_000 || ageMs > FRESH_FOR_MS) {
    return {...base, reason: 'stale'};
  }
  if (record.kind !== 'schedule') {
    return {...base, reason: record.reason ?? 'not_published'};
  }
  if (!Array.isArray(record.outages)) return {...base, reason: 'invalid_data'};
  const outages = record.outages;
  let periods;
  try {
    periods = groupDay(outages);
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

async function fetchText(fetcher, url) {
  const response = await fetcher(url, {
    headers: { Accept: 'text/html; charset=utf-8' }
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${url}`);
  return response.text();
}

/**
 * Runs only in a scheduled Worker; never in a public GET request.
 * Only confirmed new content may replace a verified schedule.
 */
/**
 * Resolve today's and tomorrow's 1.1 schedules from TWO verified first-party sources.
 *
 * Priority: exact official media article first; if unavailable or missing,
 * fall back to the company's public Telegram channel (not its phone-verified bot).
 * A failed newer media revision is never replaced by an older Telegram post.
 * Both paths enforce the same queue/date/interval validation.
 */
export async function syncSchedules(env,{at=new Date(),fetcher=fetch}={}) {
  if(!env?.SCHEDULES)throw new Error('Missing Cloudflare KV binding SCHEDULES');

  let index=[], mediaError=null;
  try{
    index=parseMediaIndex(await fetchText(fetcher,SOURCE_BASE+'/media'));
  }catch(error){
    mediaError=error;
    console.error('LightFlow media index unavailable:',String(error));
  }
  // Fetch upstream HTML only once; store all queues in one daily KV value.
  // Keep the legacy 1.1 record at the top level for existing clients.
  let telegramRequest=null;
  async function telegramPosts(queue){
    if(!telegramRequest){
      telegramRequest=fetchText(fetcher,OFFICIAL_TELEGRAM).catch(error=>{
        console.error('LightFlow official Telegram fallback unavailable:',String(error));
        return '';
      });
    }
    return parseTelegramChannel(await telegramRequest,{at,queue});
  }
  const dates=[kyivClock(at).date,tomorrowOf(kyivClock(at).date)];
  const report=[];
  for(const date of dates){
    const key=keyFor(date);
    const stored=await env.SCHEDULES.get(key,'json');
    const {byQueue: oldQueues, ...legacy}=stored??{};
    const latest=newestPublicationForDate(index,date);
    const checkedAt=at.toISOString();
    let html=null;
    if(latest){
      try{html=await fetchText(fetcher,latest.url);}
      catch(error){console.error('LightFlow official article unavailable:',latest.url,String(error));}
    }
    const records={};
    let changedAny=false, shouldWrite=false;
    for(const queue of QUEUES){
      const previous=oldQueues?.[queue]??(queue===QUEUE&&stored?legacy:null);
      let selected=null, origin='media';
      if(html!==null){
        try{
          selected=parseArticle(html,latest,queue);
          selected.sourceKind='official_media';
        }catch(error){
          if(queue===QUEUE)console.error('LightFlow official article invalid:',latest.url,String(error));
        }
      }
      if(!selected){
        const alternate=newestTelegramForDate(await telegramPosts(queue),date);
        if(alternate && (!latest || alternate.publishedAtLocal>=latest.publishedAt)){
          selected=alternate;origin='telegram';
        }
      }
      let record, outcome, reason;
      if(selected){
        const changed=previous?.kind!=='schedule' || previous?.sourceUrl!==selected.sourceUrl ||
          JSON.stringify(previous?.outages)!==JSON.stringify(selected.outages);
        record={...selected,kind:'schedule',
          revision:Math.max(1,(previous?.revision??0)+(changed?1:0)),checkedAt};
        changedAny ||= changed;
        outcome=origin==='telegram'?'verified_telegram':'verified';
      }else if(latest && (html!==null || previous?.sourceUrl!==latest.url || previous?.publishedAtLocal!==latest.publishedAt)){
        // An explicit but unreadable/changed revision must never be substituted
        // with another queue or an older timetable.
        record={kind:'unknown',region:REGION,queue,date,checkedAt,
          sourceUrl:latest.url,sourceKind:'official_media',
          publishedAtLocal:latest.publishedAt,
          reason:'new_revision_not_verified',revision:previous?.revision??0};
        outcome='source_error';
      }else if(previous?.kind==='schedule'){
        record=previous;
        outcome='retained_previous_until_stale';
      }else{
        reason=mediaError?'source_unavailable':
          latest?'source_error':'not_found_in_recent_publications';
        record={kind:'unknown',reason,region:REGION,queue,date,checkedAt};
        outcome=reason==='not_found_in_recent_publications'?'not_found':'source_error';
      }
      records[queue]=record;
      shouldWrite ||= record!==previous;
      if(queue===QUEUE){
        report.push({date,outcome,
          ...(selected?{revision:record.revision}:{}),
          ...(mediaError && reason==='source_unavailable'?{reason:classifySyncError(mediaError)}:{})});
      }
    }
    if(shouldWrite){
      const aggregate={...records[QUEUE],byQueue:records};
      await env.SCHEDULES.put(key,JSON.stringify(aggregate),{expirationTtl:604800});
      if(changedAny){
        // One version snapshot per date, not twelve separate writes.
        const published=Object.values(records).filter(r=>r.kind==='schedule')
          .map(r=>r.publishedAtLocal).sort().at(-1);
        const historyKey='version:'+REGION+':'+QUEUE+':'+date+':'+encodeURIComponent(published);
        await env.SCHEDULES.put(historyKey,JSON.stringify(aggregate),{expirationTtl:2592000});
      }
    }
  }
  return report;
}

// Persist only a sparse heartbeat, to stay within Cloudflare KV Free write limits.
async function recordMonitor(env, at, report) {
  if (!env?.SCHEDULES) return;
  try {
    const previous = await env.SCHEDULES.get(MONITOR_KEY, 'json');
    const ageMs = at.getTime() - Date.parse(previous?.checkedAt);
    const changed = previous?.status !== report.status ||
      previous?.reason !== (report.reason ?? null);
    if (changed || !Number.isFinite(ageMs) || ageMs >= MONITOR_INTERVAL_MS) {
      await env.SCHEDULES.put(MONITOR_KEY, JSON.stringify({
        checkedAt: at.toISOString(), status: report.status,
        reason: report.reason ?? null,
        outcomes: report.outcomes ?? null
      }), {expirationTtl: 604800});
    }
  } catch (error) {
    console.error('LightFlow monitor storage failed:', String(error));
  }
}

function classifySyncError(error) {
  const message = String(error ?? '').toLowerCase();
  if (/http\s*(?:401|403|429|5\d\d)/.test(message)) return 'source_http_error';
  if (message.includes('fetch') || message.includes('network') || message.includes('connect')) return 'source_network_error';
  if (message.includes('no timetable')) return 'source_index_unrecognized';
  return 'sync_failed';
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

export function createWorker({now = () => new Date(), fetcher = fetch} = {}) {
  return {
    async fetch(request, env) {
      if (request.method === 'OPTIONS') {
        return new Response(null, {status: 204, headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type',
          'Access-Control-Max-Age': '86400'
        }});
      }
      if (request.method !== 'GET') return jsonResponse({error: 'method_not_allowed'}, 405);

      const url = new URL(request.url);
      if (url.pathname === '/') return landingResponse();
      if (url.pathname==='/ukraine' || url.pathname==='/ukraine/') return landingResponse({preview:true});
      if (url.pathname.startsWith('/ukraine/')) return directoryResponse(url.pathname);
      if (url.pathname === '/manifest.webmanifest') return manifestResponse();
      if (url.pathname === '/apple-touch-icon.png') return touchIconResponse();
      const at = now();
      if (url.pathname === '/health') {
        if (!env?.SCHEDULES) return jsonResponse({
          service: 'lightflow', status: 'not_configured', serverTime: at.toISOString()
        }, 503);
        try {
          const monitor = await env.SCHEDULES.get(MONITOR_KEY, 'json');
          return jsonResponse({
            service: 'lightflow', status: 'configured', serverTime: at.toISOString(),
            sync: monitor ?? {status: 'not_seen'}
          });
        } catch (error) {
          console.error('LightFlow health KV read failed:', String(error));
          return jsonResponse({service: 'lightflow', status: 'storage_unavailable'}, 503);
        }
      }
      if (url.pathname !== '/api/v1/schedule') return jsonResponse({error: 'not_found'}, 404);

      if (!env?.SCHEDULES) return jsonResponse({error: 'storage_not_configured'}, 503);

      const queue = url.searchParams.get('queue') ?? QUEUE;
      if (queue !== 'all' && !QUEUES.includes(queue)) return jsonResponse({error:'invalid_queue', allowed:QUEUES}, 400);
      const today = kyivClock(at).date;
      const date = url.searchParams.get('date') ?? today;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        return jsonResponse({error: 'invalid_date'}, 400);
      }
      if (![today, tomorrowOf(today)].includes(date)) {
        return jsonResponse({error: 'date_out_of_window', allowed: [today, tomorrowOf(today)]}, 400);
      }

      try {
        const stored = await env.SCHEDULES.get(keyFor(date), 'json');
        const scheduleFor = q => viewSchedule(stored?.byQueue?.[q] ?? (q === QUEUE ? stored : null), date, at, q);
        if (queue === 'all') {
          const queues = Object.fromEntries(QUEUES.map(q=>[q,scheduleFor(q).outages]));
          return jsonResponse({date,queues});
        }
        return jsonResponse(scheduleFor(queue));
      } catch (error) {
        console.error('LightFlow KV read failed', String(error));
        return jsonResponse({error: 'storage_unavailable'}, 503);
      }
    },
    async scheduled(_controller, env, ctx) {
      const at = now();
      ctx.waitUntil((async () => {
        try {
          const outcomes = await syncSchedules(env, {at, fetcher});
          const failed=outcomes.length>0 && outcomes.every(item=>item.outcome==='source_error');
          await recordMonitor(env,at,{
            status:failed?'error':'ok',
            reason:failed?(outcomes[0].reason??'source_unavailable'):null,
            outcomes
          });
        } catch (error) {
          console.error('LightFlow cron sync failed:', String(error));
          await recordMonitor(env, at, {
            status: 'error', reason: classifySyncError(error)
          });
        }
      })());
    }
  };
}

export default createWorker();
