import { catalog } from '../web-data/ukraine.mjs';

const types={M:'м.',C:'с.',X:'с-ще'};
function key(name) {
  return name.normalize('NFC').replace(/['’ʼ]/g,"'").replace(/\s+/g,' ').trim()
    .replace(/^місто /i,'м. ').replace(/^село /i,'с. ').replace(/^(?:селище|смт\.?|сел\.?) /i,'с-ще ');
}

// A name and settlement type must be unique on BOTH sides of the join.
// The returned row retains the spelling used by the operator's live menu.
export function matchPlaces(region,rows) {
  const codes=new Map(),labels=new Map();
  for (const [id,type,name] of JSON.parse(catalog).places) {
    if (!id.startsWith(region)) continue;
    const k=key(types[type]+' '+name);
    codes.set(k,codes.has(k)?null:id);
  }
  for (const row of rows) {
    const k=key(row[0]);
    labels.set(k,labels.has(k)?null:row);
  }
  return Array.from(codes,([k,id])=>[id,labels.get(k)]).filter(([id,row])=>id && row);
}
