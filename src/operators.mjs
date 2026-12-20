import sources from '../web-data/operators.json' with {type:'json'};
import directory from './address-directory.json' with {type:'json'};
import { collectCherkasy, isCherkasyArticle } from './cherkasy-collector.mjs';

import { collectKirovohrad, groups, source } from './kirovohrad.mjs';
import { addressIndex, addressLookup } from './kirovohrad-address.mjs';

import { collectCek, collectDtek, cekSource, dtekSource, dtekGroups } from './dnipro.mjs';
import { dtekDirectory, cekDirectory, lookupDtek, lookupCek } from './dnipro-address.mjs';

export {sources};
export const QUEUES=Object.freeze(Array.from({length:12},(_,i)=>Math.floor(i/2)+1+'.'+(i%2+1)));

// A registry entry is evidence for review, never permission to fetch a URL.
const adapters={
  'dtek-dnipro':{
    queues:dtekGroups, directory:dtekDirectory, regions:['UA12'],
    links:[dtekSource], collect:collectDtek, addressLookup:lookupDtek
  },
  cek:{
    queues:QUEUES, directory:cekDirectory, regions:['UA12'],
    links:[cekSource], collect:collectCek, addressLookup:lookupCek
  },
  cherkasy:{
    queues:QUEUES, directory, regions:['UA71'],
    links:['https://www.cherkasyoblenergo.com/media/','https://cherkasyoblenergo.com/media/','https://t.me/pat_cherkasyoblenergo/'],
    collect:opt=>collectCherkasy({...opt,queues:QUEUES})
  },
  kirovohrad:{
    queues:groups, directory:addressIndex, regions:['UA35'],
    links:[source], collect:collectKirovohrad, addressLookup
  }
};

export const operators=sources.operators.filter(row=>row.status==='active' && Object.hasOwn(adapters,row.id))
  .map(({id,name,url})=>({id,name,source:url,...adapters[id]}));

export function trustedSource(operator,url) {
  if (typeof url!=='string') return false;
  try {
    const parsed=new URL(url);
    if (parsed.protocol!=='https:' || parsed.username || parsed.password || parsed.href!==url) return false;
    if (['kirovohrad','dtek-dnipro','cek'].includes(operator.id)) return url===operator.source;
    if (operator.id==='cherkasy') return isCherkasyArticle(url) || /^https:\/\/t\.me\/pat_cherkasyoblenergo\/\d+$/.test(url);
    return operator.links.some(prefix=>url.startsWith(prefix));
  } catch { return false; }
}
