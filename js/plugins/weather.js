// Weather via Open-Meteo (free, no account, no API key). Only a place name or coordinates leave the device; nothing else.
import {http} from './http.js';
export const WMO={0:'clear sky',1:'mostly clear',2:'partly cloudy',3:'overcast',45:'fog',48:'icy fog',51:'light drizzle',53:'drizzle',55:'heavy drizzle',56:'freezing drizzle',57:'freezing drizzle',61:'light rain',63:'rain',65:'heavy rain',66:'freezing rain',67:'freezing rain',71:'light snow',73:'snow',75:'heavy snow',77:'snow grains',80:'light showers',81:'showers',82:'violent showers',85:'snow showers',86:'heavy snow showers',95:'thunderstorm',96:'thunderstorm with hail',99:'thunderstorm with hail'};
export const describeCode=c=>WMO[c]||'unknown conditions';
const US={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
export const mood=(tempF,code,isDay)=>code>=95?'storm':[61,63,65,66,67,80,81,82].includes(code)?'rain':[71,73,75,77,85,86].includes(code)?'snow':tempF>=90?'hot':tempF<=28?'cold':(code<=1&&isDay&&tempF>=65&&tempF<=88)?'sunny':'mild';
export function createWeather({fetcher=http,geo='https://geocoding-api.open-meteo.com/v1/search',api='https://api.open-meteo.com/v1/forecast'}={}){
  let ctx=null;
  const W={
    async geocode(text){ const [name,rest]=String(text||'').split(',').map(s=>s.trim()); if(!name) return {ok:false,error:'Which place?'};
      const r=await fetcher(`${geo}?name=${encodeURIComponent(name)}&count=10&language=en&format=json`); if(!r.ok) return {ok:false,error:r.status===0?'Could not reach the weather service.':`Weather lookup failed (HTTP ${r.status}).`};
      let list=r.json?.results||[]; if(rest){ const want=(US[rest.toUpperCase()]||rest).toLowerCase(); const f=list.filter(x=>String(x.admin1||'').toLowerCase()===want||String(x.country||'').toLowerCase()===want||String(x.country_code||'').toLowerCase()===want); if(f.length) list=f; }
      const x=list[0]; if(!x) return {ok:false,error:`I couldn't find a place called "${text}".`}; return {ok:true,lat:x.latitude,lon:x.longitude,label:[x.name,x.admin1,x.country_code].filter(Boolean).join(', ')}; },
    async get({place,days=3}={}){
      let lat,lon,label; if(place){ const g=await W.geocode(place); if(!g.ok) return g; ({lat,lon,label}=g); } else { lat=ctx.cfg.lat; lon=ctx.cfg.lon; label=ctx.cfg.label; }
      if(lat==null||lon==null) return {ok:false,error:'No location set. Tell me a city, or set one under Services → Weather.'};
      const us=(ctx.cfg.units||'us')==='us', n=Math.max(1,Math.min(7,days));
      const u=`${api}?latitude=${lat}&longitude=${lon}&current=temperature_2m,apparent_temperature,weather_code,wind_speed_10m,precipitation,is_day&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset&temperature_unit=${us?'fahrenheit':'celsius'}&wind_speed_unit=${us?'mph':'kmh'}&precipitation_unit=${us?'inch':'mm'}&timezone=auto&forecast_days=${n}`;
      const r=await fetcher(u); if(!r.ok||!r.json?.current) return {ok:false,error:r.status===0?'Could not reach the weather service.':`Weather service answered HTTP ${r.status}.`};
      const c=r.json.current, d=r.json.daily||{}, T=us?'°F':'°C', tf=v=>us?v:v*9/5+32;
      const list=(d.time||[]).map((date,i)=>({date,high:Math.round(d.temperature_2m_max[i]),low:Math.round(d.temperature_2m_min[i]),conditions:describeCode(d.weather_code[i]),rain_chance:d.precipitation_probability_max?.[i]??undefined}));
      return {ok:true,place:label||`${lat},${lon}`,units:T,now:{temp:Math.round(c.temperature_2m),feels_like:Math.round(c.apparent_temperature),conditions:describeCode(c.weather_code),wind:Math.round(c.wind_speed_10m)+(us?' mph':' km/h'),is_day:!!c.is_day},days:list,vibe:mood(tf(c.temperature_2m),c.weather_code,c.is_day),
        summary:`${Math.round(c.temperature_2m)}${T} and ${describeCode(c.weather_code)} in ${label||'your area'}`}; },
  };
  return {id:'weather',name:'Weather',icon:'⛅',description:'current weather and forecast (Open-Meteo, no account)',enabledByDefault:true,
    hint:/weather|forecast|temperature|\brain(ing|y)?\b|snow(ing)?\b|umbrella|jacket|coat|how (hot|cold|warm)|sunny|windy|outside/i,
    permissions:[],fields:[{key:'place',label:'Home location',type:'text',config:true,placeholder:'Palmyra, PA'},{key:'units',label:'Units',type:'select',config:true,options:['us','metric']}],
    tools:[{name:'weather_get',description:'Current weather and forecast for a place (default: the home location). Use for weather, what to wear, umbrella questions.',parameters:{type:'object',properties:{place:{type:'string',description:'city, optional'},days:{type:'integer',description:'1-7'}}},activity:a=>`⛅ weather ${a.place||''}`.trim(),run:a=>W.get(a)}],
    init(c){ ctx=c; },
    async connect(c){ if(!c.cfg.place) return {ok:false,error:'Type a city first.'}; const g=await W.geocode(c.cfg.place); if(!g.ok) return g; await c.setCfg({lat:g.lat,lon:g.lon,label:g.label}); return {ok:true,detail:g.label}; },
    api:{get:a=>W.get(a),geocode:t=>W.geocode(t)}};
}
