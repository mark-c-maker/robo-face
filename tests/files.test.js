import test from 'node:test'; import assert from 'node:assert/strict';
import {freshStore} from './helpers.js'; import {Files,sanitizeName,toCSV,MAX_BYTES} from '../js/skills/files.js';
test('sanitizeName: safe names, forced extension, no path tricks',()=>{
  assert.equal(sanitizeName('Shopping List','txt'),'Shopping-List.txt'); assert.equal(sanitizeName('../../etc/passwd','md'),'etc_passwd.md');
  assert.equal(sanitizeName('notes.docx','txt'),'notes.txt'); assert.equal(sanitizeName('','csv'),'file.csv'); assert.equal(sanitizeName('a'.repeat(200),'txt').length,64);
});
test('toCSV: quoting, commas, quotes, newlines, formula neutralising, numbers kept',()=>{
  assert.equal(toCSV([['item','qty'],['milk, 2%',2],['say "hi"','line1\nline2']]),'item,qty\r\n"milk, 2%",2\r\n"say ""hi""","line1\nline2"\r\n');
  assert.equal(toCSV([['=SUM(A1:A2)','+1+1','-5','@cmd',null]]),"'=SUM(A1:A2),'+1+1,-5,'@cmd,\r\n");
});
test('files: create/list/get/find/remove + validation',async()=>{
  const f=new Files(await freshStore());
  const a=await f.create({name:'Shopping list',format:'txt',content:'eggs\nmilk'}); assert.ok(a.ok); assert.equal(a.name,'Shopping-list.txt');
  assert.ok((await f.create({name:'t',format:'csv',rows:[['a','b'],[1,2]]})).ok); assert.ok((await f.create({name:'n',format:'md',content:'# hi'})).ok);
  assert.equal((await f.list()).length,3); assert.equal((await f.list())[0].content,undefined);
  assert.equal((await f.find('shopping')).content,'eggs\nmilk'); assert.equal((await f.get(a.id)).format,'txt');
  assert.equal((await f.create({name:'x',format:'pdf',content:'y'})).ok,false); assert.equal((await f.create({name:'x',format:'txt',content:'  '})).ok,false); assert.equal((await f.create({name:'x',format:'csv'})).ok,false);
  assert.equal((await f.create({name:'big',format:'txt',content:'x'.repeat(MAX_BYTES+1)})).ok,false);
  assert.ok((await f.remove(a.id)).ok); assert.equal((await f.remove(a.id)).ok,false); assert.equal(await f.find('nothing-here'),null);
});
test('files: keyword search across contents; import accepts text, rejects others; blob has BOM for csv',async()=>{
  const f=new Files(await freshStore()); await f.create({name:'plan',format:'txt',content:'Monday: dragster build\nTuesday: robot wiring'}); await f.create({name:'other',format:'md',content:'nothing relevant'});
  const hit=await f.search('dragster'); assert.equal(hit.length,1); assert.match(hit[0].snippets[0],/L1: Monday/); assert.deepEqual(await f.search('a'),[]);
  const mk=(name,content,size)=>({name,size:size??content.length,text:async()=>content});
  assert.ok((await f.import(mk('x.txt','imported text'))).ok); assert.equal((await f.import(mk('x.exe','MZ'))).ok,false); assert.equal((await f.import(mk('big.txt','x',MAX_BYTES+1))).ok,false);
  const csv=await f.get((await f.create({name:'c',format:'csv',rows:[['a']]})).id); assert.deepEqual([...new Uint8Array(await f.blob(csv).arrayBuffer()).slice(0,3)],[0xEF,0xBB,0xBF]); assert.equal(new TextDecoder('utf-8',{ignoreBOM:true}).decode(await f.blob(csv).arrayBuffer()),'\ufeffa\r\n');
});
