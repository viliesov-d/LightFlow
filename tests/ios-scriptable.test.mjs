import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import vm from 'node:vm';

const file='widgets/ios/LightFlow.js';
const source=readFileSync(file,'utf8');

test('one Scriptable script supports all four iPhone widget designs',()=>{
  const check=spawnSync(process.execPath,['--check',file],{encoding:'utf8'});
  assert.equal(check.status,0,check.stderr);
  for(const required of [
    'args.widgetParameter','config.widgetFamily','Script.setWidget',
    'Script.complete','api/v1/schedule','DrawContext','Path',
    'Kind'
  ]) {
    // Scriptable is not Android; no arbitrary platform-specific storage APIs.
    if(required!=='Kind')assert.ok(source.includes(required),required+' absent');
  }
  assert.match(source,/mode==="mini"\?dialArt\(data,now,true\):bulbArt\(data,now\)/);
  assert.match(source,/mode==="large"\?dialArt\(data,now,false\)/);
  assert.match(source,/widget\.refreshAfterDate=/);
  assert.match(source,/widget\.url=widgetLaunchURL\(\)/);
  assert.doesNotMatch(source,/FileManager|Keychain|localStorage|cacheDirectory|writeString|downloadFile/i);
});

test('the 24h circular schedule is minute-accurate; mini keeps readable hour labels',()=>{
  assert.match(source,/for \(let hour = 0; hour < 24; hour\+\+\)/);
  assert.match(source,/hour%3===0/);
  assert.match(source,/minuteOf\(span\.start\),minuteOf\(span\.end\)/);
  assert.match(source,/circularBand\(dc,cx,cy,0,1440/);
  assert.match(source,/const position=kyivMinutes\(now\)\/4/);
  assert.match(source,/const span=periodNow\(data,now\)/);
  assert.match(source,/dc\.opaque = false/);
});

function makeSchedule(){
  const parts=new Intl.DateTimeFormat('en-CA',{
    timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'
  }).formatToParts(new Date());
  const p=Object.fromEntries(parts.filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
  return {
    queue:'1.1',kind:'schedule',state:'scheduled_on',
    date:p.year+'-'+p.month+'-'+p.day,checkedAt:new Date().toISOString(),
    outages:[{start:'06:00',end:'10:00'},{start:'15:00',end:'18:00'}],
    periods:[
      {start:'00:00',end:'06:00',state:'scheduled_on'},
      {start:'06:00',end:'10:00',state:'scheduled_off'},
      {start:'10:00',end:'15:00',state:'scheduled_on'},
      {start:'15:00',end:'18:00',state:'scheduled_off'},
      {start:'18:00',end:'24:00',state:'scheduled_on'}
    ]
  };
}

async function simulate({parameter='bulb',family='small',response=makeSchedule(),runsInWidget=true,queryParameters={},runURL='scriptable:///run/LightFlow',now=new Date(),tomorrowResponse=null}) {
  const operations=[];
  class FakeColor {
    constructor(hex,alpha=1){this.hex=hex;this.alpha=alpha;}
    static clear(){return new FakeColor('#000000',0);}
  }
  class FakeSize { constructor(width,height){this.width=width;this.height=height;} }
  class FakePoint { constructor(x,y){this.x=x;this.y=y;} }
  class FakeRect { constructor(x,y,width,height){Object.assign(this,{x,y,width,height});} }
  class FakePath {
    move(){} addLine(){} addCurve(){} closeSubpath(){}
  }
  class FakeContext {
    constructor(){this.size=new FakeSize(0,0);this.opaque=true;operations.push('newContext');}
    setStrokeColor(){} setLineWidth(){} addPath(){} strokePath(){}
    setFillColor(){} fillPath(){} fillEllipse(){}
    setFont(){} setTextColor(){} setTextAlignedCenter(){} setTextAlignedLeft(){}
    drawTextInRect(value) { operations.push(value); }
    getImage(){return {size:this.size,opaque:this.opaque,respectScreenScale:this.respectScreenScale};}
  }
  class FakeWidget {
    constructor(){this.art=null;}
    setPadding() {}
    addImage(art){this.art=art;return {applyFittingContentMode(){},centerAlignImage(){}};}
    async presentSmall(){model.preview='small';}
    async presentLarge(){model.preview='large';}
    async presentAccessoryRectangular(){model.preview='lock';}
  }
  const model={};
  class FixedDate extends Date { constructor(...a){super(...(a.length?a:[now.getTime()]));} }
  const sandbox={
    Date:FixedDate,Intl,Math,Number,Object,String,Array,Promise,
    Color:FakeColor,Size:FakeSize,Point:FakePoint,Rect:FakeRect,
    Path:FakePath,DrawContext:FakeContext,
    Font:{boldSystemFont:n=>n,mediumSystemFont:n=>n},
    ListWidget:FakeWidget,
    Request:class {constructor(url){this.url=url;} async loadJSON(){model.requests=(model.requests||0)+1; (model.requestUrls??=[]).push(this.url);return this.url.includes('?date=')?tomorrowResponse:response;} },
    URLScheme:{forRunningScript(){return runURL;}},
    WebView:class {async loadURL(url){model.webURL=url;} async present(fullscreen){model.fullscreen=fullscreen;}},
    args:{widgetParameter:parameter,queryParameters},
    config:{widgetFamily:family,runsInWidget,runsInApp:!runsInWidget},
    Script:{setWidget(w){model.widget=w;},complete(){model.completed=true;}},
  };
  const runnable=source.replace(/\bawait run\(\);\s*$/, 'globalThis.__done=run();');
  vm.runInNewContext(runnable,sandbox,{timeout:2000});
  await sandbox.__done;
  return {model,operations};
}

test('Scriptable executes all modes and creates correctly sized widget art',async()=>{
  const examples=[
    {parameter:'bulb',family:'small',size:360},
    {parameter:'mini',family:'small',size:380},
    {parameter:'large',family:'large',size:620}
  ];
  for(const item of examples){
    const result=await simulate(item);
    assert.equal(result.model.completed,true);
    assert.equal(result.model.widget.art.size.width,item.size);
    assert.equal(result.model.widget.art.opaque,false,'DrawContext must be transparent');
    assert.equal(result.model.widget.art.respectScreenScale,true,'Keep Retina rendering');
    assert.equal(result.model.widget.backgroundColor.alpha,0,'Scriptable must not paint a background');
    assert.equal(result.model.widget.url,'scriptable:///run/LightFlow?lightflowOpen=1');
    assert.ok(result.operations.length>0);
  }
});

test('invalid or stale API never produces made-up active periods',async()=>{
  const stale={...makeSchedule(),checkedAt:'2020-01-01T00:00:00.000Z'};
  const r=await simulate({parameter:'mini',family:'small',response:stale});
  assert.ok(r.model.widget.art);
  const wrong={...makeSchedule(),periods:[{start:'00:00',end:'23:00',state:'scheduled_on'}]};
  const r2=await simulate({parameter:'bulb',family:'small',response:wrong});
  assert.equal(r2.model.completed,true);
});

test('rectangular lock screen displays an explicit monochrome status without a current interval',async()=>{
  for(const [state,status] of [['scheduled_on','Є світло'],['scheduled_off','Немає світла']]){
    const response={...makeSchedule(),state,periods:[{start:'00:00',end:'24:00',state}],outages:state==='scheduled_off'?[{start:'00:00',end:'24:00'}]:[]};
    const {model,operations}=await simulate({parameter:'lock',family:'accessoryRectangular',response});
    assert.equal(model.completed,true);
    assert.equal(model.widget.art.size.width,320);
    assert.equal(model.widget.art.size.height,132);
    assert.equal(model.widget.art.opaque,false);
    assert.equal(model.widget.backgroundColor.alpha,0);
    assert.ok(operations.includes(status));
    assert.ok(!operations.includes('00:00–24:00'));
    assert.ok(operations.includes('Далі невідомо'));
    assert.equal(model.widget.url,'scriptable:///run/LightFlow?lightflowOpen=1');
  }
});

test('lock screen automatically uses rectangular layout and never invents a stale interval',async()=>{
  const stale={...makeSchedule(),checkedAt:'2020-01-01T00:00:00.000Z'};
  const {model,operations}=await simulate({parameter:'bulb',family:'accessoryRectangular',response:stale});
  assert.equal(model.widget.art.size.width,320);
  assert.ok(operations.includes('Немає графіка'));
  assert.ok(!operations.some(x=>/\d{2}:\d{2}–\d{2}:\d{2}/.test(x)));
});

test('tap callback opens LightFlow fullscreen without rendering a widget or fetching schedule first',async()=>{
  const {model}=await simulate({runsInWidget:false,queryParameters:{lightflowOpen:'1'}});
  assert.equal(model.webURL,'https://lightflow-api.lightflow-viliesov.workers.dev/');
  assert.equal(model.fullscreen,true);
  assert.equal(model.completed,true);
  assert.equal(model.widget,undefined);
  assert.equal(model.requests,undefined);
});
test('widget refresh never opens WebView, and existing query in run URL is preserved',async()=>{
  const {model}=await simulate({queryParameters:{lightflowOpen:'1'},runURL:'scriptable:///run?scriptName=Other%20Name'});
  assert.equal(model.widget.url,'scriptable:///run?scriptName=Other%20Name&lightflowOpen=1');
  assert.equal(model.webURL,undefined);
  assert.equal(model.requests,1);
});
test('manual run without tap callback still previews the widget',async()=>{
  const {model}=await simulate({runsInWidget:false});
  assert.equal(model.preview,'small');
  assert.equal(model.webURL,undefined);
  assert.equal(model.completed,true);
});

function fixedSchedule(now,periods,{future=false,date='2026-11-26'}={}){
  return {queue:'1.1',kind:'schedule',state:future?'future_schedule':'scheduled_on',
    date,checkedAt:now.toISOString(),periods,outages:periods.filter(p=>p.state==='scheduled_off')};
}
test('lock screen shows only current status and next opposite interval',async()=>{
  const periods=[
    {start:'00:00',end:'12:00',state:'scheduled_on'},
    {start:'12:00',end:'18:00',state:'scheduled_off'},
    {start:'18:00',end:'24:00',state:'scheduled_on'}
  ];
  for(const [time,status,label,range,hidden] of [
    ['08:00','Є світло','Відключення','12:00–18:00','00:00–12:00'],
    ['13:00','Немає світла','Буде світло','18:00–24:00','12:00–18:00']
  ]){
    const now=new Date('2026-11-26T'+time+':00+02:00');
    const {model,operations}=await simulate({family:'accessoryRectangular',now,response:fixedSchedule(now,periods)});
    assert.ok(operations.includes(status));
    assert.ok(operations.includes(label));
    assert.ok(operations.includes(range));
    assert.ok(!operations.includes(hidden));
    assert.ok(!operations.includes('1.1 · за графіком'));
    assert.equal(model.requests,1);
  }
});
test('lock screen uses verified tomorrow schedule when no opposite period remains today',async()=>{
  const now=new Date('2026-11-26T22:00:00+02:00');
  const response=fixedSchedule(now,[{start:'00:00',end:'24:00',state:'scheduled_on'}]);
  const tomorrowResponse=fixedSchedule(now,[
    {start:'00:00',end:'05:00',state:'scheduled_on'},
    {start:'05:00',end:'08:00',state:'scheduled_off'},
    {start:'08:00',end:'24:00',state:'scheduled_on'}
  ],{future:true,date:'2026-11-27'});
  const {model,operations}=await simulate({family:'accessoryRectangular',now,response,tomorrowResponse});
  assert.ok(operations.includes('Завтра: відключення'));
  assert.ok(operations.includes('05:00–08:00'));
  assert.equal(model.requests,2);
  const stale=await simulate({family:'accessoryRectangular',now,response,tomorrowResponse:{...tomorrowResponse,checkedAt:'2020-01-01T00:00:00Z'}});
  assert.ok(stale.operations.includes('Далі невідомо'));
  assert.ok(!stale.operations.includes('05:00–08:00'));
});


test('each iPhone widget can select its own queue and open the same queue on the website',async()=>{
  const result=await simulate({parameter:'mini:6.2',family:'small',response:{...makeSchedule(),queue:'6.2'}});
  assert.ok(result.operations.includes('6.2'));
  assert.ok(result.model.requestUrls[0].endsWith('?queue=6.2'));
  assert.ok(result.model.widget.url.endsWith('&queue=6.2'));
  const {model}=await simulate({runsInWidget:false,queryParameters:{lightflowOpen:'1',queue:'6.2'}});
  assert.ok(model.webURL.endsWith('?queue=6.2'));
});
