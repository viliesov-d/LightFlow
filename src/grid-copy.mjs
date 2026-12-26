import { readText } from './source-text.mjs';
import { groups } from './kirovohrad.mjs';
import { copyTime } from './outage-copy.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { decodeDtek } from './dtek.mjs';

export async function readGridCopy(fetcher,at,dates,id,region,sourceUrl) {
  const copy=JSON.parse(await readText(await fetcher('https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/'+id+'.json'),256*1024));
  const checkedAt=copyTime(copy,id,region,at);
  const {fact,preset}=copy;
  if (!checkedAt || copy.attention!=null || !Number.isSafeInteger(fact?.today) || fact.today%60 ||
      !fact.data || typeof fact.data!=='object' || Array.isArray(fact.data) ||
      !groups.every(q=>preset?.sch_names?.['GPV'+q]==='Черга '+q)) throw Error('Unverified grid copy');
  const today=kyivClock(new Date(fact.today*1000));
  if (today.date!==dates[0] || today.minutes!==0) throw Error('Wrong grid copy day');
  const days=new Map();
  for (const [epoch,table] of Object.entries(fact.data)) {
    if (!/^\d{10}$/.test(epoch) || Number(epoch)%60) throw Error('Invalid grid copy midnight');
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes || !dates.includes(date) || days.has(date) || !table || Object.keys(table).length!==12)
      throw Error('Invalid grid copy day');
    const rows=groups.map(queue=>decodeDtek(table['GPV'+queue]));
    if (rows.includes(null)) throw Error('Incomplete grid copy');
    days.set(date,rows);
  }
  // A fully pending day is omitted from fact.data. Never infer supply from preset.
  return dates.flatMap(date=>groups.map((queue,i)=>({
    operator:id,queue,date,checkedAt,sourceKind:'outage_data_ua',sourceUrl,
    ...(days.has(date)?{kind:'schedule',outages:days.get(date)[i]}:{kind:'unknown',reason:'not_published'})
  })));
}
