import { kyivClock } from './kyiv-clock.mjs';
import { readText } from './source-text.mjs';
import { reply, missing, unavailable, invalid, label, options } from './address-response.mjs';

export function dtekAdapter({id,source,region,queues,capital,field,cities,asOf,localOnly=false}) {
  const network={id,source,queues,capital,field,cities,asOf,menuKey:'address-menu:'+id+':v1'};
  return {
    queues,regions:[region],links:[source],
    directory:{asOf,remote:true,localOnly,
      places:Object.fromEntries(Object.keys(cities).map(code=>[code,{hasStreets:true}]))},
    collect:opt=>collectDtek(opt,network),
    addressLookup:(...args)=>lookupDtek(network,...args)
  };
}

const time=slot=>String(Math.floor(slot/2)).padStart(2,'0')+(slot%2?':30':':00');
const halves={yes:[0,0],no:[1,1],first:[1,0],second:[0,1]};

// Only the fact table is dated. The recurring preset also contains unrelated
// networks, possible restrictions and groups with no daily timetable.
export function decodeDtek(hours) {
  if (!hours || Object.keys(hours).length!==24) return null;
  const outages=[];
  for (let i=0;i<24;i++) {
    const code=hours[i+1];
    if (typeof code!=='string' || !Object.hasOwn(halves,code)) return null;
    for (const [half,off] of halves[code].entries()) {
      if (!off) continue;
      const slot=2*i+half,start=time(slot),end=time(slot+1);
      if (outages.at(-1)?.end===start) outages.at(-1).end=end;
      else outages.push({start,end});
    }
  }
  return outages;
}

export function dtekMenu(html) {
  const match=html.match(/\bDisconSchedule\.streets\s*=\s*(\{[^\r\n<]+\})/);
  if (!match) throw Error('Street menu unavailable');
  return JSON.parse(match[1]);
}

// Reuse the public street names from a successful schedule fetch. Keep no
// form credentials, house data, search history or user-specific requests.
async function refreshMenu(kv,html,{menuKey,capital}) {
  if (await kv.get(menuKey+':fresh')) return;
  const menu=dtekMenu(html);
  if (!Array.isArray(menu[capital]) || !menu[capital].length) return;
  const entries=Object.entries(menu).filter(([,names])=>Array.isArray(names) && names.every(n=>typeof n==='string'));
  await kv.put(menuKey,JSON.stringify(Object.fromEntries(entries)),{expirationTtl:86400});
  await kv.put(menuKey+':fresh','1',{expirationTtl:21600});
}

async function collectDtek({dates,fetcher,kv},network) {
  const {id,source,queues}=network;
  const html=await readText(await fetcher(source));
  if (/DisconSchedule\.showTableFact\s*=\s*false/.test(html)) return [];
  const fact=html.match(/\bDisconSchedule\.fact\s*=\s*(\{[^\r\n<]+\})\s*;?\s*(?:<\/script>|$)/m);
  if (!fact) throw Error('Missing daily table');
  const {data}=JSON.parse(fact[1]);
  const rows=[];
  for (const [epoch,day] of Object.entries(data)) {
    if (!/^\d{10}$/.test(epoch)) continue;
    const {date,minutes}=kyivClock(new Date(Number(epoch)*1000));
    if (minutes!==0 || !dates.includes(date)) continue;
    for (const queue of queues) {
      const outages=decodeDtek(day?.['GPV'+queue]);
      const row={operator:id,date,queue,sourceUrl:source,sourceKind:'official_table'};
      rows.push(outages ? {...row,kind:'schedule',outages} : {...row,kind:'unknown'});
    }
  }
  if (kv && rows.some(r=>r.kind==='schedule')) {
    try { await refreshMenu(kv,html,network); }
    catch { console.warn('DTEK street menu refresh unavailable'); }
  }
  return rows;
}

// Exactly the street selected in the public menu is sent to the form.
// Its temporary session and form token never leave these two requests.
async function streetHouses(page,html,city,street,fetcher,network) {
  const {source,field}=network;
  const token=html.match(/name="csrf-token" content="([^"]+)"/)?.[1]
    ?? html.match(new RegExp('name="'+field+'" value="([^"]+)"'))?.[1];
  if (!token) throw Error('Form unavailable');
  const body=new URLSearchParams({method:'getHomeNum'});
  Object.entries({[field]:token,city,street,house:'',apartment:''}).forEach(([key,value],i)=>{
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

async function lookupDtek(network,request,id,date,fetcher,kv) {
  const {cities,asOf,source,menuKey}=network;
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
  const streetList=names=>reply({id,operator:network.id,asOf,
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
      const page=await fetcher(source,options());
      const html=await readText(page);
      const names=dtekMenu(html)[city]?.filter(label);
      if (!names?.length) return missing();
      if (!post) return streetList(names);
      if (!names.includes(streetId)) return missing();
      const houses=await streetHouses(page,html,city,streetId,fetcher,network);
      return houses.length ? reply({houses}) : missing();
    } catch (error) {
      if (/HTTP [34]|TimeoutError/.test(String(error)) || attempt) return unavailable();
      await new Promise(resolve=>setTimeout(resolve,300));
    }
  }
}
