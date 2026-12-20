import index from '../web-data/dnipro.json' with {type:'json'};
import { dtekSource, dtekGroups, dtekMenu, menuKey, cekAddresses } from './dnipro.mjs';
import { readText } from './source-text.mjs';

const directory=(cities,remote)=>({
  asOf:index.asOf, remote, localOnly:true,
  places:Object.fromEntries(Object.keys(cities).map(id=>[id,{hasStreets:true}]))
});
export const dtekDirectory=directory(index.dtek,true);
export const cekDirectory=directory(index.cek,false);

const reply=(data,status=200)=>Response.json(data,{status,headers:{
  'Cache-Control':'no-store','X-Robots-Tag':'noindex','X-Content-Type-Options':'nosniff'
}});
const missing=()=>reply({error:'not_found'},404);
const unavailable=()=>reply({error:'address_source_unavailable'},503);
const invalid=()=>reply({error:'invalid_address'},400);
const label=s=>typeof s==='string' && s.trim() && s.length<180 && !/[<>\x00-\x1f]/u.test(s);
const options=()=>({redirect:'manual',signal:AbortSignal.timeout(10000)});

// The public CEK form embeds its current address table. Keep only exact
// subqueues. Some rows refer to a different supplier or an entire queue.
export function cekStreets(html,city) {
  const data=JSON.parse(html.match(/\bconst locations\s*=\s*(\{[^\r\n<]+\})/)[1]);
  const streets=new Map();
  for (const [name,houses] of Object.entries(data[city]??{})) {
    if (!label(name)) continue;
    const entries={};
    for (const [house,value] of Object.entries(houses)) {
      if (!/^\d{1,5}(?:[-/]?[а-яіїєґa-z]|\u002f\d{1,4}[а-яіїєґa-z]?)?$/iu.test(house)) continue;
      const match=/^Черга ([1-6]\.[12](?: та [1-6]\.[12])*)$/.exec(value);
      if (!match) continue;
      for (const q of match[1].split(' та ')) (entries[q]??=[]).push(house.toUpperCase().replace(/-(?=[А-ЯІЇЄҐ])/u,''));
    }
    if (Object.keys(entries).length)
      streets.set(name,Object.fromEntries(Object.entries(entries).map(([q,list])=>[q,list.join(',')])));
  }
  return Object.fromEntries(streets);
}

export async function lookupCek(request,id,date,fetcher) {
  if (request.method!=='GET' || !Object.hasOwn(index.cek,id)) return missing();
  try {
    const streets=cekStreets(await readText(await fetcher(cekAddresses,options())),index.cek[id]);
    return Object.keys(streets).length ? reply({id,operator:'cek',asOf:index.asOf,streets}) : missing();
  } catch { return unavailable(); }
}

// Exactly the street selected in the public menu is sent to the form.
// Its temporary session and form token never leave these two requests.
async function streetHouses(page,html,city,street,fetcher) {
  const token=html.match(/name="csrf-token" content="([^"]+)"/)?.[1]
    ?? html.match(/name="_csrf-dtek-dnem" value="([^"]+)"/)?.[1];
  if (!token) throw Error('Form unavailable');
  const body=new URLSearchParams({method:'getHomeNum'});
  Object.entries({'_csrf-dtek-dnem':token,city,street,house:'',apartment:''}).forEach(([key,value],i)=>{
    body.set('data['+i+'][name]',key);
    body.set('data['+i+'][value]',value);
  });
  const origin=new URL(dtekSource).origin;
  const cookies=page.headers.getSetCookie?.()??page.headers.getAll?.('Set-Cookie')??[];
  const headers={Origin:origin,Referer:dtekSource,'X-Requested-With':'XMLHttpRequest','X-CSRF-Token':token};
  if (cookies.length) headers.Cookie=cookies.map(v=>v.split(';')[0]).join('; ');
  const response=await fetcher(origin+'/ua/ajax',{...options(),method:'POST',headers,body});
  const result=JSON.parse(await readText(response));
  if (result.result!==true || !result.data) throw Error('No house data');
  const houses=[];
  for (const [name,info] of Object.entries(result.data)) {
    const codes=info?.sub_type_reason;
    if (!label(name) || !Array.isArray(codes) || !codes.length) continue;
    const queues=dtekGroups.filter(q=>codes.includes('GPV'+q));
    if (queues.length===codes.length) houses.push([name,name,queues]);
  }
  return houses;
}

export async function lookupDtek(request,id,date,fetcher,kv) {
  const post=request.method==='POST';
  let streetId;
  if (post) {
    const origin=request.headers.get('origin');
    if ((origin && origin!==new URL(request.url).origin) ||
        request.headers.get('content-type')?.split(';')[0]!=='application/json') return invalid();
    try {
      const input=JSON.parse(await readText(new Response(request.body),512));
      if (Object.keys(input).some(k=>!['id','streetId'].includes(k))) return invalid();
      ({id,streetId}=input);
      if (!label(streetId)) return invalid();
    } catch { return invalid(); }
  }
  if (typeof id!=='string' || !Object.hasOwn(index.dtek,id)) return missing();
  const city=index.dtek[id];
  const streetList=names=>reply({id,operator:'dtek-dnipro',asOf:index.asOf,
    streets:Object.fromEntries(names.map(s=>[s,s]))});
  if (!post && kv) {
    try {
      const cached=await kv.get(menuKey,'json');
      const names=cached?.[city]?.filter(label);
      if (names?.length) return streetList(names);
    } catch { /* The live form is still available when the cache is down. */ }
  }

  // A street must still exist on the live form before querying its houses.
  // One retry for a transient connection or server failure, never a 4xx.
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const page=await fetcher(dtekSource,options());
      const html=await readText(page);
      const names=dtekMenu(html)[city]?.filter(label);
      if (!names?.length) return missing();
      if (!post) return streetList(names);
      if (!names.includes(streetId)) return missing();
      const houses=await streetHouses(page,html,city,streetId,fetcher);
      return houses.length ? reply({houses}) : missing();
    } catch (error) {
      if (/HTTP [34]|TimeoutError/.test(String(error)) || attempt) return unavailable();
      await new Promise(resolve=>setTimeout(resolve,300));
    }
  }
}
