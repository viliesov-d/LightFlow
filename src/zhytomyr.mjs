import { readText } from './source-text.mjs';
import { options } from './address-response.mjs';
import { groups } from './kirovohrad.mjs';

export const zhytomyrSource='https://www.ztoe.com.ua/unhooking-search.php';
export const readPage=response=>readText(response,4*1024*1024,'windows-1251');

export async function publicForm(fetcher,rem,city='0',street='0') {
  const form={rem_id:rem,naspunkt_id:city,vulica_id:street};
  // The default street view contains only ten rows. Request the form's
  // "показати ще" view, and refuse to treat a partial page as a directory.
  if (street!=='0') form.all='1';
  const html=await readPage(await fetcher(zhytomyrSource,{
    ...options(),method:'POST',headers:{Referer:zhytomyrSource},body:new URLSearchParams(form)
  }));
  if (street!=='0' && /<input\b[^>]*name="all"/i.test(html)) throw Error('Incomplete house list');
  return html;
}

function text(html) {
  return html.replace(/<[^>]*>|&nbsp;|&#160;/gi,' ').replace(/&#0*39;|&apos;/gi,"'")
    .replace(/&quot;/gi,'"').replace(/&amp;/gi,'&').replace(/\s+/g,' ').trim();
}

export function menu(html,name) {
  const select=html.match(new RegExp('<select\\b[^>]*name="'+name+'"[^>]*>([\\s\\S]*?)</select>','i'))?.[1];
  if (!select) throw Error('Missing '+name+' menu');
  const entries=[];
  for (const [,attrs,value] of select.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
    const id=attrs.match(/\bvalue="([1-9]\d{0,9})"/i)?.[1];
    if (id) entries.push({id,name:text(value),selected:/\bselected\b/i.test(attrs)});
  }
  return entries;
}

const rows=html=>html.match(/<tr\b[^>]*>[\s\S]*?<\/tr>/gi)??[];
const cells=row=>row.match(/<td\b[^>]*>[\s\S]*?<\/td>/gi)??[];

// The operator lists businesses on separate lines, sometimes at the same
// building and on a different subqueue. Only household rows are relevant.
export function* householdRows(html) {
  for (const row of rows(html.replace(/<!--[\s\S]*?-->/g,''))) {
    if (!row.includes('побутові споживачі')) continue;
    const fields=cells(row).map(text);
    const [area,place,street,numbers,group,half,kind]=fields;
    const queue=group+'.'+half;
    if (fields.length===7 && kind==='побутові споживачі' && groups.includes(queue))
      yield {area,place,street,numbers,queue};
  }
}

const time=i=>String(Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00');
const header=Array.from({length:48},(_,i)=>time(i)+'-'+time(i+1)).join(' ');

function decodeRow(row) {
  const td=cells(row);
  const first=td.findIndex(c=>/pidcherga_id=\d+/.test(c));
  if (first<0 || td.length!==first+50 || text(td[first+1])) return null;
  const outages=[];
  for (let i=0;i<48;i++) {
    const color=td[first+2+i].match(/^<td\b[^>]*\bbackground:\s*(#[\da-f]{6})(?=[";\s])/i)?.[1]?.toLowerCase();
    if (color==='#ffffff') continue;
    if (color!=='#ff3333') return null;
    const start=time(i),end=time(i+1);
    if (outages.at(-1)?.end===start) outages.at(-1).end=end;
    else outages.push({start,end});
  }
  return outages;
}

export function parseZhytomyr(html,dates) {
  const result=[];
  for (const [table] of html.replace(/<!--[\s\S]*?-->/g,'').matchAll(/<table\b[^>]*>[\s\S]*?<\/table>/gi)) {
    if (!table.includes('Підчерга')) continue;
    const [title,times,...body]=rows(table);
    const date=text(title??'').match(/^Черга Підчерга (\d{2}\.\d{2}\.\d{4})$/)?.[1].split('.').reverse().join('-');
    if (!dates.includes(date)) continue;
    const validHours=text(times??'').replace(/[–—]/g,'-')===header;
    const byQueue=new Map();
    for (const row of body) {
      const queue=text(row).match(/^(?:[1-6] )?([1-6]\.[12])$/)?.[1];
      if (queue) byQueue.set(queue,validHours && !byQueue.has(queue) ? decodeRow(row) : null);
    }
    for (const queue of groups) {
      const item={date,queue,operator:'zhytomyr',sourceUrl:zhytomyrSource,sourceKind:'official_table'};
      const outages=byQueue.get(queue);
      result.push(outages ? {...item,kind:'schedule',outages} : {...item,kind:'unknown'});
    }
  }
  return result;
}

export async function collectZhytomyr({dates,fetcher}) {
  return parseZhytomyr(await readPage(await fetcher(zhytomyrSource)),dates);
}
