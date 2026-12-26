import { readGridCopy } from './grid-copy.mjs';
import { readText } from './source-text.mjs';
import { groupDay } from './periods.mjs';
import { groups } from './kirovohrad.mjs';

export const rivneSource='https://www.roe.vsei.ua/disconnections';
export const varashCity='UA56020030010034121';
export const rivneBackup='https://github.com/uapowerguardkit/outage-data-ua/blob/main/data/rivne.json';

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

export async function collectRivne({dates,fetcher,at=new Date()}) {
  let html;
  try {
    html=await readText(await fetcher(rivneSource,{signal:AbortSignal.timeout(20000)}),512*1024);
    if (!html.includes('Підчерга') && !html.includes('Графік погодинних відключень'))
      throw Error('Rivne schedule page unavailable');
  } catch (error) {
    try { return await readGridCopy(fetcher,at,dates,'rivne','Рівненська область',rivneBackup); }
    catch { throw error; }
  }
  return parseTable(html,dates);
}
