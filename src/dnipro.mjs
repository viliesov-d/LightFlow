import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

export const dtekSource='https://www.dtek-dnem.com.ua/ua/shutdowns';
export const cekSource='https://cek.dp.ua/index.php/cpojivaham/vidkliuchennia.html';
export const cekAddresses='https://cek.dp.ua/index.php/cpojivaham/pobutovi-spozhyvachi/viznachennya-chergy.html';
export const dtekGroups=Array.from({length:18},(_,i)=>(i+1)+'.1');

const months='січня лютого березня квітня травня червня липня серпня вересня жовтня листопада грудня'.split(' ');
function cekDate(date) {
  const [,month,day]=date.split('-');
  return Number(day)+' '+months[Number(month)-1];
}

export function parseCek(html,dates) {
  const text=html.replace(/<!--[\s\S]*?-->|<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi,' ')
    .replace(/<[^>]*>|&nbsp;|&#160;|[\u200b\ufe0f]/gi,' ').replace(/&[nm]dash;|[–—]/g,'-')
    .replace(/\s+/g,' ').toLowerCase();
  // Take only the general daily bulletin. Separate local notices (e.g.
  // Pavlohrad) can use the same queue numbers with different times.
  const header=/(\d{1,2} [а-яіїє]+)(?: (\d{4})(?: року)?)? з 00:00 до 24:00 застосовуватимуться відключення наступних черг\s*:/gu;
  const rows=[];
  for (const match of text.matchAll(header)) {
    const date=dates.find(d=>cekDate(d)===match[1] && (!match[2] || d.startsWith(match[2])));
    if (!date) continue;
    const body=text.slice(match.index+match[0].length,match.index+2000)
      .split(/попереджаємо|📢|шановні|дякуємо/u)[0];
    const blocks=body.split(/(?:🔹\s*)?черга\s+(\d\.\d)\s*:?\s*/u);
    const entries=new Map();
    for (let i=1;i<blocks.length;i+=2) {
      const value=blocks[i+1].trim();
      const spans=[...value.matchAll(/(\d\d:\d\d)\s*-\s*(\d\d:\d\d)/g)];
      const clean=value.replace(/\d\d:\d\d\s*-\s*\d\d:\d\d/g,'').replace(/[\s,;.✔🔹]/gu,'');
      const outages=spans.length && !clean ? spans.map(([,start,end])=>({start,end}))
        : /^без відключень\.?$/.test(value) ? [] : null;
      entries.set(blocks[i],entries.has(blocks[i]) ? null : outages);
    }
    for (const queue of groups) {
      const row={operator:'cek',date,queue,sourceUrl:cekSource,sourceKind:'official_notice'};
      const outages=entries.get(queue);
      rows.push(outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'});
    }
  }
  return rows;
}

export async function collectCek({at,dates,fetcher}) {
  const page=await fetcher(cekSource);
  const serverTime=Date.parse(page.headers.get('Date'));
  if (!Number.isFinite(serverTime) || Math.abs(+at-serverTime)>300000) throw Error('Undated bulletin');
  return parseCek(await readText(page),dates);
}
