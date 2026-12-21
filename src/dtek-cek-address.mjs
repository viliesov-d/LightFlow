import index from '../web-data/dnipro.json' with {type:'json'};
import regions from '../web-data/dtek.json' with {type:'json'};
import { dtekMenu, refreshMenu } from './dtek.mjs';
import { cekAddresses } from './dnipro.mjs';
import { readText } from './source-text.mjs';
import { reply, missing, unavailable, invalid, label, options } from './address-response.mjs';

const directory=(cities,asOf,remote)=>({
  asOf, remote, localOnly:true,
  places:Object.fromEntries(Object.keys(cities).map(id=>[id,{hasStreets:true}]))
});
export const cekDirectory=directory(index.cek,index.asOf,false);

export function dtekAddress(network) {
  const data=network.id==='dtek-dnipro' ? index : regions;
  const asOf=data.asOfByOperator?.[network.id]??data.asOf;
  const cities=data===index ? index.dtek : data[network.id];
  return {
    directory:directory(cities,asOf,true),
    addressLookup:(request,id,date,fetcher,kv)=>lookupDtek(network,cities,asOf,request,id,fetcher,kv)
  };
}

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
async function streetHouses(network,page,html,city,street,fetcher) {
  const {source,csrf}=network;
  const token=html.match(/name="csrf-token" content="([^"]+)"/)?.[1]
    ?? html.match(new RegExp('name="'+csrf+'" value="([^"]+)"'))?.[1];
  if (!token) throw Error('Form unavailable');
  const body=new URLSearchParams({method:'getHomeNum'});
  const fields={[csrf]:token};
  if (network.id!=='dtek-kyiv') fields.city=city;
  Object.entries({...fields,street,house:'',apartment:''}).forEach(([key,value],i)=>{
    body.set('data['+i+'][name]',key);
    body.set('data['+i+'][value]',value);
  });
  const origin=new URL(source).origin;
  const cookies=page.headers.getSetCookie?.()??page.headers.getAll?.('Set-Cookie')??[];
  const headers={Origin:origin,Referer:source,'X-Requested-With':'XMLHttpRequest','X-CSRF-Token':token};
  if (cookies.length) headers.Cookie=cookies.map(v=>v.split(';')[0]).join('; ');
  const response=await fetcher(origin+'/ua/ajax',{...options(),method:'POST',headers,body});
  const result=JSON.parse(await readText(response));
  if (result.result!==true || !result.data) throw Error('No house data');
  const houses=[];
  for (const [name,info] of Object.entries(result.data)) {
    const codes=info?.sub_type_reason;
    if (!label(name) || !Array.isArray(codes) || !codes.length) continue;
    const queues=network.queues.filter(q=>codes.includes('GPV'+q));
    if (queues.length===codes.length) houses.push([name,name,queues]);
  }
  return houses;
}

async function lookupDtek(network,cities,asOf,request,id,fetcher,kv) {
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
  if (typeof id!=='string' || !Object.hasOwn(cities,id)) return missing();
  const city=cities[id];
  // Only expand a settlement already matched to a unique regional ID.
  // Keep the exact spelling used by the form for the house request.
  function streets(menu) {
    const regional=['dtek-kyiv-region','dtek-odesa'].includes(network.id);
    const name=regional && city.match(/^(?:с-ще|смт\.?|сел) (.+)$/)?.[1];
    const labels=name ? ['с-ще '+name,'смт '+name,'смт. '+name,'сел '+name] : [city];
    const byStreet=new Map();
    for (const place of labels) {
      const names=menu?.[place];
      if (!Array.isArray(names)) continue;
      for (const street of names) {
        if (label(street) && !byStreet.has(street)) byStreet.set(street,place);
      }
    }
    return byStreet;
  }
  const streetList=names=>reply({id,operator:network.id,asOf,
    streets:Object.fromEntries([...names.keys()].map(s=>[s,s]))});
  if (!post && kv) {
    try {
      const cached=await kv.get(network.menuKey,'json');
      const names=streets(cached);
      if (names.size) return streetList(names);
    } catch { /* The live form is still available when the cache is down. */ }
  }

  // A street must still exist on the live form before querying its houses.
  // One retry for a transient connection or server failure, never a 4xx.
  for (let attempt=0;attempt<2;attempt++) {
    try {
      const page=await fetcher(network.source,options());
      const html=await readText(page);
      const menu=dtekMenu(html,network);
      const names=streets(menu);
      if (!names.size) return missing();
      if (!post && network.id==='dtek-kyiv-region') await refreshMenu(kv,network,()=>menu);
      if (!post) return streetList(names);
      if (!names.has(streetId)) return missing();
      const houses=await streetHouses(network,page,html,names.get(streetId),streetId,fetcher);
      return houses.length ? reply({houses}) : missing();
    } catch (error) {
      if (/HTTP [34]|TimeoutError/.test(String(error)) || attempt) return unavailable();
      await new Promise(resolve=>setTimeout(resolve,300));
    }
  }
}
