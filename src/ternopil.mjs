import { groups } from './kirovohrad.mjs';
import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';

export const ternopilSource='https://poweron.toe.com.ua/';
// Public settlement or street selections from the operator's form. Each
// selection returns at most two groups. No house or account is submitted.
const selections=[
  ['136','1.1','2.1'],             // Бережани
  ['514','6.2','3.2'],             // Зборів
  ['21525','3.1'],                 // Козова
  ['21876','6.1','5.1'],           // Підволочиськ
  ['1032/9982','4.1','1.2'],       // Тернопіль, Микулинецька
  ['1032/9996','4.2','3.2'],       // Бродівська
  ['1032/10124','4.1','2.2'],      // Лесі Українки
  ['1032/42036','3.2','5.2']       // просп. Злуки
];
export const ternopilRequests=selections.length;

function decode(times) {
  if (!times || Object.keys(times).length!==48) return null;
  const outages=[],switching=[];
  for (let i=0;i<48;i++) {
    const start=clockOf(i*30),end=clockOf((i+1)*30),value=times[start];
    if (value==='0') continue;
    if (value!=='1' && value!=='10') return null;
    const spans=value==='1'?outages:switching;
    if (spans.at(-1)?.end===start) spans.at(-1).end=end;
    else spans.push({start,end});
  }
  return {kind:'schedule',outages,switching};
}

export async function collectTernopil({dates,fetcher}) {
  const yesterday=new Date(Date.parse(dates[0])-86400000).toISOString().slice(0,10);
  const days=new Map();
  for (const [place,...queues] of selections) {
    const params=new URLSearchParams({before:dates[1]+'T00:00:00+00:00',after:yesterday+'T12:00:00+00:00'});
    for (const q of queues) params.append('group[]',q);
    params.set('time',place.replace('/',''));
    const response=await fetcher('https://api-poweron.toe.com.ua/api/a_gpv_g?'+params,
      {headers:{'X-debug-key':btoa(place)}});
    const feed=JSON.parse(await readText(response,65536));
    const entries=feed['hydra:member']??[];
    if (!Object.hasOwn(feed,'hydra:member') || !Array.isArray(entries) || entries.length!==feed['hydra:totalItems'] || entries.length>2)
      throw Error('Incomplete Ternopil response');
    const seen=new Set();
    for (const item of entries) {
      const date=item.dateGraph?.slice(0,10);
      if (!dates.includes(date) || item.dateGraph!==date+'T00:00:00Z' || seen.has(date) ||
          !Number.isSafeInteger(item.id) || !Number.isFinite(Date.parse(item.dateCreate)))
        throw Error('Invalid Ternopil publication');
      seen.add(date);
      if (!days.has(date)) days.set(date,{id:item.id,stamp:item.dateCreate,rows:new Map()});
      const day=days.get(date);
      if (day.id!==item.id || day.stamp!==item.dateCreate) day.conflict=true;
      for (const q of queues) {
        const row=decode(item.dataJson?.[q]?.times);
        if (day.rows.has(q) && JSON.stringify(day.rows.get(q))!==JSON.stringify(row)) day.conflict=true;
        day.rows.set(q,row);
      }
    }
  }
  return [...days].flatMap(([date,day])=>groups.map(queue=>({
    operator:'ternopil',queue,date,sourceUrl:ternopilSource,sourceKind:'official_form',
    ...(!day.conflict && day.rows.get(queue) || {kind:'unknown'})
  })));
}
