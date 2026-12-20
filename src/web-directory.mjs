import { catalog, edition } from '../web-data/ukraine.mjs';
import directory from './address-directory.json' with {type:'json'};

export const catalogURL = '/ukraine/places-'+edition+'.json';

function response(body, cache='no-store', status=200) {
  return new Response(body, {status,headers:{
    'Content-Type':'application/json; charset=utf-8',
    'Cache-Control':cache,
    'X-Robots-Tag':'noindex',
    'X-Content-Type-Options':'nosniff'
  }});
}

export function directoryResponse(path) {
  if (path===catalogURL) return response(catalog,'public, max-age=86400');
  const id = /^\/ukraine\/addresses\/(UA71\d{15})$/.exec(path)?.[1];
  const streets = id && directory.places[id]?.streets;
  if (!streets || !Object.keys(streets).length) return response('{"error":"not_found"}','no-store',404);
  return response(JSON.stringify({id,asOf:directory.asOf,streets}));
}

// Send only queue coverage in the preview. Load one street list when requested.
export const coverage = {
  ...directory,
  places:Object.fromEntries(Object.entries(directory.places).map(([id,{streets,...place}])=>
    [id,{...place,hasStreets:Object.keys(streets).length>0}]))
};
