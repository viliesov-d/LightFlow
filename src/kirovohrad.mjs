import { kyivClock } from './kyiv-clock.mjs';

export const source='https://kiroe.com.ua/electricity-blackout';
export const groups=['1.1','1.2','2.1','2.2','3.1','3.2','4.1','4.2','5.1','5.2','6.1','6.2'];

export async function readText(response,limit=2*1024*1024) {
  if (!response.ok || !response.body) throw Error('HTTP '+response.status);
  const reader=response.body.getReader(), decoder=new TextDecoder();
  let text='',size=0;
  for (;;) {
    const {done,value}=await reader.read();
    if (done) return text+decoder.decode();
    if ((size+=value.length)>limit) {
      await reader.cancel();
      throw Error('Unexpected response size');
    }
    text+=decoder.decode(value,{stream:true});
  }
}

// Same read-only actions as the public consumer form. Its session never leaves this request.
export async function openForm(fetcher=fetch) {
  const request=(url,options={})=>fetcher(url,{...options,redirect:'manual',signal:AbortSignal.timeout(10000)});
  const page=await request(source);
  const html=await readText(page);
  const token=html.match(/window\.BlackoutConfig\s*=\s*\{[^}]*ajaxToken\s*:\s*["']([^"']+)["']/)?.[1];
  if (!token) throw Error('Public form unavailable');
  const cookies=page.headers.getSetCookie?.()??page.headers.getAll?.('Set-Cookie')??[];
  const headers={Referer:source,Origin:new URL(source).origin,'X-Requested-With':'XMLHttpRequest'};
  if (cookies.length) headers.Cookie=cookies.map(v=>v.split(';')[0]).join('; ');
  return {html,async read(action,params={}) {
    if (!/^(?:actual-gpv-graphs|get-house-queues|(?:city|street|house)\/[0-9]+)$/.test(action)) throw Error('Invalid form action');
    const response=await request(source+'/'+action+'?t='+Date.now(),{
      method:'POST',headers,body:new URLSearchParams({ajax:'1',token,...params})
    });
    const json=JSON.parse(await readText(response));
    if (json?.success!==true || !json.data) throw Error('Incomplete form data');
    return {data:json.data,serverTime:Date.parse(response.headers.get('date'))};
  }};
}

const halfHour=i=>String(Math.floor(i/2)).padStart(2,'0')+':'+(i%2?'30':'00');

// The operator displays code 10 as its paired half-hour's state. If both
// halves are transitional or a cell is unavailable, no exact interval is known.
export function decodeDay(times) {
  const outages=[];
  for (let i=0;i<48;i+=2) {
    let a=times?.[halfHour(i)],b=times?.[halfHour(i+1)];
    if (a==='10') a=b;
    if (b==='10') b=a;
    for (const [offset,value] of [a,b].entries()) {
      if (value==='0') continue;
      if (value!=='1') throw Error('Unconfirmed period');
      const start=halfHour(i+offset),end=halfHour(i+offset+1);
      if (outages.at(-1)?.end===start) outages.at(-1).end=end;
      else outages.push({start,end});
    }
  }
  return outages;
}

export async function collectKirovohrad({at,dates,fetcher}) {
  const {read}=await openForm(fetcher);
  const {data,serverTime}=await read('actual-gpv-graphs');
  const date=dates[0];
  // This form explicitly labels its only row "Сьогодні". Do not carry
  // an undated response into tomorrow or across a Kyiv midnight.
  if (!Number.isFinite(serverTime) || Math.abs(+at-serverTime)>300000 ||
      kyivClock(new Date(serverTime)).date!==date || !groups.some(q=>data[q]?.times)) {
    throw Error('Current day unavailable');
  }
  return groups.map(queue=>{
    const row={operator:'kirovohrad',queue,date,sourceUrl:source,sourceKind:'official_form'};
    try { return {...row,kind:'schedule',outages:decodeDay(data[queue]?.times)}; }
    catch { return {...row,kind:'unknown'}; }
  });
}
