// Offline 24-hour exercise of the same scheduler and KV keys used by the Worker.
import { pathToFileURL } from 'node:url';
import { createWorker, QUEUES } from '../src/worker.mjs';
import { CHECKS, dayKey } from '../src/operator-sync.mjs';
import { operators as active } from '../src/operators.mjs';

export async function simulate(count,limits=[]) {
  const start=Date.parse('2026-12-20T00:00:00+02:00');
  const values=new Map();
  const stats={ticks:0,requests:0,peakRequests:0,reads:0,checks:0,schedules:0,history:0,monitor:0,
    writes:0,maxAgeMinutes:0};
  let at,minute,calls;
  const kv={
    async get(key) {
      if (minute>=0) stats.reads++;
      return values.get(key)??null;
    },
    async put(key,value) {
      values.set(key,JSON.parse(value));
      if (minute<0) return;
      stats.writes++;
      if (key===CHECKS) stats.checks++;
      else if (key.startsWith('schedule:')) stats.schedules++;
      else if (key.startsWith('version:')) stats.history++;
      else if (key.startsWith('monitor:')) stats.monitor++;
      else throw Error('Unexpected KV write');
    }
  };
  const operators=Array.from({length:count},(_,i)=>{
    const id=i===0?'cherkasy':'sample-'+i;
    const prefix=i===0?'https://www.cherkasyoblenergo.com/media/':'https://'+id+'.example/';
    const queues=i%2 ? ['1.1','B'] : QUEUES;
    const maxRequests=limits[i]?.maxRequests??4;
    return {id,links:[prefix],queues,maxRequests,async collect({dates,fetcher}){
      // Exercise the HTTP call budget. This fetcher only increments a counter.
      for (let n=0;n<maxRequests;n++) await fetcher('https://offline.invalid/');
      return dates.flatMap(date=>{
        const revision=date==='2026-12-20' ? Number(minute>=360)+Number(minute>=1050) : 0;
        return queues.map(queue=>({
          operator:id,queue,date,kind:'schedule',sourceUrl:prefix+date+'-v'+revision,
          outages:[{start:['06:00','08:00','10:00'][revision],end:'11:00'}]
        }));
      });
    }};
  });
  const worker=createWorker({now:()=>at,operators,fetcher:async()=>{calls++}});
  // Warm up all batches on the previous day. UTC+02 is fixed for this December sample.
  for (minute=-12;minute<1440;minute+=4) {
    at=new Date(start+minute*60000);
    calls=0;
    let done;
    await worker.scheduled({},{SCHEDULES:kv},{waitUntil(task){done=task;}});
    await done;
    if (minute<0) continue;
    stats.ticks++;
    stats.requests+=calls;
    stats.peakRequests=Math.max(stats.peakRequests,calls);
    for (const op of operators) {
      const key=dayKey(op.id,'2026-12-20');
      const receipt=values.get(CHECKS)[key];
      if (!receipt || receipt.snapshot!==values.get(key).snapshot) throw Error('Missing schedule');
      const age=(+at-Date.parse(receipt.times['1.1']))/60000;
      stats.maxAgeMinutes=Math.max(stats.maxAgeMinutes,age+4);
    }
  }
  return stats;
}

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  for (const n of [1,2,7,8,9,10,11,12,24,30]) console.log(n,JSON.stringify(await simulate(n)));
  console.log('active',active.length,JSON.stringify(await simulate(active.length,active)));
}
