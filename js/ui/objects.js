// "Learned objects" block appended to the Memory tab (the v4 R.memory is wrapped, not edited). Object names, places and details are typed or
// spoken by people, so they only ever become text nodes via ext.h; a thumbnail is shown only if it is a well-formed image data URL made on this phone.
const THUMB=/^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/;
const date=t=>t?new Date(t).toLocaleDateString([],{month:'short',day:'numeric',year:'numeric'}):'';
export function download(name,text,doc=document){
  try{ const u=URL.createObjectURL(new Blob([text],{type:'application/json'})), a=doc.createElement('a'); a.href=u; a.download=name; doc.body.append(a); a.click(); a.remove(); setTimeout(()=>URL.revokeObjectURL(u),8000); return true; }
  catch(e){ console.warn('[objects] export',e); return false; }
}
export function installObjectsSection(F,api,{dl=download}={}){
  const ext=F.ext, {R,h}=ext; if(!R||!h) return null;
  const toast=m=>{ try{ (ext.toast||F.ui?.toast)?.(m); }catch{} }, confirm=q=>(ext.confirm||F.ui?.confirm||(async()=>false))(q), rerender=()=>ext.render?.();
  const S=R._ob||(R._ob={edit:null});
  const B=(label,aria,fn,cls='')=>h('button',{class:'ob-btn '+cls,'aria-label':aria,title:aria,onclick:fn},label);
  const editor=o=>{
    const n=h('input',{value:o.name,'aria-label':'Name',maxlength:'40',autocomplete:'off'}), l=h('input',{value:o.home||'',placeholder:'Where it goes (optional)','aria-label':'Where it goes',maxlength:'80'}),
      d=h('input',{value:o.details||'',placeholder:'Details (optional)','aria-label':'Details',maxlength:'200'});
    const save=async()=>{ const r=await api.update({id:o.id,name:o.name,new_name:n.value.trim()!==o.name?n.value:undefined,location:l.value,details:d.value}); toast(r.ok?'Saved':r.error); if(r.ok){ S.edit=null; rerender(); } };
    return h('div',{class:'ob-edit'},h('label',{class:'fld'},'Name',n),h('label',{class:'fld'},'Where it goes',l),h('label',{class:'fld'},'Details',d),
      h('div',{class:'ob-acts'},B('Save','Save changes',save,'primary'),B('Cancel','Cancel editing',()=>{ S.edit=null; rerender(); })));
  };
  const item=o=>h('div',{class:'ob-item'},
    o.thumb&&THUMB.test(o.thumb)?h('img',{class:'ob-thumb',src:o.thumb,alt:'',width:'44',height:'44'}):h('div',{class:'ob-thumb none','aria-hidden':'true'},'?'),
    h('div',{class:'ob-main'},h('div',{class:'t'},o.name),h('div',{class:'dim'},[o.home?'goes in '+o.home:'no place set',o.desc,'learned '+date(o.ts)].filter(Boolean).join(' · ')),o.details?h('div',{class:'dim'},o.details):null,o.weak?h('div',{class:'ob-weak'},'weak snapshot: may not be recognised'):null),
    h('div',{class:'ob-acts'},B('✎','Edit '+o.name,()=>{ S.edit=o.id; rerender(); }),B('🗑','Delete '+o.name,async()=>{ if(await confirm(`Forget your ${o.name}?`)){ const r=await api.forget({id:o.id,name:o.name}); toast(r.ok?'Forgotten':r.error); rerender(); } })));
  async function section(){
    await api.ready; const objs=await api.mem.all(), cfg=api.cfg, w=await api.water();
    const goal=h('input',{type:'number',min:'1',max:'30',value:String(cfg.goal),'aria-label':'Daily water goal',class:'ob-num'}); goal.onchange=async()=>{ const v=+goal.value; if(!Number.isInteger(v)||v<1||v>30){ toast('Goal must be 1 to 30'); return; } await api.setCfg({goal:v}); toast('Goal saved'); };
    const chk=(key,label)=>{ const cb=h('input',{type:'checkbox',checked:!!cfg[key],'aria-label':label}); cb.onchange=()=>api.setCfg({[key]:cb.checked}); return h('label',{class:'ob-chk'},cb,h('span',{},label)); };
    return [h('section',{class:'ob'},h('h4',{},'Learned objects'),
      h('p',{class:'dim'},'Show LOOI a thing and say "this is my …". It keeps a tiny picture and colours on this phone only.'),
      objs.length?objs.map(o=>S.edit===o.id?editor(o):item(o)):h('p',{class:'dim'},'None yet.'),
      h('div',{class:'ob-acts'},objs.length?B('Export JSON','Export learned objects as JSON',async()=>{ if(!dl('looi-objects.json',await api.exportJSON())) toast('Export failed'); }):null),
      chk('recognize','Ask "Is that your …?" when I think I recognise one (rarely)'),
      h('h4',{},'Water buddy'),chk('water','Count drink pickups'),
      h('label',{class:'ob-chk'},'Daily goal ',goal),
      h('p',{class:'dim'},`Today: ${w.count} of ${cfg.goal}. LOOI counts lifts of a cup or bottle while the camera is on, not sips or amounts.`))];
  }
  const orig=R.memory; if(orig?.__ob) return {section};
  R.memory=async(...a)=>{ const base=orig?await orig(...a):[]; let extra=[]; try{ extra=await section(); }catch(e){ console.warn('[objects] section',e); } return [].concat(base,extra); };
  R.memory.__ob=true;
  return {section};
}
