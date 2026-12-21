import { groups } from './kirovohrad.mjs';
import { kyivClock } from './kyiv-clock.mjs';
import { minuteOf } from './periods.mjs';
import { readText } from './source-text.mjs';

export const lvivSource='https://poweron.loe.lviv.ua/';
// Read the two public entries in photo-grafic, without fetching the entire archive.
const publications=[{id:238,name:'Today'},{id:256,name:'Tomorrow'}];
const official=(date,queue)=>({operator:'lviv',date,queue,sourceUrl:lvivSource,sourceKind:'official_table'});

function intervals(text) {
  if (text==='Електроенергія є') return [];
  const list=text.match(/^Електроенергії немає (.+)$/)?.[1];
  if (!list) throw Error('Unrecognized Lviv schedule');
  let previousEnd=0;
  return list.split(', ').map(range=>{
    const match=range.match(/^з (\d\d:\d\d) до (\d\d:\d\d)$/);
    if (!match) throw Error('Incomplete Lviv interval');
    const [,start,end]=match;
    const from=minuteOf(start),to=minuteOf(end,{allowEndOfDay:true});
    if (from<previousEnd || from>=to) throw Error('Invalid Lviv interval');
    previousEnd=to;
    return {start,end};
  });
}

function parseDay(item,{id,name},date,clock) {
  // A notice in description takes precedence over the old table on the operator's site.
  if (item.id!==id || item.name!==name || item.menu!=='/api/menus/9' ||
      item.description?.trim() || item.rawHtml!==item.rawMobileHtml) throw Error('Unverified Lviv publication');
  if (item.rawHtml==='' && item.imageUrl==='' && item.slug==='') return [];
  if (!item.imageUrl?.trim()) throw Error('Missing Lviv publication');
  const [title,updated,...rows]=item.rawHtml.split('</p>').map(line=>line.trim());
  const heading='Графік погодинних відключень на '+date.split('-').reverse().join('.');
  if (title!=='<div><p><b>'+heading+'</b>' || rows.pop()!=='</div>' || rows.length!==groups.length)
    throw Error('Incomplete or mismatched Lviv day');
  const stamp=updated.match(/^<p><b>Інформація станом на (\d\d:\d\d) (\d\d)\.(\d\d)\.(\d{4})<\/b>$/);
  if (!stamp) throw Error('Missing Lviv update time');
  const [,time,day,month,year]=stamp;
  const published=year+'-'+month+'-'+day;
  const minutes=minuteOf(time);
  const previous=new Date(date+'T00:00:00Z');
  previous.setUTCDate(previous.getUTCDate()-1);
  if ((published!==date && published!==previous.toISOString().slice(0,10)) || published>clock.date ||
      (published===clock.date && minutes>clock.minutes)) throw Error('Invalid Lviv update time');
  const publishedAtLocal=published+'T'+time+':00';
  return rows.map((line,i)=>{
    const match=line.match(/^<p>Група ([1-6]\.[12])\. (.+)\.$/);
    if (!match || match[1]!==groups[i]) throw Error('Unexpected Lviv group');
    return {...official(date,match[1]),publishedAtLocal,kind:'schedule',outages:intervals(match[2])};
  });
}

export async function collectLviv({dates,fetcher,at=new Date()}) {
  const clock=kyivClock(at);
  const days=await Promise.all(dates.map(async(date,i)=>{
    const entry=publications[i];
    let body;
    try {
      const url='https://api.loe.lviv.ua/api/menu_items/'+entry.id+'?jsonld=1';
      body=await readText(await fetcher(url),64*1024);
    } catch (error) {
      return groups.map(queue=>({date,queue,kind:'unknown',reason:'source_unavailable',error}));
    }
    try { return parseDay(JSON.parse(body),entry,date,clock); }
    catch { return groups.map(queue=>({...official(date,queue),kind:'unknown'})); }
  }));
  return days.flat();
}
