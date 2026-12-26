import { groups } from './kirovohrad.mjs';
import { clockOf } from './periods.mjs';
import { readText } from './source-text.mjs';
import { boundedBytes, decodePng, sha256 } from './schedule-png.mjs';
import { volynGrid } from './volyn-grid.mjs';
import { zakarpattiaGrid } from './zakarpattia-grid.mjs';

const formats={
  volyn:{origin:'https://api-voe-poweron.inneti.net',width:1750,height:2250,read:volynGrid},
  zakarpattia:{origin:'https://api-outage-zakarpat-energy.inneti.net',width:2020,height:530,read:zakarpattiaGrid}
};
const keys=['pw_gpv_image_today','pw_gpv_image_tomorrow'];

export function outageIntervals(slots) {
  const outages=[];
  for (const [i,state] of slots.entries()) {
    if (state==='on') continue;
    const start=clockOf(i*30),end=clockOf((i+1)*30);
    if (outages.at(-1)?.end===start) outages.at(-1).end=end;
    else outages.push({start,end});
  }
  return outages;
}

async function gridFor(bytes,id,date,kv) {
  // The same image is usually published for many cycles. Recheck the file
  // each time but only inflate a changed image. Never reuse it for another date.
  const key='poweron:v1:'+id+':'+date;
  const hash=await sha256(bytes);
  const cached=await kv?.get(key,'json');
  if (cached?.hash===hash) return cached.grid;
  const {width,height,read}=formats[id];
  const grid=await read(await decodePng(bytes,width,height),date);
  await kv?.put(key,JSON.stringify({hash,grid}),{expirationTtl:172800});
  return grid;
}

export async function collectPoweron({id,url},{dates,fetcher,kv}) {
  const {origin}=formats[id];
  const params=new URLSearchParams(keys.map(key=>['option_key[]',key]));
  const index=JSON.parse(await readText(await fetcher(origin+'/api/options?'+params),32768));
  const entries=index['hydra:member'];
  if (!Array.isArray(entries) || entries.length!==index['hydra:totalItems']) throw Error('Invalid image index');
  const rows=[];
  for (const [i,date] of dates.entries()) {
    const matches=entries.filter(row=>row.option_key===keys[i]);
    const base={operator:id,date,sourceUrl:url,sourceKind:'official_table'};
    const reject=(reason,error)=>rows.push(...groups.map(queue=>({...base,queue,kind:'unknown',reason,error})));
    if (matches.length!==1) { reject('invalid_data'); continue; }
    const {value}=matches[0];
    if (value==='') { reject('not_published'); continue; }
    if (typeof value!=='string' || !/^\/media\/\d{4}\/\d{2}\/[a-z0-9_-]+\.png$/i.test(value)) {
      reject('invalid_data');
      continue;
    }
    let bytes;
    try {
      const response=await fetcher(origin+value);
      if (!response.ok || !response.body) throw Error('HTTP '+response.status);
      bytes=await boundedBytes(response.body,2*1024*1024);
    } catch (error) {
      reject('source_unavailable',error);
      continue;
    }
    try {
      const grid=await gridFor(bytes,id,date,kv);
      const day=groups.map(queue=>{
        const slots=grid[queue];
        if (slots.length!==48 || !slots.every(s=>s==='on'||s==='off')) throw Error('Incomplete grid');
        return {...base,queue,kind:'schedule',outages:outageIntervals(slots)};
      });
      rows.push(...day);
    } catch (error) { reject('invalid_data',error); }
  }
  return rows;
}
