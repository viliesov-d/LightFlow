import { test } from 'node:test';
import assert from 'node:assert/strict';
import { operators, QUEUES, trustedSource } from '../src/operators.mjs';
import { parseZhytomyr, publicForm } from '../src/zhytomyr.mjs';
import { housesFor } from '../src/zhytomyr-address.mjs';
import { matchPlaces } from '../scripts/match-places.mjs';

const zh=operators.find(op=>op.id==='zhytomyr');
const od=operators.find(op=>op.id==='dtek-odesa');
const dn=operators.find(op=>op.id==='dtek-dnipro');
const dates=['2026-12-20','2026-12-21'];
const td=x=>'<td>'+x+'</td>';
const tr=items=>'<tr>'+items.map(td).join('')+'</tr>';
const clock=i=>String(Math.floor(i/2)).padStart(2,'0')+(i%2?':30':':00');
const slots=Array.from({length:48},(_,i)=>clock(i)+'-'+clock(i+1));
function table(day,off) {
  return '<table>'+tr(['Черга','Підчерга',day+'.12.2026'])+tr(slots)+QUEUES.map((q,i)=>
    '<tr>'+td('<a href="?pidcherga_id='+(i+1)+'">'+q+'</a>')+td('&nbsp;')+
    slots.map((_,j)=>'<td style="background: '+(off.includes(j)?'#ff3333':'#ffffff')+'">&nbsp;</td>').join('')+
    '</tr>').join('')+'</table>';
}

test('Zhytomyr separates dates, joins adjacent slots and rejects incomplete or ambiguous tables',()=>{
  const today=table(20,[0,1,47]),next=table(21,[]);
  const rows=parseZhytomyr('<!--'+next+'-->'+today+next,dates);
  assert.equal(rows.length,24);
  assert.ok(rows.every(r=>r.kind==='schedule' && r.operator===zh.id && r.sourceUrl===zh.source));
  assert.deepEqual(rows[0].outages,[{start:'00:00',end:'01:00'},{start:'23:30',end:'24:00'}]);
  assert.deepEqual(rows[12].outages,[]);
  assert.ok(parseZhytomyr(today,dates).every(r=>r.date===dates[0]));
  assert.equal(parseZhytomyr(today.replace('#ff3333','#cccccc'),dates)[0].kind,'unknown');
  assert.equal(parseZhytomyr(today.replace('00:30-01:00','00:00-00:30'),dates)[0].kind,'unknown');
  assert.equal(parseZhytomyr(today.replace('<td style="background: #ff3333">&nbsp;</td>',''),dates)[0].kind,'unknown');
  assert.equal(parseZhytomyr(table(19,[]),dates).length,0);
});

test('household results match the district, locality and street, including mixed connections',()=>{
  const place=['Житомирський','місто Житомир','вул. Приклад'];
  const home='побутові споживачі';
  const html=tr([...place,'54, 55-А, 7/3, 12-20','3','1',home])+
    tr([...place,'54','1','2',home])+tr([...place,'56','4','1','непобутові (юридичні) споживачі'])+
    tr(['Інший',...place.slice(1),'57','4','2',home])+tr([...place.slice(0,2),'пров. Приклад','55','2','1',home]);
  assert.deepEqual(housesFor(html,...place),[
    ['54','54',['1.2','3.1']],['55А','55А',['3.1']],['7/3','7/3',['3.1']]
  ]);
  assert.equal(matchPlaces('UA18',[['місто Житомир'],['м. Житомир']]).length,0);
  assert.equal(matchPlaces('UA51',[['місто Житомир']]).length,0);
  assert.ok(zh.directory.places.UA18040190010057814.queues.includes('3.1'));
});

test('Odesa has separate form parameters, queue set, cache and source from Dnipro',async()=>{
  const cache=new Map();
  const kv={get:async key=>cache.get(key),put:async (key,v)=>cache.set(key,v)};
  const street='вул. Приклад';
  const id='UA51100270010076757';
  const hours=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,'yes']));
  const fact={data:{1797717600:{'GPV4.2':hours,'GPV18.1':hours}}};
  const html='<meta name="csrf-token" content="sample">\nDisconSchedule.streets = '+
    JSON.stringify({'м. Одеса':[street]})+'\nDisconSchedule.fact = '+JSON.stringify(fact);
  const fetcher=(url,init)=>{
    if (url===od.source) return new Response(html);
    assert.equal(url,'https://www.dtek-oem.com.ua/ua/ajax');
    assert.equal(init.body.get('data[0][name]'),'_csrf-dtek-oem');
    assert.equal(init.body.get('data[1][value]'),'м. Одеса');
    return Response.json({result:true,data:{1:{sub_type_reason:['GPV4.2','GPV1.1']},2:{sub_type_reason:['GPV18.1']}}});
  };
  const rows=await od.collect({dates,kv,fetcher});
  assert.deepEqual(rows.map(r=>r.queue),QUEUES);
  assert.deepEqual(rows.filter(r=>r.kind==='schedule').map(r=>r.queue),['4.2']);
  assert.ok(rows.every(r=>r.operator===od.id && r.sourceUrl===od.source));
  assert.ok(cache.has('address-menu:dtek-odesa:v1') && !cache.has('address-menu:dtek-dnipro:v1'));
  assert.ok(!trustedSource(dn,od.source) && !trustedSource(od,dn.source));
  const req=new Request('https://lightflow.test/ukraine/addresses/'+od.id,{method:'POST',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({id,streetId:street})});
  assert.deepEqual(await (await od.addressLookup(req.clone(),null,dates[0],fetcher)).json(),{houses:[['1','1',['1.1','4.2']]]});
  assert.equal((await dn.addressLookup(req,null,dates[0],fetcher)).status,404);
});
test('Zhytomyr requests the expanded street view and refuses a truncated result',async()=>{
  const get=body=>publicForm((url,init)=>{
    assert.equal(init.body.get('all'),'1');
    return new Response(body);
  },'7','18831','201780');
  await assert.rejects(get('<input type="submit" name="all">'),/Incomplete house list/);
  assert.equal(await get('<table></table>'),'<table></table>');
});
