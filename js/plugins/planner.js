// Planner: one tool that gathers everything needed to answer "what does my day look like?" / "what should I work on next?".
// It reads local to-dos and reminders always, and calendar/weather only if those plugins are connected AND permitted (it goes through the same permission check as the AI does).
export function createPlanner({tasks}){
  const day=(ms,now)=>{ const a=new Date(now), s=new Date(a.getFullYear(),a.getMonth(),a.getDate()).getTime(); return ms>=s&&ms<s+864e5; };
  const overview=async(a,ctx)=>{
    const now=ctx.now(), m=ctx.manager, out={ok:true,now:new Date(now).toLocaleString([],{weekday:'long',month:'long',day:'numeric',hour:'numeric',minute:'2-digit'}),missing:[]};
    out.todos_open=(await tasks.todos()).filter(t=>!t.done).slice(0,12).map(t=>({id:t.id,text:t.text}));
    out.reminders_today=(await tasks.reminders()).filter(r=>!r.fired&&day(r.due,now)).slice(0,10).map(r=>({text:r.text,at:new Date(r.due).toLocaleTimeString([],{hour:'numeric',minute:'2-digit'})}));
    const g=m.get('google'); if(g&&!m.precheck(g,{perm:'cal.read'})){ const e=await g.api.events({range:'today'}); if(e.ok) out.calendar_today=e.events; else out.missing.push('calendar: '+e.error); } else out.missing.push('calendar (not connected)');
    const w=m.get('weather'); if(w&&!m.precheck(w,{})){ const x=await w.api.get({days:1}); if(x.ok) out.weather={summary:x.summary,high:x.days[0]?.high,low:x.days[0]?.low,rain_chance:x.days[0]?.rain_chance}; else out.missing.push('weather: '+x.error); } else out.missing.push('weather (no location)');
    out.summary=`${out.todos_open.length} open to-dos, ${out.reminders_today.length} reminders today${out.calendar_today?`, ${out.calendar_today.length} calendar events`:''}`; return out; };
  return {id:'planner',name:'Daily planner',icon:'🗓️',description:'combines to-dos, reminders, calendar and weather',enabledByDefault:true,
    hint:/my day|plan (my|the|today)|daily|briefing|what should i (work on|do)|work on next|what'?s (on|up) (today|tomorrow)|good morning|agenda|today'?s/i,
    permissions:[],fields:[],tools:[{name:'day_overview',description:'Everything needed to plan the day: open to-dos, reminders today, calendar events and weather (when connected). Then YOU summarize and suggest what to do next.',parameters:{type:'object',properties:{}},activity:()=>'🗓️ looking at your day',run:overview}],api:{overview}};
}
