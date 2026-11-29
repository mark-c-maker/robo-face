// Tiny pub/sub. Modules talk through events instead of importing each other.
export class Bus{
  constructor(){ this.h=new Map(); }
  on(type,fn){ if(!this.h.has(type)) this.h.set(type,new Set()); this.h.get(type).add(fn); return ()=>this.off(type,fn); }
  off(type,fn){ this.h.get(type)?.delete(fn); }
  emit(type,data){
    for(const fn of [...(this.h.get(type)||[]),...(this.h.get('*')||[])]){
      try{ fn(data,type); }catch(e){ console.error('[bus]',type,e); }
    }
  }
}
export const bus=new Bus();
