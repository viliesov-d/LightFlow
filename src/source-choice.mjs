import { FRESH_FOR_MS, kyivClock } from './kyiv-clock.mjs';
import { svitlyachokLifetime } from './chernivtsi.mjs';
import { groupDay, minuteOf } from './periods.mjs';
import { trustedSource } from './operators.mjs';
import { budeSource, gpvSource } from './vinnytsia.mjs';

const names=new Map([['gpv','ГПВ-UA'],['bude','Буде світло'],['svitlyachok','Світлячок'],
  ['outage_data_ua','outage-data-ua'],['yasno','YASNO']]);

function variant(op,row,date,queue,at) {
  if (row.kind!=='schedule' || row.operator!==op.id || row.queue!==queue || row.date!==date) return;
  const gpv=op.id==='vinnytsia' && row.sourceKind==='gpv' && row.sourceUrl===gpvSource;
  if (row.sourceKind==='gpv' && !gpv) return;
  if (row.sourceKind==='bude' && (op.id!=='vinnytsia' || row.sourceUrl!==budeSource)) return;
  if (!gpv && !trustedSource(op,row.sourceUrl)) return;
  const official=/^official(?:_|$)/.test(row.sourceKind);
  const name=official ? op.name : names.get(row.sourceKind);
  if (!name || (official && op.links.slice(1).includes(row.sourceUrl)) ||
    (!official && !gpv && op.links[1]!==row.sourceUrl)) return;
  const time=Date.parse(row.checkedAt);
  if (!Number.isFinite(time) || time>+at) return;
  const until=time+(row.sourceKind==='svitlyachok'?svitlyachokLifetime:FRESH_FOR_MS);
  const stale=row.stale || +at>=until;
  const clock=kyivClock(at);
  if (stale && date!==clock.date) return;
  let periods;
  try { periods=groupDay(row.outages,row.switching,row.possible,row.unconfirmed); }
  catch { return; }
  const state=date!==clock.date?'future_schedule':periods.findLast(p=>minuteOf(p.start)<=clock.minutes).state;
  return {name,official,sourceUrl:row.sourceUrl,checkedAt:row.checkedAt,sourceKind:row.sourceKind,
    expiresAt:stale?null:new Date(until).toISOString(),stale:!!stale,state,periods,outages:row.outages};
}

export function chooseSources(op,rows,date,queue,at) {
  const options=rows.map(row=>variant(op,row,date,queue,at)).filter(Boolean)
    .sort((a,b)=>a.stale-b.stale || Number(b.official)-Number(a.official) || Date.parse(b.checkedAt)-Date.parse(a.checkedAt));
  const unique=options.filter((v,i)=>options.findIndex(o=>o.sourceUrl===v.sourceUrl)===i);
  const fresh=unique.filter(v=>!v.stale);
  const pool=fresh.length?fresh:unique;
  if (!pool.length) return null;
  const groups=new Map();
  for (const v of pool) {
    const key=JSON.stringify(v.periods);
    if (!groups.has(key)) groups.set(key,{...v,refs:[]});
    const group=groups.get(key);
    group.refs.push({url:v.sourceUrl,name:v.name,checkedAt:v.checkedAt});
    if (!group.official && !group.stale && v.expiresAt<group.expiresAt) {
      group.checkedAt=v.checkedAt;
      group.expiresAt=v.expiresAt;
    }
  }
  const choices=[...groups.values()];
  for (const v of choices) {
    v.trust=v.stale?'stale':v.official?'official':choices.length>1?'conflict':v.refs.length>1?'matched':'single';
  }
  return {choices,expiresAt:fresh.map(v=>v.expiresAt).sort()[0]??null};
}

export function scheduleSources(op,copies,record,date,queue,at) {
  if (op.id==='vinnytsia' && copies) {
    const rows=copies.filter(c=>Array.isArray(c.queues?.[queue])).map(c=>({
      operator:op.id,date,queue,kind:'schedule',sourceKind:c.sourceKind,sourceUrl:c.sourceUrl,
      checkedAt:c.checkedAt,stale:c.stale,outages:c.queues[queue]
    }));
    return chooseSources(op,rows,date,queue,at);
  }
  return record ? chooseSources(op,[record],date,queue,at) : null;
}
