import { channelPosts } from './telegram.mjs';
import { parseQueueIntervals, targetDateFromTitle } from './cherkasy.mjs';
import { groups } from './kirovohrad.mjs';
import { readText } from './source-text.mjs';

export const kharkivSource='https://t.me/s/kharkivenergy';

function parseRows(text) {
  const lines=text.split('\n');
  const header=lines.findIndex(line=>/^Години відсутності електропостачання/iu.test(line));
  if (header<0) throw Error('Missing Kharkiv schedule');
  const rows=new Map();
  for (const line of lines.slice(header+1)) {
    if (/^(Перелік адрес|➡|⚠|ДЛЯ ПРОМИСЛОВОСТІ)/iu.test(line)) break;
    const queue=line.match(/^([1-6]\.[12])\s+/)?.[1];
    if (!queue || rows.has(queue)) throw Error('Unexpected Kharkiv row');
    const outages=/^[1-6]\.[12] не вимикається$/iu.test(line) ? []
      : parseQueueIntervals(line.replaceAll(';',','),{queue,allowMidnightEnd:true});
    rows.set(queue,outages);
  }
  if (rows.size!==groups.length) throw Error('Incomplete Kharkiv publication');
  return rows;
}

export async function collectKharkiv({dates,at=new Date(),fetcher}) {
  const html=await readText(await fetcher(kharkivSource),768*1024);
  const posts=[...channelPosts(html,'kharkivenergy',at)];
  if (!posts.length) throw Error('Kharkiv channel unavailable');
  const latest=new Map();
  for (const post of posts) {
    const headline=post.text.split('\n')[0];
    if (!/графік[иіа]? погодинних відключень|ГПВ/iu.test(headline)) continue;
    const label=headline.match(/(?:^|[,\s])(\d{1,2} [а-яіїєґ]+)(?=,|\s|$)/iu)?.[1];
    if (!label) continue;
    const date=targetDateFromTitle('на '+label,post.publishedAtLocal);
    if (!dates.includes(date) || Math.abs(post.millis-Date.parse(date+'T12:00:00Z'))>48*3600000) continue;
    const previous=latest.get(date);
    if (!previous || post.millis>previous.millis ||
        (post.millis===previous.millis && Number(post.post.split('/')[1])>Number(previous.post.split('/')[1])))
      latest.set(date,post);
  }
  return dates.flatMap(date=>{
    const post=latest.get(date);
    const base={operator:'kharkiv',date,sourceKind:'official_telegram',
      sourceUrl:post?'https://t.me/'+post.post:kharkivSource,publishedAtLocal:post?.publishedAtLocal};
    if (!post) return groups.map(queue=>({...base,queue,kind:'unknown',reason:'not_published'}));
    // Select the revision before parsing so a broken correction supersedes an older timetable.
    try {
      const rows=parseRows(post.text);
      return groups.map(queue=>({...base,queue,kind:'schedule',outages:rows.get(queue)}));
    } catch { return groups.map(queue=>({...base,queue,kind:'unknown',reason:'invalid_data'})); }
  });
}
