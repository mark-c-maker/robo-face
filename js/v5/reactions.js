// Reactions: turns things that REALLY happened (a tool succeeded, the camera saw a change) into face moves and the occasional spoken line.
// Never claims anything itself: it only reacts to results. Respects the v4 director's rules (awake, idle, not speaking, 6 s gap) and the interruption policy for speech.
// Unprompted speech goes through the arbiter when one is given (contract rule 8: music/game context, Me-tab category weights, mute/sleep, then v4 proactive.decide);
// without one (v4-only tests, arbiter failed to start) it falls back to v4 proactive.decide directly.
// The "lights still on after you left" line shares the HA feature's arbiter key, so the two never speak the same offer twice within its cooldown.
const LIGHTS_KEY='ha:lights-nobody';
export function wireReactions({bus,choreo,pm,env,proactive,mood,face,tools=null,arbiter=null,now=Date.now,rng=Math.random,hour=()=>new Date().getHours(),mirror=true}){
  let last=0, lastGaze=0; const offs=[], blockedAt=new Map();
  const play=(id,o={})=>env.mode()!=='off'&&choreo.play(id,{src:'ai',silent:env.muted(),...o}).ok;
  const on=(t,f)=>offs.push(bus.on(t,f));
  const idle=()=>env.mode()==='awake'&&env.idle()&&!env.speaking();
  on('plugin:done',({plugin,tool,args,result})=>{
    if(plugin==='homeassistant'&&['lights_control','device_power','home_all_off','home_scene'].includes(tool)){
      if(result.ok===false) return void play('disappointed');
      const h=hour(), night=h>=21||h<5;
      if(result.power==='off') play(night?'winddown':'lights_off');
      else if(args.color||args.preset||args.warmth||args.change||args.brightness_pct!=null||tool==='home_scene') play('glow',{color:result.glow||undefined});
      else play('lights_on');
    }else if(plugin==='google'&&tool==='email_draft'&&result.ok&&result.draft_id&&tools){
      // a REAL Send button for the draft that was just saved. It goes through the normal tool (permission check + tap-only Yes/No showing the full email).
      const subj=String(result.subject||'').slice(0,60), id=result.draft_id;
      env.toast(`📧 Draft saved: "${subj}" to ${result.to||'?'}. Not sent yet.`,{label:'Send…',fn:async()=>{ const r=await tools.run('email_send_draft',{draft_id:id},{source:'user'});
        env.toast(r.ok?'✓ '+(r.summary||'Sent'):r.needs==='permission'?'Sending is switched off. Turn on "Send drafts" in ☰ → Services → Google, then tap Send again (or send it from Gmail → Drafts).':r.denied?'Not sent.':'✗ '+(r.error||'Not sent.')); }});
    }else if(plugin==='google'&&result.ok&&(tool==='email_search'&&result.important_unread>0||tool==='email_unanswered'&&result.count>0)) play('mailcall');
    else if(plugin==='weather'&&result.ok){ const id={hot:'overheated',cold:'shiver',snow:'shiver',sunny:'bask',storm:'startled'}[result.vibe]; if(id) play(id); }
  });
  on('action:log',e=>{ if(e.status!=='ok') return; if(e.tool==='complete_todo') play('checkmark'); else if(e.tool==='set_reminder') play('ticking'); });
  on('plugin:blocked',({id,needs})=>{ const t=now(); if(t-(blockedAt.get(id)||0)<30000) return; blockedAt.set(id,t); const pl=pm.get(id); if(!pl) return;
    if(needs==='signin') env.toast(`${pl.name}: sign in again`,{label:'Sign in',fn:()=>pm.connect(id).then(r=>env.toast(r.ok?'Signed in':r.error))}); else env.toast(`${pl.name} needs setup (menu → Services)`); });
  const R={
    onScene(e){
      const t=now(); if(!idle()||t-last<6000) return;
      const id=e.type==='pickup'?(e.cat==='drink'?'drinking':e.cat==='food'?'eating':e.cat==='book'?'readbook':(e.label==='cell phone'&&rng()<.35)?'jealous':null):e.type==='held_up'?'doubletake':e.type==='approach'?'tilt':e.type==='vanished'?'confused':null;
      const chatter=proactive?.cfg?.aiChatter!==false;   // v5.3 quiet helper: camera moves stay silent and never ask the AI for a comment
      if(!id||!choreo.play(id,{src:'vision',silent:env.muted()||!chatter}).ok) return; last=t;
      const say={held_up:`they are holding a ${e.label} up to your camera`,vanished:`the ${e.label} that had been sitting here a while just disappeared`}[e.type];
      if(!say||!chatter) return; const key='scene:'+e.type+e.label, ask=`[event: ${say}] (reply exactly [quiet] if it isn't worth saying aloud)`;
      if(arbiter?.offer) arbiter.offer({cat:'social',key,importance:.4,ask,label:say,cd:5*60000});
      else if(proactive.decide({key,pri:1,cd:5*60000}).action==='speak') env.askEvent(ask,say);
    },
    onGaze(g){ const t=now(); if(!g||t-lastGaze<200||!idle()||!choreo.idle) return; lastGaze=t; face.gaze((mirror?.5-g.cx:g.cx-.5)*1.8,(g.cy-.5)*1,600); },
    async onLeave(){ // you walked away: if lights are still on, OFFER to turn them off (the tap is the approval). Never does it on its own.
      const ha=pm.get('homeassistant'); if(!ha||pm.precheck(ha,{perm:'lights.control'})) return; const t=now(); if(t-(R._leftAt||0)<20*60000) return;
      const names=await ha.api.lightsOn(); if(!names.length) return; R._leftAt=t;
      env.toast(`💡 ${names.length} light(s) still on: ${names.slice(0,3).join(', ')}${names.length>3?'…':''}`,{label:'Turn off',fn:async()=>{ const r=await ha.api.allOff(); env.toast(r.ok?'Turned them off':(r.error||'Could not turn them off')); pm.note({id:'homeassistant',tool:'leave_prompt.all_off',text:(r.ok?'✓ ':'✗ ')+'lights off after you left (you tapped)',phase:'end',ok:r.ok}); }});
      const text='Hey, you left some lights on. Want them off?';
      if(arbiter?.offer) arbiter.offer({cat:'social',key:LIGHTS_KEY,importance:.4,text,emotion:'curious',cd:30*60000});
      else if(proactive.decide({key:'lights-away',pri:1,cd:30*60000}).action==='speak'&&!env.muted()) env.say(text,'curious');
    },
    stop(){ offs.forEach(f=>f()); },
  };
  return R;
}
