import test from 'node:test'; import assert from 'node:assert/strict';
import {rig5} from './rig5.js'; import {createWeather,mood,describeCode} from '../js/plugins/weather.js'; import {createPlanner} from '../js/plugins/planner.js'; import {Router,wireBrain} from '../js/plugins/router.js'; import {defineV4,V4_GROUPS} from '../js/plugins/groups.js'; import {Plugins} from '../js/plugins/manager.js';
import {createHomeAssistant} from '../js/plugins/homeassistant.js'; import {createGoogle} from '../js/plugins/google.js';
import {Tools} from '../js/brain/tools.js'; import {bus} from '../js/core/bus.js';
const jr=(json,status=200)=>({ok:status<400,status,json,text:''});
const FORECAST={current:{temperature_2m:71.6,apparent_temperature:70.1,weather_code:1,wind_speed_10m:6.2,precipitation:0,is_day:1},daily:{time:['2026-11-29','2026-11-30'],weather_code:[1,63],temperature_2m_max:[73.2,60.4],temperature_2m_min:[50.1,44.9],precipitation_probability_max:[5,80]}};
const GEO={results:[{name:'Palmyra',admin1:'New York',country_code:'US',latitude:43.06,longitude:-77.23},{name:'Palmyra',admin1:'Pennsylvania',country_code:'US',latitude:40.31,longitude:-76.59},{name:'Palmyra',admin1:'Virginia',country_code:'US',latitude:37.86,longitude:-78.26}]};
test('weather: geocodes "City, ST" to the right state, parses Open-Meteo, honours units, reports vibe; errors are explained',async()=>{
  const urls=[]; const fetcher=async u=>{ urls.push(u); return u.includes('geocoding')?jr(GEO):jr(FORECAST); }; const r=await rig5(); r.pm.register(createWeather({fetcher}));
  await r.pm.setConfig('weather',{place:'Palmyra, PA'}); const c=await r.pm.connect('weather'); assert.equal(c.ok,true); assert.equal(c.detail,'Palmyra, Pennsylvania, US'); assert.equal(r.pm.conf('weather').config.lat,40.31);
  const x=await r.tools.run('weather_get',{days:2}); assert.equal(x.ok,true); assert.equal(x.now.temp,72); assert.equal(x.now.conditions,'mostly clear'); assert.equal(x.units,'°F'); assert.equal(x.days[1].conditions,'rain'); assert.equal(x.days[1].rain_chance,80); assert.equal(x.vibe,'sunny'); assert.match(urls.at(-1),/temperature_unit=fahrenheit.*forecast_days=2/);
  await r.pm.setConfig('weather',{units:'metric'}); await r.tools.run('weather_get',{}); assert.match(urls.at(-1),/celsius/); assert.match(urls.at(-1),/latitude=40.31/);
  const other=await r.tools.run('weather_get',{place:'Palmyra'}); assert.equal(other.place,'Palmyra, New York, US'); 
  const bad=await rig5(); bad.pm.register(createWeather({fetcher:async()=>jr({results:[]})})); assert.match((await bad.tools.run('weather_get',{})).error,/No location set/); assert.match((await bad.tools.run('weather_get',{place:'Atlantis'})).error,/couldn't find/);
  const down=await rig5(); down.pm.register(createWeather({fetcher:async()=>({ok:false,status:0,json:null})})); await down.pm.setConfig('weather',{lat:1,lon:2}); assert.match((await down.tools.run('weather_get',{})).error,/Could not reach/);
  assert.equal(describeCode(95),'thunderstorm'); assert.equal(describeCode(12345),'unknown conditions'); assert.equal(mood(95,0,1),'hot'); assert.equal(mood(20,3,1),'cold'); assert.equal(mood(60,63,1),'rain'); assert.equal(mood(60,73,1),'snow'); assert.equal(mood(70,2,1),'mild');
});
test('planner: local to-dos + reminders always; calendar/weather only when connected AND permitted',async()=>{
  const now=new Date(2026,10,29,9,0).getTime(), tasks={todos:async()=>[{id:1,text:'buy milk',done:false},{id:2,text:'old',done:true}],reminders:async()=>[{text:'call mom',due:new Date(2026,10,29,17,0).getTime(),fired:false},{text:'tomorrow',due:new Date(2026,10,30,9).getTime(),fired:false}]};
  const r=await rig5(); r.pm.now=()=>now; r.pm.register(createPlanner({tasks})); let x=await r.tools.run('day_overview',{}); assert.equal(x.ok,true); assert.deepEqual(x.todos_open,[{id:1,text:'buy milk'}]); assert.equal(x.reminders_today.length,1); assert.match(x.reminders_today[0].at,/5:00/); assert.ok(x.missing.some(m=>m.startsWith('calendar')));
  const {startMockGoogle,fakeAuth}=await import('./mockgmail.js'); const g=await startMockGoogle(), auth=fakeAuth(); r.pm.register(createGoogle({auth,base:g.base})); r.pm.register(createWeather({fetcher:async u=>u.includes('geocoding')?jr(GEO):jr(FORECAST)}));
  await r.pm.setConfig('google',{clientId:'c'}); await r.pm.connect('google'); await r.pm.setConfig('weather',{place:'Palmyra, PA'}); await r.pm.connect('weather');
  x=await r.tools.run('day_overview',{}); assert.deepEqual(x.calendar_today.map(e=>e.title),['Standup','Holiday']); assert.equal(x.weather.high,73); assert.equal(x.missing.length,0);
  await r.pm.setPerm('google','cal.read',false); x=await r.tools.run('day_overview',{}); assert.ok(!x.calendar_today,'planner respects the calendar permission'); assert.ok(x.missing.some(m=>m.startsWith('calendar')));
});
test('router: only the groups a message needs are sent; sticky follow-ups; previous reply helps short answers; core is tiny',async()=>{
  const r=await rig5(); r.pm.register(createHomeAssistant()); r.pm.register(createGoogle()); r.pm.register(createWeather()); const R=r.router;
  const names=t=>[...R.select(t).names].sort(); assert.deepEqual(names('hello there how are you'),['recall','remember','request_tools']);
  assert.ok(names('turn on my bedroom lights').includes('lights_control')); assert.ok(!names('turn on my bedroom lights').includes('email_search')); assert.ok(names('do I have any important emails?').includes('email_search')); assert.ok(names("what's the weather like").includes('weather_get'));
  assert.ok(names('remind me at 5 pm').includes('set_reminder')); assert.ok(names('add milk to my shopping list').includes('add_todo')); assert.ok(names('make a txt file of that').includes('create_file')); assert.ok(names('make the room feel cozy').includes('lights_control'));
  R.select('turn on the lights'); R.noteUse('lights_control'); assert.ok(names('and make it brighter please').includes('lights_control'),'follow-up in the same conversation keeps the group'); for(let i=0;i<5;i++) R.select('unrelated chat '+i); assert.ok(!names('and now something else entirely').includes('lights_control'),'sticky expires');
  assert.ok([...R.select('yes do it',{prev:'Want me to turn the lights off?'}).names].includes('lights_control')); assert.ok(![...R.select('yes do it this very long sentence here now',{prev:'Want me to turn the lights off?'}).names].includes('lights_control'),'prev only helps short replies');
  const spec=n=>JSON.stringify(r.tools.specs(R.select(n).names)).length, all=JSON.stringify(r.tools.specs()).length; assert.ok(spec('hello')<1200,'idle chat schema chars '+spec('hello')); assert.ok(spec('hello')<all/4,`core ${spec('hello')} vs all v5 tools ${all}`);
  assert.match(R.promptLine(),/homeassistant \(.*\); email \(.*\); calendar/); assert.ok(R.promptLine().length<700,'prompt line is short: '+R.promptLine().length);
  for(const [id,g] of Object.entries(V4_GROUPS)){ assert.ok(g.tools.length&&g.re&&g.desc,id); }
});
test('request_tools: discovery adds a group for the rest of the turn; unknown groups are rejected; result is meta (not counted as an action)',async()=>{
  const r=await rig5(); r.pm.register(createHomeAssistant()); let x=await r.tools.run('request_tools',{groups:['homeassistant','bogus']}); assert.equal(x.ok,true); assert.equal(x.meta,true); assert.ok(x.tools.includes('lights_control')); assert.deepEqual(x.unknown,['bogus']);
  x=await r.tools.run('request_tools',{groups:['nope']}); assert.equal(x.ok,false); assert.match(x.error,/Available: .*homeassistant/); assert.equal((await r.tools.run('request_tools',{})).ok,false);
});
test('manager: registration rules, activity events, permission defaults persist, config persists across reload',async()=>{
  const r=await rig5(); const ev=[]; const off=bus.on('plugin:activity',e=>ev.push(e)); let ran=0;
  const mk=id=>({id,name:'Demo '+id,permissions:[{id:'a.read',label:'Read stuff',default:true},{id:'a.write',label:'Write stuff',default:false}],fields:[{key:'k',secret:true}],hint:/demo/,enabledByDefault:true,
    tools:[{name:id+'_read',perm:'a.read',description:'x',parameters:{type:'object',properties:{}},activity:()=>'reading',run:async()=>{ ran++; return {ok:true,summary:'did read'}; }},{name:id+'_write',perm:'a.write',description:'y',parameters:{type:'object',properties:{}},run:async()=>({ok:true})}]});
  r.pm.register(mk('demo')); assert.throws(()=>r.pm.register(mk('demo'))); assert.throws(()=>r.pm.register({id:'x'}));
  assert.equal((await r.tools.run('demo_read',{})).ok,true); assert.equal((await r.tools.run('demo_write',{})).needs,'permission'); assert.equal(ran,1);
  assert.deepEqual(ev.map(e=>e.text),['reading','✓ did read','Demo demo: blocked (permission)']); assert.equal(ev[0].phase,'start'); assert.equal(ev[1].ok,true);
  await r.pm.setPerm('demo','a.write',true); assert.equal((await r.tools.run('demo_write',{})).ok,true); r.pm.secrets.set('demo.k','secret'); await r.pm.setConfig('demo',{x:1});
  const pm2=new Plugins({tools:new Tools(r.actionlog),router:new Router(),store:r.store,secrets:r.pm.secrets}); await pm2.load(); pm2.register(mk('demo')); assert.equal(pm2.conf('demo').perms['a.write'],true,'saved grant survives reload (defaults never overwrite it)'); assert.equal(pm2.conf('demo').config.x,1);
  await pm2.disconnect('demo'); assert.equal(pm2.secrets.has('demo.k'),false); off();
});
