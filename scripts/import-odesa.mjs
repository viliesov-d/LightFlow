// node scripts/import-odesa.mjs [saved-operator-page]
import { readFile, writeFile } from 'node:fs/promises';
import { matchPlaces } from './match-places.mjs';
import { dtekMenu } from '../src/dtek.mjs';
import { readText } from '../src/source-text.mjs';

const source='https://www.dtek-oem.com.ua/ua/shutdowns';
const html=process.argv[2] ? await readFile(process.argv[2],'utf8') : await readText(await fetch(source,{redirect:'error'}));
const rows=Object.entries(dtekMenu(html)).filter(([,names])=>Array.isArray(names) && names.some(n=>n.trim()));
const cities=Object.fromEntries(matchPlaces('UA51',rows).map(([id,[label]])=>[id,label]));
if (!Object.values(cities).includes('м. Одеса')) throw Error('Missing Odesa in the official form');
const result={asOf:new Date().toISOString().slice(0,10),cities};
await writeFile(new URL('../web-data/odesa.json',import.meta.url),JSON.stringify(result,null,2)+'\n');
console.log('Odesa',Object.keys(cities).length);
