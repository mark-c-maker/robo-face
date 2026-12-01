// Gesture games UI: the on-face overlay (countdown, reveal, Simon instruction, timer bar, ✕) and the ☰ Games tab (launch, rules, records).
// All text goes in through textContent; the overlay sits above the bottom bar so the face stays visible (eyes view) and above the chat panel (chat view).
export const GEST={Closed_Fist:{icon:'✊',name:'fist'},Open_Palm:{icon:'✋',name:'open hand'},Pointing_Up:{icon:'☝️',name:'one finger'},Thumb_Up:{icon:'👍',name:'thumbs up'},
  Thumb_Down:{icon:'👎',name:'thumbs down'},Victory:{icon:'✌️',name:'peace sign'},ILoveYou:{icon:'🤟',name:'rock on'}};
const mk=(doc,tag,cls,...kids)=>{ const e=doc.createElement(tag); if(cls) e.className=cls; for(const k of kids) if(k!=null) e.append(k.nodeType?k:doc.createTextNode(String(k))); return e; };

// createOverlay(doc,{onQuit}) -> {el, set(patch), hide(), visible, state}
// patch keys: title, score, big, msg, see (strings), reveal {you,looi,outcome:'win'|'lose'|'tie'}|null, bar {ms}|null, actions [{label,fn,primary}]
export function createOverlay(doc,{onQuit}={}){
  const E=(...a)=>mk(doc,...a);
  const title=E('span','gm-title'), score=E('span','gm-score'), x=E('button','gm-x','✕');
  x.type='button'; x.setAttribute('aria-label','Quit game'); x.title='Quit game'; x.onclick=()=>onQuit?.();
  const big=E('div','gm-big'); big.setAttribute('aria-live','assertive');
  const you=E('span','gm-emo'), looi=E('span','gm-emo');
  const youC=E('div','gm-hand you',you,E('small','','You')), looiC=E('div','gm-hand looi',looi,E('small','','LOOI'));
  const reveal=E('div','gm-reveal',youC,E('span','gm-vs','vs'),looiC); reveal.hidden=true;
  const msg=E('p','gm-msg'); msg.setAttribute('aria-live','polite');
  const see=E('div','gm-see'), fill=E('i'), bar=E('div','gm-bar',fill); bar.hidden=true;
  const acts=E('div','gm-acts');
  const root=E('div','gm-ov',E('div','gm-top',title,score,x),big,reveal,msg,bar,see,acts);
  root.id='gameov'; root.setAttribute('role','dialog'); root.setAttribute('aria-label','Game'); root.hidden=true; doc.body.append(root);
  const S={};
  const text={title,score,big,msg,see};
  function set(p){
    for(const [k,v] of Object.entries(p||{})){
      if(text[k]){ if(S[k]!==v){ S[k]=v; text[k].textContent=v??''; } continue; }
      S[k]=v;
      if(k==='reveal'){ reveal.hidden=!v; if(v){ you.textContent=v.you||'?'; looi.textContent=v.looi||'?'; reveal.dataset.outcome=v.outcome||''; youC.classList.toggle('won',v.outcome==='win'); looiC.classList.toggle('won',v.outcome==='lose'); } }
      else if(k==='bar'){ bar.hidden=!v; if(v){ fill.style.transition='none'; fill.style.width='100%'; void fill.offsetWidth; fill.style.transition=`width ${Math.max(0,v.ms|0)}ms linear`; fill.style.width='0%'; } } // restart the CSS countdown
      else if(k==='actions'){ acts.replaceChildren(...(v||[]).map(a=>{ const b=E('button','gm-btn'+(a.primary?' primary':''),a.label); b.type='button'; b.onclick=()=>a.fn?.(); return b; })); }
    }
    if(root.hidden){ root.hidden=false; doc.body.classList.add('game-on'); }
  }
  function hide(){ root.hidden=true; doc.body.classList.remove('game-on'); }
  return {el:root,set,hide,state:S,get visible(){ return !root.hidden; }};
}

