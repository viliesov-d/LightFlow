import { createServer } from 'node:http';
import { pathToFileURL } from 'node:url';
import { FRESH_FOR_MS, kyivClock, tomorrowOf } from '../src/kyiv-clock.mjs';
import { QUEUES } from '../src/queues.mjs';
import { collectZaporizhzhia, zaporizhzhiaSource } from '../src/zaporizhzhia.mjs';

// Only the operator's dated public intervals leave this process.
export async function fetchSnapshot({at=new Date(),fetcher=fetch}={}) {
  const today=kyivClock(at).date;
  const dates=[today,tomorrowOf(today)];
  let served;
  const rows=await collectZaporizhzhia({at,dates,queues:QUEUES,fetcher:async (url,options)=>{
    const response=await fetcher(url,{...options,redirect:'error'});
    served=Date.parse(response.headers.get('date'));
    return response;
  }});
  if (!rows.length) throw Error('No current Zaporizhzhia publication');
  const days={};
  for (const row of rows) {
    days[row.date]??={};
    days[row.date][row.queue]=row.kind==='schedule' ? row.outages : null;
  }
  const checkedAt=new Date(Math.min(+at,served)).toISOString();
  return {source:zaporizhzhiaSource,checkedAt,days};
}

// Incoming requests never trigger a download or supply the upstream URL.
export function createRelay({load=fetchSnapshot,now=()=>new Date()}={}) {
  let snapshot;
  async function refresh() {
    try {
      const next=await load({at:now()});
      if (!snapshot || next.checkedAt>snapshot.checkedAt) snapshot=next;
    } catch {
      console.warn('Zaporizhzhia download failed');
    }
  }
  function serve(request,response) {
    response.setHeader('Cache-Control','no-store');
    response.setHeader('Content-Type','application/json; charset=utf-8');
    if (request.url!=='/zaporizhzhia.json') return response.writeHead(404).end('{}');
    if (request.method!=='GET') return response.writeHead(405,{Allow:'GET'}).end('{}');
    if (!snapshot || now()-Date.parse(snapshot.checkedAt)>=FRESH_FOR_MS) {
      return response.writeHead(503).end('{}');
    }
    response.end(JSON.stringify(snapshot));
  }
  // Start 30 seconds before the Worker's */4 cron, independent of process start time.
  function schedule() {
    const delay=240_000-(+now()+30_000)%240_000;
    setTimeout(async()=>{
      await refresh();
      schedule();
    },delay).unref();
  }
  return {refresh,serve,schedule};
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const relay=createRelay();
  await relay.refresh();
  relay.schedule();
  createServer(relay.serve).listen(Number(process.env.PORT??8789),process.env.HOST??'127.0.0.1');
}
