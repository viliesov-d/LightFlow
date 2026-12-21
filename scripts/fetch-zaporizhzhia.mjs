import { writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { kyivClock, tomorrowOf } from '../src/kyiv-clock.mjs';
import { QUEUES } from '../src/operators.mjs';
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

if (process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const snapshot=await fetchSnapshot();
  await writeFile(process.argv[2]??'zaporizhzhia.json',JSON.stringify(snapshot)+'\n');
  for (const [date,queues] of Object.entries(snapshot.days)) {
    const verified=Object.values(queues).filter(Boolean);
    console.log(date,verified.length,'confirmed queues,',verified.flat().length,'intervals, checked',snapshot.checkedAt);
  }
}
