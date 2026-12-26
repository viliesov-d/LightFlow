import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';

export const chernivtsiSource='https://oblenergo.cv.ua/shutdowns/';
export const chernivtsiGroups=Array.from({length:12},(_,i)=>String(i+1));

function decode(cells) {
  if (!/^(?:<u>з<\/u>|<o>в<\/o>|<s>мз<\/s>){48}$/.test(cells)) return null;
  const outages=[],possible=[];
  let index=0;
  for (const [,tag] of cells.matchAll(/<([uos])>/g)) {
    const start=clockOf(index*30),end=clockOf(++index*30);
    if (tag==='u') continue;
    const list=tag==='o' ? outages : possible;
    if (list.at(-1)?.end===start) list.at(-1).end=end;
    else list.push({start,end});
  }
  return {kind:'schedule',outages,possible};
}

export async function collectChernivtsi({dates,fetcher}) {
  const html=(await readText(await fetcher(chernivtsiSource),256*1024)).replace(/<!--[\s\S]*?-->/g,'');
  const tables=html.split(/<div id="gsv"[^>]*>/).slice(1);
  if (!tables.length) throw Error('No timetable');
  return dates.flatMap(date=>{
    const day=date.split('-').reverse().join('.');
    const matches=tables.filter(t=>t.match(/^\s*<ul>\s*<p>([\d.]+)\s*<\/p>/)?.[1]===day);
    if (!matches.length) return [];
    const rows=new Map();
    if (matches.length===1) {
      const table=matches[0];
      const labels=[...table.matchAll(/<li id="grp(\d+)" data-id="\1">Група<b>\1<\/b><\/li>/g)];
      const hours=[...table.split('<div id="inf',1)[0].matchAll(/<u><b>(\d\d)<em>:00<\/em><\/b>(?:<b>00<em>:00<\/em><\/b>)?<u>\1<em>:30<\/em><\/u><\/u>/g)];
      if (labels.length===12 && labels.every((m,i)=>m[1]===chernivtsiGroups[i]) &&
          hours.length===24 && hours.every((m,i)=>Number(m[1])===i)) {
        for (const [,queue,cells] of table.matchAll(/<div id="inf(\d+)" data-id="\1">([\s\S]*?)<\/div>/g)) {
          rows.set(queue,rows.has(queue) ? null : decode(cells));
        }
      }
    }
    return chernivtsiGroups.map(queue=>({
      operator:'chernivtsi',date,queue,sourceUrl:chernivtsiSource,sourceKind:'official_table',
      ...rows.get(queue)??{kind:'unknown'}
    }));
  });
}
