import sources from '../web-data/operators.json' with {type:'json'};
import directory from './address-directory.json' with {type:'json'};
import { collectCherkasy, isCherkasyArticle } from './cherkasy-collector.mjs';

import { collectKirovohrad, groups, source } from './kirovohrad.mjs';
import { addressIndex, addressLookup } from './kirovohrad-address.mjs';

import { collectPoltava, poltavaSource, poltavaBackup, poltavaGpv } from './poltava.mjs';
import { collectLviv, lvivSource } from './lviv.mjs';
import { collectTernopil, ternopilRequests, ternopilSource } from './ternopil.mjs';
import { collectPoweron } from './poweron.mjs';
import { collectRivne, rivneSource, rivneBackup, varashCity } from './rivne.mjs';
import { collectPrykarpattia, prykarpattiaSource } from './prykarpattia.mjs';
import { collectKharkiv, kharkivSource } from './kharkiv.mjs';
import { collectVinnytsia, vinnytsiaSource, budeSource, gpvSource } from './vinnytsia.mjs';
import { copiedNetwork } from './northern-schedules.mjs';
import { collectKhmelnytskyi, khmelnytskyiSource } from './khmelnytskyi.mjs';
import { collectChernivtsi, chernivtsiSource, chernivtsiGroups, chernivtsiBackup, chernivtsiGpv } from './chernivtsi.mjs';
import { collectMykolaiv, mykolaivSource } from './mykolaiv.mjs';
import { collectAtomservice, atomSource } from './atomservice.mjs';
import { collectWithBackup as collectZaporizhzhia, zaporizhzhiaSource, zaporizhzhiaBackup } from './zaporizhzhia.mjs';
import { collectCek, cekSource } from './dnipro.mjs';
import { zhytomyrSource, collectZhytomyr } from './zhytomyr.mjs';
import { zhytomyrDirectory, lookupZhytomyr } from './zhytomyr-address.mjs';
import { yasnoSource } from './kyiv-backup.mjs';
import { dtekNetworks, collectDtek, regionCopies } from './dtek.mjs';
import { dtekAddress, cekDirectory, lookupCek } from './dtek-cek-address.mjs';

export {sources};
export const QUEUES=Object.freeze(Array.from({length:12},(_,i)=>Math.floor(i/2)+1+'.'+(i%2+1)));

// A registry entry is evidence for review, never permission to fetch a URL.
const alternateSources=new Map([
  ['vinnytsia',budeSource],
  ['rivne',rivneBackup],
  ['dtek-kyiv',yasnoSource]
]);

