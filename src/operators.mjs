import sources from '../web-data/operators.json' with {type:'json'};
import directory from './address-directory.json' with {type:'json'};
import { collectCherkasy, isCherkasyArticle } from './cherkasy-collector.mjs';

import { collectKirovohrad, groups, source } from './kirovohrad.mjs';
import { addressIndex, addressLookup } from './kirovohrad-address.mjs';

import dnipro from '../web-data/dnipro.json' with {type:'json'};
import odesa from '../web-data/odesa.json' with {type:'json'};
import { dtekAdapter } from './dtek.mjs';
import { zhytomyrSource, collectZhytomyr } from './zhytomyr.mjs';
import { zhytomyrDirectory, lookupZhytomyr } from './zhytomyr-address.mjs';
import { collectCek, cekSource, dtekSource, dtekGroups } from './dnipro.mjs';
import { cekDirectory, lookupCek } from './dnipro-address.mjs';

export {sources};
export const QUEUES=Object.freeze(Array.from({length:12},(_,i)=>Math.floor(i/2)+1+'.'+(i%2+1)));

// A registry entry is evidence for review, never permission to fetch a URL.
const adapters={
  'dtek-dnipro':dtekAdapter({
    id:'dtek-dnipro',region:'UA12',source:dtekSource,queues:dtekGroups,capital:'м. Дніпро',
    field:'_csrf-dtek-dnem',cities:dnipro.dtek,asOf:dnipro.asOf,localOnly:true
  }),
  'dtek-odesa':dtekAdapter({
    id:'dtek-odesa',region:'UA51',source:'https://www.dtek-oem.com.ua/ua/shutdowns',queues:QUEUES,
    capital:'м. Одеса',field:'_csrf-dtek-oem',cities:odesa.cities,asOf:odesa.asOf
  }),
  zhytomyr:{
    queues:QUEUES,directory:zhytomyrDirectory,regions:['UA18'],links:[zhytomyrSource],
    collect:collectZhytomyr,addressLookup:lookupZhytomyr,
    notice:'Можливі додаткові мережеві обмеження'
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
    if (['kirovohrad','dtek-dnipro','dtek-odesa','zhytomyr','cek'].includes(operator.id)) return url===operator.source;
    if (operator.id==='cherkasy') return isCherkasyArticle(url) || /^https:\/\/t\.me\/pat_cherkasyoblenergo\/\d+$/.test(url);
    return operator.links.some(prefix=>url.startsWith(prefix));
  } catch { return false; }
}
