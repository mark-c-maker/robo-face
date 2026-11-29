import {freshStore} from './helpers.js';
import {ActionLog} from '../js/core/actionlog.js'; import {Memory} from '../js/memory/memory.js'; import {Convo} from '../js/memory/convo.js';
import {Tools} from '../js/brain/tools.js'; import {Brain} from '../js/brain/ai.js'; import {registerAll} from '../js/skills/register.js';
import {Tasks,Notes} from '../js/skills/tasks.js'; import {Files} from '../js/skills/files.js'; import {Mood} from '../js/persona/mood.js'; import {Proactive} from '../js/persona/proactive.js';
export async function rig({key='gsk_test',model=''}={}){
  const store=await freshStore(), actionlog=new ActionLog(store), memory=new Memory(store), convo=new Convo(store), tasks=new Tasks(store), notes=new Notes(store), files=new Files(store);
  const mood=new Mood({store}), proactive=new Proactive({store}), tools=new Tools(actionlog);
  registerAll({tools,memory,tasks,notes,files,convo,proactive,getKey:()=>key,getModel:()=>model});
  const brain=new Brain({tools,memory,convo,mood,key:()=>key,model:()=>model,moves:()=>['laugh','cry']});
  return {store,actionlog,memory,convo,tasks,notes,files,mood,proactive,tools,brain};
}
export const flush=()=>new Promise(r=>setTimeout(r,20));
