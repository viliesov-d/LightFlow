import { readText } from './source-text.mjs';
import { groupDay } from './periods.mjs';
import { groups } from './kirovohrad.mjs';
import { copyTime } from './outage-copy.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { decodeDtek } from './dtek.mjs';

export const rivneSource='https://www.roe.vsei.ua/disconnections';
export const varashCity='UA56020030010034121';
export const rivneBackup='https://github.com/uapowerguardkit/outage-data-ua/blob/main/data/rivne.json';
const mirror='https://raw.githubusercontent.com/uapowerguardkit/outage-data-ua/main/data/rivne.json';

function cells(row) {
  if (/\b(?:col|row)span\s*=/i.test(row)) throw Error('Merged Rivne cells');
  const values=Array.from(row.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi),([,body])=>
    body.replace(/<[^>]+>|&nbsp;|&#160;/gi,' ').replace(/&[nm]dash;|&#821[12];/gi,'-').replace(/\s+/g,' ').trim());
  if (values.length!==13 || (row.match(/<t[dh]\b/gi)??[]).length!==13) throw Error('Incomplete Rivne row');
  return values;
}

function intervals(value) {
  if (!value) throw Error('Empty Rivne cell');
  const outages=value.replace(/\s*[-–—]\s*/g,'-').split(' ').map(range=>{
    const match=/^(\d{1,2}:(?:00|30))-(\d{1,2}:(?:00|30))$/.exec(range);
    if (!match) throw Error('Unexpected Rivne interval');
    return {start:match[1].padStart(5,'0'),end:match[2].padStart(5,'0')};
  });
  groupDay(outages);
  return outages;
}

function parseTable(html,dates) {
  const tables=Array.from(html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi),
    m=>m[1]).filter(t=>t.includes('Підчерга') && t.includes('Графік погодинних відключень'));
  if (tables.length!==1) throw Error('Missing or ambiguous Rivne schedule');
  const rows=tables[0].match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)??[];
  const header=rows.findIndex(row=>row.includes('Підчерга'));
  if (header<0 || header===rows.length-1) throw Error('Missing Rivne dates');
  const [title,...queues]=cells(rows[header]);
  if (title!=='Підчерга' || !groups.every(q=>queues.includes(q))) throw Error('Invalid Rivne subqueues');
  const days=rows.slice(header+1).map(cells);
  if (days.some(([date])=>!/^\d\d\.\d\d\.\d{4}$/.test(date))) throw Error('Invalid Rivne date');
  return dates.flatMap(date=>{
    const matches=days.filter(([label])=>label===date.split('-').reverse().join('.'));
    const base={operator:'rivne',date,sourceUrl:rivneSource,sourceKind:'official_table'};
    const unknown=reason=>queues.map(queue=>({...base,queue,kind:'unknown',reason}));
    if (!matches.length) return unknown('not_published');
    if (matches.length!==1) return unknown('invalid_data');
    const values=matches[0].slice(1);
    if (values.every(value=>value==='Очікується')) return unknown('not_published');
    try {
      return queues.map((queue,i)=>({...base,queue,kind:'schedule',outages:intervals(values[i])}));
    } catch { return unknown('invalid_data'); }
  });
}

async function readCopy(fetcher,at,dates) {
  const copy=JSON.parse(await readText(await fetcher(mirror),256*1024));
  const checkedAt=copyTime(copy,'rivne','Рівненська область',at);
  const {fact,preset}=copy;
  if (!checkedAt || copy.attention!=null || !Number.isSafeInteger(fact?.today) || fact.today%60 ||
      !fact.data || typeof fact.data!=='object' || Array.isArray(fact.data) ||
      !groups.every(q=>preset?.sch_names?.['GPV'+q]==='Черга '+q)) throw Error('Unverified Rivne copy');
  const today=kyivClock(new Date(fact.today*1000));
  if (today.date!==dates[0] || today.minutes!==0) throw Error('Wrong Rivne copy day');
  const days=new Map();
  for (const [epoch,table] of Object.entries(fact.data)) {
    if (!/^\d{10}$/.test(epoch) || Number(epoch)%60) throw Error('Invalid Rivne midnight');
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes || !dates.includes(date) || days.has(date) || !table || Object.keys(table).length!==12)
      throw Error('Invalid Rivne copy day');
    const rows=groups.map(queue=>decodeDtek(table['GPV'+queue]));
    if (rows.includes(null)) throw Error('Incomplete Rivne copy');
    days.set(date,rows);
  }
  // A fully pending day is omitted from fact.data. Never infer supply from preset.
  return dates.flatMap(date=>groups.map((queue,i)=>({
    operator:'rivne',queue,date,checkedAt,sourceKind:'outage_data_ua',sourceUrl:rivneBackup,
    ...(days.has(date)?{kind:'schedule',outages:days.get(date)[i]}:{kind:'unknown',reason:'not_published'})
  })));
}

export async function collectRivne({dates,fetcher,at=new Date()}) {
  let html;
  try {
    html=await readText(await fetcher(rivneSource,{signal:AbortSignal.timeout(20000)}),512*1024);
    if (!html.includes('Підчерга') && !html.includes('Графік погодинних відключень'))
      throw Error('Rivne schedule page unavailable');
  } catch (error) {
    try { return await readCopy(fetcher,at,dates); }
    catch { throw error; }
  }
  return parseTable(html,dates);
}
