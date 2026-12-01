// Sports tab (☰ sheet): live/today games, coming up, followed teams (search + add/remove), provider status and cheering settings.
// Team names, scores and status text come from ESPN (strangers): they only ever become text nodes via ext.h. Team colours are validated hex.
import {LEAGUES,SPORTS,view} from '../sports/espn.js';
const HEX=/^[0-9a-f]{6}$/i;
const time=t=>t?new Date(t).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'}):'—';
const day=t=>t?new Date(t).toLocaleString([],{weekday:'short',month:'short',day:'numeric',hour:'numeric',minute:'2-digit'}):'';
const every=ms=>ms==null?'':ms<60000?`every ${Math.round(ms/1000)} s`:ms<3600000?`every ${Math.round(ms/60000)} min`:'about hourly';
export const SPORTS_NOTE='Scores come from ESPN\'s public feed. It is unofficial (no account, no guarantee) and can lag TV by up to a minute. LOOI only watches while it is open and on screen: when the app is closed or the screen is off, it cannot cheer.';
export function installSportsTab(F,api){
  const ext=F.ext, {R,TABS,h}=ext; if(!TABS.some(t=>t[0]==='sports')) TABS.push(['sports','Sports']);
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} };
  const S=R._sp||(R._sp={q:'',league:'nfl',results:null,busy:false});
  const B=(label,aria,fn,cls='')=>h('button',{class:'sp-btn '+cls,'aria-label':aria,title:aria,onclick:fn},label);
  const dot=c=>h('span',{class:'sp-dot',style:HEX.test(c||'')?`background:#${c}`:null,'aria-hidden':'true'});
  const statusLine=st=>{ const s=api.settings().watch===false?'off':st.state;
    const txt=s==='off'?'Not watching (turned off below).':s==='paused'?'Paused: LOOI is in the background.':s==='idle'?'No teams to watch.':s==='error'?`Live scores unavailable: ${st.error||'ESPN did not answer'}. Retrying ${every(st.cadence)}.`:`Watching ${st.live?'a live game ':''}${every(st.cadence)}.`;
    return h('div',{class:'sp-status '+s,role:'status'},h('div',{},txt),h('div',{class:'dim'},`Updated ${st.lastOk?time(st.lastOk):'never'} · only while LOOI is open`)); };
  const card=g=>{ const v=g.v||view(g,g.team.id), t=g.team, a=g.away, hm=g.home, live=g.state==='in';
    const sc=x=>g.state==='pre'||g.completed===false&&g.state==='post'||x.score==null?'':String(x.score);
    const res=g.state==='post'?(g.completed===false?'Not played':v.won===true?'Won':v.won===false?'Lost':'Final'):null; // postponed/canceled
    return h('div',{class:'sp-game '+g.state},dot(t.color),
      h('div',{class:'sp-teams'},
        h('div',{class:'sp-line'+(v.home?'':' us')},h('span',{class:'sp-name'},a.short||a.name),v.possession&&live&&(v.home?'them':'us')===v.possession?h('span',{class:'sp-ball','aria-label':'has the ball'},'●'):null,h('b',{},sc(a))),
        h('div',{class:'sp-line'+(v.home?' us':'')},h('span',{class:'sp-name'},hm.short||hm.name),v.possession&&live&&(v.home?'us':'them')===v.possession?h('span',{class:'sp-ball','aria-label':'has the ball'},'●'):null,h('b',{},sc(hm)))),
      h('div',{class:'sp-meta'},h('div',{class:'sp-state'},live?'LIVE':res||day(g.start)),h('div',{class:'dim'},g.detail||''),g.situation?.downDistance&&live?h('div',{class:'dim'},g.situation.downDistance):null)); };
  const teamsBox=()=>{ const T=api.teams();
    return [h('h4',{},'Teams you follow'),T.length?T.map(t=>h('div',{class:'sp-row'},dot(t.color),h('div',{class:'sp-main'},h('div',{class:'t'},t.name),h('div',{class:'dim'},LEAGUES[t.league]?.label||t.league)),
      B('Remove','Stop following '+t.name,async()=>{ const r=await api.unfollow(t.league,t.id); toast(r.ok?'Removed '+r.removed:r.error); ext.render?.(); },'sm'))):h('p',{class:'dim'},'None yet.')]; };
  const searchBox=()=>{
    const q=h('input',{placeholder:'Find a team (e.g. Penn State)',value:S.q,'aria-label':'Team name',autocomplete:'off',enterkeyhint:'search'});
    const lg=h('select',{'aria-label':'League'},Object.entries(LEAGUES).map(([k,l])=>h('option',{value:k,selected:k===S.league},l.label)));
    const out=h('div',{class:'sp-results'});
    const draw=()=>{ const r=S.results; if(!r) return out.replaceChildren(); if(!r.ok) return out.replaceChildren(h('p',{class:'dim'},r.error)); if(!r.teams.length) return out.replaceChildren(h('p',{class:'dim'},'No team found in that league.'));
      out.replaceChildren(...r.teams.map(t=>h('div',{class:'sp-row'},dot(t.color),h('div',{class:'sp-main'},h('div',{class:'t'},t.name),h('div',{class:'dim'},`${t.abbr} · ${LEAGUES[t.league].label}`)),
        B('Follow','Follow '+t.name,async()=>{ const x=await api.follow(t); toast(x.ok?(x.already?'Already following '+x.following:'Following '+x.following):x.error); S.results=null; ext.render?.(); },'sm')))); };
    const go=async()=>{ S.q=q.value.trim(); S.league=lg.value; if(!S.q) return; out.replaceChildren(h('p',{class:'dim'},'Searching…')); S.results=await api.search(S.q,S.league); draw(); };
    q.onkeydown=e=>{ if(e.key==='Enter') go(); }; lg.onchange=()=>{ S.league=lg.value; }; draw();
    return [h('div',{class:'sp-search'},q,lg,B('Search','Search teams',go,'primary')),out]; };
  const settingsBox=()=>{ const c=api.settings(), set=p=>api.setSettings(p).then(()=>ext.render?.());
    const chk=(key,label,help)=>{ const cb=h('input',{type:'checkbox',checked:!!c[key],'aria-label':label}); cb.onchange=()=>set({[key]:cb.checked}); return h('label',{class:'sp-chk'},cb,h('span',{},label,help?h('small',{class:'dim'},help):null)); };
    const inten=h('select',{'aria-label':'Cheer intensity'},['low','normal','hype'].map(v=>h('option',{value:v,selected:v===c.intensity},v))); inten.onchange=()=>set({intensity:inten.value});
    const cd=h('input',{type:'number',min:'10',max:'600',step:'5',value:String(c.cooldown),'aria-label':'Seconds between cheers',inputmode:'numeric'}); cd.onchange=()=>{ const n=Math.round(Number(cd.value)); if(!Number.isFinite(n)) return; set({cooldown:Math.max(10,Math.min(600,n))}); };
    const sp=SPORTS.map(s=>{ const cb=h('input',{type:'checkbox',checked:c.sports[s]!==false,'aria-label':'Watch '+s}); cb.onchange=()=>set({sports:{[s]:cb.checked}}); return h('label',{class:'sp-chip'},cb,' ',s); });
    return [h('h4',{},'Cheering'),chk('watch','Watch live scores','Polls ESPN only while LOOI is open: every 20 s during a game, less often otherwise.'),chk('enabled','Cheer when we score'),chk('spoken','Say it out loud'),chk('visual','Animate (eyes in team colours)'),
      chk('majorOnly','Big moments only','Touchdowns, field goals, goals and final results.'),
      h('div',{class:'sp-pair'},h('label',{class:'fld'},'Intensity',inten),h('label',{class:'fld'},'Seconds between cheers',cd)),
      h('div',{class:'sp-chips'},sp),h('p',{class:'dim'},'Quiet hours and Do-not-disturb are respected: no talking then, only a silent animation.')]; };
  // only the live part redraws on watcher updates, so typing in the search box is never interrupted
  const draw=dyn=>{ const s=api.snapshot(), live=s.games.filter(g=>g.state!=='post'), fin=[...s.games.filter(g=>g.state==='post'),...(s.recent||[])];
    dyn.replaceChildren(statusLine(s.status),h('div',{class:'sp-actions'},B('Check now','Check scores now',()=>api.refresh(),'primary')),
      h('h4',{},'Live & today'),...(live.length?live.map(card):[h('p',{class:'dim'},'No followed team is playing right now.')]),
      ...(fin.length?[h('h4',{},'Latest results'),...fin.map(card)]:[]),...(s.upcoming.length?[h('h4',{},'Coming up'),...s.upcoming.map(card)]:[])); };
  R.sports=async()=>{ const dyn=h('div',{class:'sp-dyn'}); draw(dyn);
    const off=api.onUpdate(()=>{ if(!dyn.isConnected){ off(); return; } draw(dyn); });
    return [h('div',{class:'sp'},dyn,...teamsBox(),...searchBox(),...settingsBox(),h('h4',{},'About'),h('p',{class:'dim sp-note'},SPORTS_NOTE),
      h('p',{class:'dim sp-note'},'Want a phone notification when LOOI is closed? That needs a separate, optional helper (backend/sports-alerts in the project: a free Cloudflare Worker that pushes to the ntfy app). It is not part of this app and is not set up by default.'))]; };
  return {draw};
}