const RULES={
  rps:['Rock ✊ (fist) beats scissors, scissors ✌️ (peace sign) beats paper, paper ✋ (open hand) beats rock.','Hold your hand up to the camera and throw on “Shoot!”. LOOI picks its move before the countdown and shows it together with yours.','If LOOI can’t see your hand clearly, nobody scores and you go again.'],
  simon:['Copy the hand sign only when LOOI says “Simon says”.','Signs: one finger ☝️, thumbs up 👍, thumbs down 👎, fist ✊, open hand ✋, peace sign ✌️, rock on 🤟.','Every 3 correct answers is a new level with less time. From level 4 there are trick commands. You have 3 lives.'],
};
export function installGamesTab(F,api){
  const ext=F.ext, {R,TABS,h}=ext; if(!TABS.some(t=>t[0]==='games')) TABS.push(['games','Games']);
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} };
  const S=R._gm||(R._gm={rounds:0});
  const B=(label,aria,fn,cls='')=>h('button',{class:'gm-btn '+cls,'aria-label':aria,title:aria,onclick:fn},label);
  const go=kind=>async()=>{ ext.close?.(); const r=await api.start(kind,{rounds:kind==='rps'?S.rounds:0}); if(!r.ok&&r.needs!=='camera') toast(r.error); };
  const rules=k=>h('details',{class:'gm-rules'},h('summary',{},'How to play'),h('ul',{},RULES[k].map(t=>h('li',{},t))));
  R.games=async()=>{
    await api.ready; const st=api.stats(), r=st.rps, s=st.simon;
    const len=h('select',{'aria-label':'Match length'},[[0,'Keep playing'],[3,'Best of 3'],[5,'Best of 5'],[7,'Best of 7']].map(([v,l])=>h('option',{value:v,selected:S.rounds===v},l)));
    len.onchange=()=>{ S.rounds=+len.value||0; };
    const cam=F.vision?.on?null:h('p',{class:'gm-note'},'📷 These games use the camera to read your hand sign. It will ask to turn the camera on.');
    const live=api.active?h('div',{class:'gm-live',role:'status'},h('span',{},`Playing ${api.game==='rps'?'rock paper scissors':'Simon says'}…`),B('Stop','Stop the game',()=>{ api.stop('button'); ext.render?.(); },'sm')):null;
    return [h('div',{class:'gm-tab'},live,cam,
      h('div',{class:'gm-card'},h('div',{class:'gm-card-h'},h('span',{class:'gm-ico','aria-hidden':'true'},'✊✋✌️'),h('b',{},'Rock Paper Scissors')),
        h('div',{class:'gm-row'},len,B('Play','Play rock paper scissors',go('rps'),'primary')),
        h('div',{class:'gm-stats'},h('span',{},`Best win streak: ${r.bestStreak}`),h('span',{},`Record: ${r.won} won · ${r.lost} lost · ${r.tied} tied`)),rules('rps')),
      h('div',{class:'gm-card'},h('div',{class:'gm-card-h'},h('span',{class:'gm-ico','aria-hidden':'true'},'👍☝️🤟'),h('b',{},'Simon Says')),
        h('div',{class:'gm-row'},B('Play','Play Simon says',go('simon'),'primary')),
        h('div',{class:'gm-stats'},h('span',{},`Best score: ${s.best}`),h('span',{},`Highest level: ${s.bestLevel}`),h('span',{},`Games: ${s.played}`)),rules('simon')),
      h('p',{class:'dim'},'Or just say “let’s play rock paper scissors” or “play Simon says”. Tap ✕ or say “stop” to quit any time.'),
      h('p',{class:'dim'},'The camera picture stays on this phone: the games only use the name of the hand sign the on-device model sees.'),
      h('div',{class:'gm-row'},B('Reset scores','Reset game scores',async()=>{ if(await (ext.confirm||F.ui?.confirm)?.('Reset all game scores and best streaks?')){ await api.resetStats(); toast('Scores reset'); ext.render?.(); } },'sm')))];
  };
  return {key:'games'};
}
