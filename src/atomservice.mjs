import { groups } from './kirovohrad.mjs';
import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';

export const atomSource='https://info.dpem.mk.ua/off_graf.html';

function check(ok) {
  if (!ok) throw Error('Unexpected Atomservice timetable');
}

// The page stores a flat array in DOM order. Verify both axes and the legend
// before interpreting any cell, including an apparently empty day.
function validateLayout(html) {
  const table=html.match(/<table id="dataTable_ch">([\s\S]*?)<\/table>/)?.[1];
  check(table && html.includes('ДПЕМ ПрАТ «Атомсервіс»'));
  const [header,...rows]=table.split('</tr>');
  const times=[...header.matchAll(/<td>(\d\d:\d\d)<br>(\d\d:\d\d)<\/td>/g)];
  check(times.length===48 && times.every(([,a,b],i)=>a===clockOf(i*30) && b===clockOf((i+1)%48*30)));
  check(rows.length===13 && !rows.pop().trim());
  rows.forEach((row,i)=>{
    const label=groups[i].replace('.1','-І').replace('.2','-ІІ');
    check(row.includes("<div class='big'>"+label+'</div>'));
    const cells=[...row.matchAll(/class='color-cell_new' data-cell-index='(\d+)'/g)];
    check(cells.length===48 && cells.every(([,n],j)=>Number(n)===48*i+j));
  });
  const legend=['Застосовується перемикання','Відсутнє електропостачання','Застосовується перемикання','Можливе відключення'];
  check(legend.every((text,i)=>html.includes("chergi/table/img/"+(i+1)+".png');\"></span> "+text)));
}

function decode(cells) {
  const result={outages:[],switching:[],possible:[]};
  const keys=[null,'switching','outages','switching','possible'];
  for (let i=0;i<48;i++) {
    const key=keys[cells[i]];
    if (!key) continue;
    const spans=result[key],start=clockOf(30*i),end=clockOf(30*(i+1));
    if (spans.at(-1)?.end===start) spans.at(-1).end=end;
    else spans.push({start,end});
  }
  return result;
}

export async function collectAtomservice({dates,fetcher}) {
  const html=await readText(await fetcher(atomSource));
  validateLayout(html);
  // The archive also contains months of old schedules. Never use its first
  // entry as today's schedule or treat an absent day as 24 hours of supply.
  const matches=[...html.matchAll(/^\s*records = (\[\{[^\r\n]+\}\]);\s*$/gm)];
  check(matches.length===1);
  const archive=[];
  for (const [entry] of matches[0][1].matchAll(/\{[^{}]+\}/g)) {
    if (dates.some(date=>entry.includes('"'+date+'"'))) archive.push(JSON.parse(entry));
  }
  check(archive.some(r=>dates.includes(r.date)));
  return dates.flatMap(date=>{
    const days=archive.filter(r=>r.date===date);
    const data=days[0]?.data;
    const valid=days.length===1 && Array.isArray(data) && data.length===576 &&
      data.every(cell=>typeof cell==='string' && /^[0-4]$/.test(cell));
    return groups.map((queue,i)=>{
      const base={operator:'atomservice',date,queue,sourceUrl:atomSource,sourceKind:'official'};
      if (!valid) return {...base,kind:'unknown',reason:days.length?'invalid_data':'not_published'};
      return {...base,kind:'schedule',...decode(data.slice(48*i,48*(i+1)))};
    });
  });
}
