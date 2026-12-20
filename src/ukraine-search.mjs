// Shared with the browser tests. Keep the queries, streets and house numbers on the device.
export const nationalSearch = String.raw`
  function placeKey(text) {
    return text.normalize('NFC').toLowerCase().replace(/['’ʼ‘\x60]/g,'')
      .replace(/[.\s,\-‐‑‒–—]+/gu,' ').trim();
  }

  function prepareCatalog(data) {
    const types = {C:'село', X:'селище', M:'місто', K:'місто'};
    const compare = new Intl.Collator('uk');
    const places = data.places.map(([id,type,name,...aliases])=>{
      const region = id.slice(0,4);
      const [community,district] = data.areas[id.slice(0,9)] || ['',''];
      const labels = [types[type]];
      if (type!=='K') labels.push(data.regions[region]);
      if (community) labels.push(community+' громада');
      if (district) labels.push(district+' район');
      const key = placeKey(name);
      if (data.hints[id]) labels.push(data.hints[id]);
      return {id,region,name,key,caption:labels.join(' · '),city:type==='M'||type==='K',
        capital:type==='K',aliases,former:aliases.map(placeKey),community:placeKey(community)};
    });

    function find(input,region='') {
      const query = placeKey(input);
      const letters = (query.match(/\p{L}/gu)||[]).length;
      if (letters<2) return [];
      const matches = [];
      for (const p of places) {
        if (region && p.region!==region) continue;
        let rank, alias;
        if (p.key===query) rank = p.capital ? 0 : p.city ? 1 : 2;
        else if (letters===2) continue;
        else if (p.key.startsWith(query)) rank = p.city?4:5;
        else if (p.key.includes(query)) rank = 6;
        else if (query.startsWith(p.key+' ') && p.community.startsWith(query.slice(p.key.length+1))) rank = 3;
        else {
          const i = p.former.findIndex(name=>name.includes(query));
          if (i<0) continue;
          alias = p.aliases[i];
          rank = p.former[i]===query ? 3 : 7;
        }
        matches.push({rank,place:p,alias});
      }
      matches.sort((a,b)=>a.rank-b.rank || compare.compare(a.place.name,b.place.name)
        || compare.compare(a.place.caption,b.place.caption));
      return matches.map(({place,alias})=>alias
        ? {...place,caption:'Раніше '+alias+' · '+place.caption} : place);
    }
    return {places,find,regions:data.regions};
  }
`;
