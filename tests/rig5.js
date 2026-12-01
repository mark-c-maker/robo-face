import {freshStore} from './helpers.js';
import {ActionLog} from '../js/core/actionlog.js'; import {Tools} from '../js/brain/tools.js'; import {Router} from '../js/plugins/router.js'; import {defineV4} from '../js/plugins/groups.js';
import {Plugins,makeSecrets} from '../js/plugins/manager.js';
// A bare Tools + Router + Plugins manager (no browser). sleep is instant so verification polling doesn't slow tests.
export async function rig5(){
  const store=await freshStore(), actionlog=new ActionLog(store), tools=new Tools(actionlog), router=defineV4(new Router());
  tools.register(router.requestTool());
  const pm=new Plugins({tools,router,store,secrets:makeSecrets('t'+Math.random()+'.'),sleep:()=>Promise.resolve()}); await pm.load();
  tools.confirmFn=async()=>true; const asked=[]; tools.confirmFn=async q=>{ asked.push(q); return true; };
  return {store,actionlog,tools,router,pm,asked};
}