const adapters={
  atomservice:{
    queues:QUEUES, regions:['UA48'], links:[atomSource], addressUrl:atomSource,
    collect:collectAtomservice, maxRequests:1,
    // Південноукраїнськ, Костянтинівка (Південноукраїнська громада), Полянка, Прибужжя, Олександрівка.
    placeIds:['UA48040250010045068','UA48040250020017014','UA48080010100045324','UA48040230010083896','UA48040190010081999'],
    notice:'1-І у таблиці оператора — це 1.1, а 1-ІІ — 1.2'
  },
  ...Object.fromEntries(sources.operators.filter(o=>['sumy','chernihiv'].includes(o.id)).map(o=>[o.id,copiedNetwork(o)])),
  ...Object.fromEntries(sources.operators.filter(o=>['volyn','zakarpattia'].includes(o.id)).map(o=>[o.id,{
    queues:QUEUES,regions:o.regions,links:[o.url],maxRequests:3,collect:options=>collectPoweron(o,options),
    addressUrl:o.id==='volyn'?o.url+'#move':o.url,
    notice:o.id==='volyn'?'Через перемикання час може відрізнятися на 20–30 хвилин':undefined
  }])),
  ...Object.fromEntries(dtekNetworks.map(network=>[network.id,{
    queues:network.queues, regions:[network.region],
    ...(network.id==='dtek-kyiv-region'
      ? {maxRequests:5,backupSources:regionCopies,links:[network.source,...Object.values(regionCopies)]}
      : {maxRequests:alternateSources.has(network.id)?3:2,links:[network.source,alternateSources.get(network.id)].filter(Boolean)}),
    collect:options=>collectDtek(network,options), ...dtekAddress(network)
  }])),
  chernivtsi:{
    queues:chernivtsiGroups, regions:['UA73'], links:[chernivtsiSource,chernivtsiBackup,chernivtsiGpv],
    backupSources:{svitlyachok:chernivtsiBackup,gpv:chernivtsiGpv},
    collect:collectChernivtsi, maxRequests:3, addressUrl:'https://oblenergo.cv.ua/shutdowns-search/'
  },
  khmelnytskyi:{
    queues:QUEUES, regions:['UA68'], links:[khmelnytskyiSource],
    collect:collectKhmelnytskyi, maxRequests:1, addressUrl:'https://hoe.com.ua/shutdown/queue'
  },
  ternopil:{
    queues:QUEUES, regions:['UA61'], links:[ternopilSource], collect:collectTernopil,
    maxRequests:ternopilRequests, addressUrl:ternopilSource,
    notice:'Для підчерг із позначкою #Пд перевірте графік за адресою в оператора'
  },
  vinnytsia:{
    copySources:{bude:budeSource,gpv:gpvSource},
    queues:QUEUES, regions:['UA05'], links:[vinnytsiaSource,budeSource,gpvSource],
    collect:collectVinnytsia, maxRequests:2, addressUrl:vinnytsiaSource
  },
  rivne:{
    queues:QUEUES, regions:['UA56'], excludedPlaces:[varashCity], links:[rivneSource,rivneBackup],
    collect:collectRivne, maxRequests:2, addressUrl:rivneSource,
    notice:'Через перемикання час може відрізнятися до години'
  },
  kharkiv:{
    queues:QUEUES, regions:['UA63'], links:[kharkivSource,'https://t.me/kharkivenergy/'],
    collect:collectKharkiv, maxRequests:1,
    notice:'Години орієнтовні й уже враховують час на перемикання'
  },
  prykarpattia:{
    queues:QUEUES, regions:['UA26'], links:[prykarpattiaSource],
    collect:collectPrykarpattia, maxRequests:QUEUES.length, addressUrl:prykarpattiaSource
  },
  lviv:{
    maxRequests:2,
    queues:QUEUES, regions:['UA46'], links:[lvivSource], collect:collectLviv,
    addressUrl:'https://poweron.loe.lviv.ua/shedule-off',
    notice:'Відновлення електропостачання може затриматися до години'
  },
  mykolaiv:{
    maxRequests:3,
    queues:QUEUES, regions:['UA48'], links:[mykolaivSource], collect:collectMykolaiv,
    addressUrl:mykolaivSource, notice:'Для споживачів Атомсервісу діє інший графік'
  },
  zaporizhzhia:{
    maxRequests:3, backupSources:{bude:zaporizhzhiaBackup},
    queues:QUEUES, regions:['UA2306'], links:[zaporizhzhiaSource,zaporizhzhiaBackup],
    collect:opt=>collectZaporizhzhia({...opt,queues:QUEUES}), addressUrl:zaporizhzhiaSource,
    notice:'Час відключень уже враховує 30 хвилин на перемикання'
  },
  poltava:{
    maxRequests:5, backupSources:{outage_data_ua:poltavaBackup,gpv:poltavaGpv},
    queues:QUEUES, regions:['UA53'], links:[poltavaSource,poltavaBackup,poltavaGpv],
    collect:collectPoltava,
    addressUrl:'https://www.poe.pl.ua/disconnection/poshuk-vidkliuchennia-za-osobovym-rakhunkom/'
  },
  zhytomyr:{
    queues:QUEUES,directory:zhytomyrDirectory,regions:['UA18'],links:[zhytomyrSource],
    collect:collectZhytomyr,maxRequests:1,addressLookup:lookupZhytomyr,
    notice:'Можливі додаткові мережеві обмеження'
  },
  cek:{
    queues:QUEUES, directory:cekDirectory, regions:['UA12'],
    links:[cekSource], collect:collectCek, maxRequests:1, addressLookup:lookupCek
  },
  cherkasy:{
    queues:QUEUES, directory, regions:['UA71'],
    links:['https://www.cherkasyoblenergo.com/media/','https://cherkasyoblenergo.com/media/','https://t.me/pat_cherkasyoblenergo/'],
    collect:opt=>collectCherkasy({...opt,queues:QUEUES})
  },
  kirovohrad:{
    maxRequests:2,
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
    if (url===alternateSources.get(operator.id)) return true;
    if (operator.backupSources && Object.values(operator.backupSources).includes(url)) return true;
    if (operator.copySources && Object.values(operator.copySources).includes(url)) return true;
    if (operator.id==='kharkiv') return url===kharkivSource || /^https:\/\/t\.me\/kharkivenergy\/\d+$/.test(url);
    if (operator.id==='cherkasy') return isCherkasyArticle(url) || /^https:\/\/t\.me\/pat_cherkasyoblenergo\/\d+$/.test(url);
    if (Object.hasOwn(adapters,operator.id)) return url===operator.source;
    return operator.links.some(prefix=>url.startsWith(prefix));
  } catch { return false; }
}
