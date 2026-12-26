import { groups } from './kirovohrad.mjs';
import { groupDay } from './periods.mjs';
import { readText } from './source-text.mjs';

export const khmelnytskyiSource='https://hoe.com.ua/page/pogodinni-vidkljuchennja';

function intervals(value) {
  if (value==='вимкнень немає') return [];
  const outages=[];
  for (const span of value.split(/\s*[,;]\s*/)) {
    const match=span.match(/^(\d\d:\d\d)\s*-\s*(\d\d:\d\d)$/);
    if (!match) return null;
    outages.push({start:match[1],end:match[2]});
  }
  try { groupDay(outages); return outages; }
  catch { return null; }
}

export async function collectKhmelnytskyi({dates,fetcher}) {
  const html=await readText(await fetcher(khmelnytskyiSource));
  const post=html.match(/<div class="post">([\s\S]*?)<\/div>/)?.[1];
  if (!post) throw Error('No timetable');
  // The page also carries older bulletins. Never borrow an omitted row from one.
  const sections=post.replace(/<!--[\s\S]*?-->/g,'').split(/<hr\b[^>]*>/i).map(section=>
    section.replace(/<br\s*\/?>|<\/p>/gi,'\n').replace(/<[^>]*>/g,'')
      .replace(/&nbsp;|&#160;/g,' ').replace(/&[nm]dash;|[–—]/g,'-')
      .split('\n').map(s=>s.replace(/\s+/g,' ').trim()).filter(Boolean));
  return dates.flatMap(date=>{
    const day=date.split('-').reverse().join('.');
    const matches=sections.filter(([heading])=>heading?.includes(day+' р. на Хмельниччині'));
    if (!matches.length) return [];
    const [heading,title,...lines]=matches[0];
    const entries=new Map();
    if (matches.length===1 && heading.endsWith('на Хмельниччині будуть застосовані графіки погодинних відключень (ГПВ).') &&
        title==='Години відсутності електроенергії:') {
      for (const line of lines) {
        if (line.startsWith('Зверніть увагу, це прогноз відключень.')) continue;
        const match=line.match(/^Підчерга ([1-6]\.[12]) - (.+?)\.?$/);
        if (!match) { entries.clear(); break; }
        const [,queue,value]=match;
        entries.set(queue,entries.has(queue) ? null : intervals(value));
      }
    }
    return groups.map(queue=>{
      const row={operator:'khmelnytskyi',queue,date,sourceUrl:khmelnytskyiSource,sourceKind:'official_notice'};
      const outages=entries.get(queue);
      return outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'};
    });
  });
}
