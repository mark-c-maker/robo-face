// OPTIONAL background alerts for LOOI sports. NOT part of the web app, NOT deployed or tested against the live services by the LOOI project.
// A Cloudflare Worker (free plan) runs this every minute from a cron trigger, polls the same unofficial ESPN endpoints the app uses and
// pushes a notification to an ntfy.sh topic you choose when a followed team scores, kicks off or finishes. The phone gets it via the ntfy app.
// The LOOI app itself never claims to watch while it is closed; this is a separate thing you set up yourself (see README.md).
// Parsing is shared with the app (relative import; wrangler bundles it). Endpoints: scoreboard + summary only, like the app (never teams/<id>).
import {LEAGUES,urls,ymdET,parseScoreboard,parseScoringPlays,view,describeScore,KIND_LABEL} from '../../js/sports/espn.js';
export const DEFAULT_TEAMS=[{league:'nfl',id:'21',name:'Eagles',location:'Philadelphia'},{league:'cfb',id:'213',name:'Penn State',location:'Penn State',group:'5'}];
const H=3600000;
export function teamsFrom(s){ try{ const t=JSON.parse(s||'null'); if(Array.isArray(t)) return t.filter(x=>LEAGUES[x?.league]&&/^\d{1,8}$/.test(String(x.id))).slice(0,8).map(x=>({league:x.league,id:String(x.id),name:String(x.name||x.id).slice(0,40),location:String(x.location||x.name||'').slice(0,40),group:/^\d{1,4}$/.test(String(x.group||''))?String(x.group):null})); }catch{} return DEFAULT_TEAMS; }
const latin=s=>String(s).replace(/[^\x20-\x7e]/g,'').slice(0,200); // HTTP header values (ntfy Title/Tags) must be plain ASCII
export async function push(env,fetcher,{title,message,tags='',priority=3}){
  const r=await fetcher(`https://ntfy.sh/${encodeURIComponent(env.NTFY_TOPIC)}`,{method:'POST',body:String(message).slice(0,3500),
    headers:{Title:latin(title),Tags:latin(tags),Priority:String(priority),...(env.NTFY_TOKEN?{Authorization:'Bearer '+env.NTFY_TOKEN}:{})}});
  return r.ok;
}
// One cron run. state (KV 'state'): {games:{id:{s,us,them,seen:[playIds],at}}}. KV is only written when something changed (free plan: 1,000 writes/day).
export async function run(env,{fetcher=(...a)=>fetch(...a),now=Date.now()}={}){
  if(!env.NTFY_TOPIC||String(env.NTFY_TOPIC).length<16) return {ok:false,error:'Set NTFY_TOPIC (a long random name) with wrangler secret put.'};
  const st=JSON.parse((await env.STATE.get('state'))||'{}'); st.games??={}; let dirty=false; const sent=[];
  const busy=Object.values(st.games).some(g=>g.s==='in'||g.s==='pre'&&g.start&&g.start-now<20*60000&&now-g.start<6*H);
  if(!busy&&new Date(now).getUTCMinutes()%15!==0) return {ok:true,skipped:true}; // between games: every 15 min is plenty
  const groups=new Map(); for(const t of teamsFrom(env.TEAMS)){ const k=t.league+'|'+(t.group||''); if(!groups.has(k)) groups.set(k,{league:t.league,group:t.group,teams:[]}); groups.get(k).teams.push(t); }
  for(const g of groups.values()){
    const r=await fetcher(urls.scoreboard(g.league,{date:ymdET(now),group:g.group})); if(!r.ok) continue; const games=parseScoreboard(await r.json(),g.league);
    for(const t of g.teams) for(const gm of games){ if(gm.home.id!==t.id&&gm.away.id!==t.id) continue;
      const v=view(gm,t.id), p=st.games[gm.id], opp=v.op.short||v.opponent, line=`${t.name} ${v.us}, ${opp} ${v.them}`;
      if(!p){ st.games[gm.id]={s:gm.state,us:v.us,them:v.them,seen:[],start:gm.start,at:now}; dirty=true; continue; } // first sighting = baseline
      if(p.s==='pre'&&gm.state==='in'){ sent.push({title:`${t.name}: game on`,message:`${t.name} vs ${v.opponent} has started.`,tags:'football',priority:3}); }
      if(gm.state!=='pre'&&(v.us>p.us||v.them>p.them)){
        let plays=null; try{ const s=await fetcher(urls.summary(g.league,gm.id)); if(s.ok) plays=parseScoringPlays(await s.json(),LEAGUES[g.league].sport); }catch{}
        const side=v.home?'home':'away', fresh=(plays||[]).filter(x=>!p.seen.includes(x.id)&&(x.side===side?(side==='home'?x.home:x.away)>p.us:(side==='home'?x.away:x.home)>p.them));
        for(const x of fresh){ const mine=x.side===side, us=side==='home'?x.home:x.away, them=side==='home'?x.away:x.home;
          sent.push({title:mine?`${t.name} ${KIND_LABEL[x.kind]||'score'}!`:`${opp} scored`,message:describeScore({teamName:t.name,location:t.location,mine,opponent:opp,kind:x.kind,points:x.points,us,them,eventLevel:true,playText:x.text}),tags:mine?'tada':'disappointed',priority:mine?4:2}); }
        if(!fresh.length) sent.push({title:v.us>p.us?`${t.location||t.name} scored`:`${opp} scored`,message:`${v.us>p.us?(t.location||t.name):opp} just scored! ${line}.`,tags:'football',priority:3}); // no event-level data: never name the play
        p.seen=[...p.seen,...(plays||[]).map(x=>x.id)].slice(-80);
      }
      if(gm.state==='post'&&gm.completed&&p.s!=='post') sent.push({title:v.won===true?`${t.name} WIN!`:v.won===false?`${t.name} lost`:`${t.name}: final`,message:`Final: ${line}.`,tags:v.won?'trophy':'checkered_flag',priority:v.won?4:3});
      if(p.s!==gm.state||p.us!==v.us||p.them!==v.them){ Object.assign(p,{s:gm.state,us:v.us,them:v.them,start:gm.start,at:now}); dirty=true; }
    }
  }
  for(const [id,g] of Object.entries(st.games)) if(now-g.at>3*24*H){ delete st.games[id]; dirty=true; }
  for(const m of sent) await push(env,fetcher,m).catch(()=>false);
  if(dirty) await env.STATE.put('state',JSON.stringify(st));
  return {ok:true,sent:sent.length};
}
export default {
  async scheduled(_ev,env,ctx){ ctx.waitUntil(run(env).catch(e=>console.log('sports-alerts run failed',String(e?.message||e)))); },
  async fetch(){ return new Response('LOOI sports alerts: cron-only worker. Nothing to see here.\n',{headers:{'content-type':'text/plain'}}); },
};
