// HOOK POINT: all hardware goes through here. The AI, animations and touch only ever call sendToHub(); nothing else knows about the Mindstorms hub.
// Today the transport just logs/simulates. Later, swap in Web Bluetooth + Pybricks with setTransport() without touching any other module.
import {bus} from './core/bus.js';
export const COMMANDS=['spin','forward','back','left','right','nod','shake','stop','dance','wiggle','turn'];
let transport={name:'log-only (simulated)',async send(cmd){ console.log('[hub]',cmd); return true; }};
const hist=[], lastAt=new Map();
export const setTransport=t=>{ transport=t; };
export const hubName=()=>transport.name;
export const hubHistory=()=>hist.slice();
// cmd: 'spin' or {name:'turn',angle:30}. Returns false if unknown or rate-limited (same command within 250 ms).
export function sendToHub(cmd,now=Date.now()){
  const c=typeof cmd==='string'?{name:cmd}:{...cmd};
  if(!COMMANDS.includes(c.name)) return Promise.resolve(false);
  if(now-(lastAt.get(c.name)||0)<250) return Promise.resolve(false);
  lastAt.set(c.name,now); c.ts=now; hist.push(c); while(hist.length>50) hist.shift();
  bus.emit('hub:cmd',c);
  return Promise.resolve(transport.send(c)).catch(e=>{ console.warn('[hub] transport error',e); return false; });
}
export const hub={send:sendToHub};
