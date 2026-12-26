import { catalog, edition } from '../web-data/ukraine.mjs';
import { operators, sources } from './operators.mjs';

export const catalogURL = '/ukraine/places-'+edition+'.json';

function response(body, cache='no-store', status=200) {
  return new Response(body, {status,headers:{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':cache,
    'X-Robots-Tag':'noindex',
    'X-Content-Type-Options':'nosniff'
  }});
}

export function directoryResponse(path,operatorId='cherkasy',active=operators) {
  if (path===catalogURL) return response(catalog,'public, max-age=86400');
  const id = /^\/ukraine\/addresses\/(UA\d{17})$/.exec(path)?.[1];
  const directory=active.find(op=>op.id===operatorId)?.directory;
  const streets = id && directory?.places[id]?.streets;
  if (!streets || !Object.keys(streets).length) return response('{"error":"not_found"}','no-store',404);
  return response(JSON.stringify({id,operator:operatorId,asOf:directory.asOf,streets}));
}

// Send only queue coverage to the homepage. Load one street list when requested.
export function browserOperators(active) {
  const external=sources.operators.filter(op=>op.status==='external').map(({id,name,url,botUrl,channels,regions})=>
    ({id,name,regions,source:url,links:[url],queues:[],external:true,botUrl,channels,
      placeIds:channels && Object.keys(channels)}));
  return active.map(({id,name,regions,queues,links,source,directory,placeIds,excludedPlaces,notice,addressUrl,copySources})=>{
    const entry={id,name,regions,queues,links,source,placeIds,excludedPlaces,notice,addressUrl,copySources};
    if (!directory || directory.remote || directory.localOnly) return {...entry,directory};
    const places=Object.fromEntries(Object.entries(directory.places).map(([code,{streets,...place}])=>
      [code,{...place,hasStreets:Object.keys(streets??{}).length>0}]));
    return {...entry,directory:{...directory,places}};
  }).concat(external);
}
