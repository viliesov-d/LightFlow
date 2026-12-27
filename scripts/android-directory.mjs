import { mkdirSync,writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { catalog } from '../web-data/ukraine.mjs';
import { operators,sources } from '../src/operators.mjs';
import { browserOperators } from '../src/web-directory.mjs';

const path=process.argv[2];
mkdirSync(path,{recursive:true});
const {regions,areas,hints,places}=JSON.parse(catalog);
const networks=browserOperators(operators);
const types={C:'село',X:'селище',M:'місто',K:'місто'};
// Resolve service areas once at build time, including local networks and exclusions.
const towns=places.map(([id,type,name,...aliases])=>{
  const [community,district]=areas[id.slice(0,9)]??[];
  const caption=[types[type],type!=='K' && regions[id.slice(0,4)],community && community+' громада',
    district && district+' район',hints[id]].filter(Boolean).join(' · ');
  const matches=networks.filter(op=>op.placeIds?op.placeIds.includes(id):
    op.regions.some(prefix=>id.startsWith(prefix)) && !op.excludedPlaces?.includes(id) &&
    (!op.directory?.localOnly || op.directory.places[id]));
  return [id,name,caption,type==='K'||type==='M',matches.map(op=>op.id),aliases,community??''];
});
const directory=networks.find(op=>op.id==='cherkasy');
directory.directory=operators.find(op=>op.id==='cherkasy').directory;
for(const op of networks) {
  delete op.placeIds;
  delete op.excludedPlaces;
}
const others=sources.operators.filter(op=>op.status==='directory').map(({name,url})=>[name,url]);
writeFileSync(join(path,'towns.json'),JSON.stringify(towns));
writeFileSync(join(path,'networks.json'),JSON.stringify({regions,networks,others,uncovered:sources.uncovered}));
