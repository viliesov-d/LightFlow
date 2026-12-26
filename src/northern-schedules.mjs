import { groups } from './kirovohrad.mjs';
import { FRESH_FOR_MS } from './kyiv-clock.mjs';
import { bude, gpv, tables } from './schedule-copies.mjs';
import { readGridCopy } from './grid-copy.mjs';
import { readText } from './source-text.mjs';

export function copiedNetwork({id,name,regions,territory,url}) {
  const sumy=id==='sumy';
  if (!sumy && id!=='chernihiv') throw Error('Unsupported regional copy');
  const copySources={
    ...(sumy ? {gpv:'https://gpv-ua.com/sumska-oblast'} : {bude:'https://budesvitlo.com.ua/grafik/chernihivska'}),
    outage_data_ua:'https://github.com/uapowerguardkit/outage-data-ua/blob/main/data/'+id+'.json'
  };

  async function collect({dates,fetcher,at=new Date(),now=()=>at,onSources}) {
    // The publisher may refresh its copy while the cron batch is in flight.
    async function primary() {
      if (sumy) {
        const html=await readText(await fetcher(copySources.gpv),1024*1024);
        return tables(dates,null,gpv(html,now(),id,name),copySources);
      }
      const body=await readText(await fetcher(copySources.bude+'/_payload.json'),65536);
      return tables(dates,bude(body,now(),'chernihivska'),null,copySources);
    }
    const [page,grid]=await Promise.allSettled([
      primary(),readGridCopy(fetcher,at,dates,id,territory,copySources.outage_data_ua)
    ]);
    const copies=page.value??Object.fromEntries(dates.map(d=>[d,[]]));
    if (grid.value) for (const date of dates) {
      const rows=grid.value.filter(r=>r.date===date && r.kind==='schedule');
      if (!rows.length) continue;
      copies[date].push({sourceKind:'outage_data_ua',sourceUrl:copySources.outage_data_ua,
        checkedAt:rows[0].checkedAt,queues:Object.fromEntries(rows.map(r=>[r.queue,r.outages]))});
    }
    onSources?.(copies);
    if (page.status==='rejected' && grid.status==='rejected') throw page.reason;
    const received=now();
    return dates.flatMap(date=>{
      const fresh=copies[date].filter(c=>!c.stale && received-Date.parse(c.checkedAt)<FRESH_FOR_MS);
      return groups.map(queue=>{
        const base={operator:id,date,queue};
        if (!fresh.length) return {...base,kind:'unknown',reason:'source_unavailable'};
        const options=fresh.filter(c=>c.queues[queue]);
        const {sourceKind,sourceUrl,checkedAt}=options[0]??fresh[0];
        const row={...base,sourceKind,sourceUrl,checkedAt};
        if (!options.length) return {...row,kind:'unknown',reason:fresh.some(c=>c.unpublished)?'not_published':'invalid_data'};
        const outages=options[0].queues[queue];
        // A caller without the web selector must not receive an arbitrary winner.
        if (options.some(c=>JSON.stringify(c.queues[queue])!==JSON.stringify(outages)))
          return {...row,kind:'unknown',reason:'invalid_data'};
        return {...row,kind:'schedule',outages};
      });
    });
  }
  return {queues:groups,regions,copySources,links:[url,...Object.values(copySources)],maxRequests:2,collect,addressUrl:url};
}
