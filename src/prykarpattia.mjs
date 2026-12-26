import { readText } from './source-text.mjs';
import { groupDay } from './periods.mjs';
import { groups } from './kirovohrad.mjs';

export const prykarpattiaSource='https://svitlo.oe.if.ua/';
const endpoint='https://be-svitlo.oe.if.ua/schedule-by-queue?queue=';

function parseStamp(stamp) {
  const parts=/^(\d\d)\.(\d\d)\.(\d{4}) ([01]\d|2[0-3]):([0-5]\d)$/.exec(stamp);
  if (!parts) throw Error('Missing publication time');
  const iso=parts[3]+'-'+parts[2]+'-'+parts[1]+'T'+parts[4]+':'+parts[5]+':00';
  if (new Date(iso+'Z').toISOString()!==iso+'.000Z') throw Error('Invalid publication time');
  return iso;
}

function parseQueue(entry,queue) {
  const list=entry.queues?.[queue];
  if (!Array.isArray(list)) throw Error('Missing subqueue');
  const outages=list.map(({from,to,shutdownHours,status})=>{
    if (status!==1 || !/^\d\d:(00|30)$/.test(from) || !/^\d\d:(00|30)$/.test(to) ||
        shutdownHours?.replace(/\s/g,'')!==from+'-'+to || from===to) throw Error('Invalid interval');
    return {start:from,end:to==='00:00'?'24:00':to};
  });
  groupDay(outages);
  return outages;
}

export async function collectPrykarpattia({dates,fetcher}) {
  const responses=[];
  for (let i=0;i<groups.length;i+=3) {
    const batch=await Promise.all(groups.slice(i,i+3).map(async queue=>{
      const data=JSON.parse(await readText(await fetcher(endpoint+queue),65536));
      if (!Array.isArray(data) || data.some(day=>!/^\d\d\.\d\d\.\d{4}$/.test(day?.eventDate)))
        throw Error('Unexpected Prykarpattia response');
      return data;
    }));
    responses.push(...batch);
  }
  return dates.flatMap(date=>{
    const base={operator:'prykarpattia',date,sourceUrl:prykarpattiaSource,sourceKind:'official'};
    const unknown=reason=>groups.map(queue=>({...base,queue,kind:'unknown',reason}));
    const label=date.split('-').reverse().join('.');
    const days=responses.map(data=>data.filter(day=>day.eventDate===label));
    // An empty response means unpublished. Only a dated, explicit [] for a
    // particular queue confirms no scheduled outages on that day.
    if (days.every(entries=>!entries.length)) return unknown('not_published');
    if (days.some(entries=>entries.length!==1)) return unknown('invalid_data');
    const {createdAt,scheduleApprovedSince}=days[0][0];
    try {
      parseStamp(createdAt);
      const publishedAtLocal=parseStamp(scheduleApprovedSince);
      return groups.map((queue,i)=>{
        const entry=days[i][0];
        if (entry.createdAt!==createdAt || entry.scheduleApprovedSince!==scheduleApprovedSince)
          throw Error('Mixed Prykarpattia revisions');
        return {...base,queue,kind:'schedule',publishedAtLocal,outages:parseQueue(entry,queue)};
      });
    } catch { return unknown('invalid_data'); }
  });
}
