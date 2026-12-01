import test from 'node:test'; import assert from 'node:assert/strict'; import fs from 'node:fs'; import path from 'node:path'; import {fileURLToPath} from 'node:url';
const ROOT=path.join(path.dirname(fileURLToPath(import.meta.url)),'..'), JS=path.join(ROOT,'js');
const walk=d=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):e.name.endsWith('.js')?[path.join(d,e.name)]:[]);
const exportsOf=src=>{ const s=new Set(); for(const m of src.matchAll(/export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g)) s.add(m[1]); for(const m of src.matchAll(/export\s*\{([^}]*)\}/g)) for(const n of m[1].split(',')){ const k=n.trim().split(/\s+as\s+/).pop(); if(k) s.add(k); } return s; };
test('import/export consistency: every named import of a local module resolves to a real export (all of js/, including your patched app.js)',()=>{
  const bad=[]; let checked=0;
  for(const f of walk(JS)){ const src=fs.readFileSync(f,'utf8');
    for(const m of src.matchAll(/import\s*\{([^}]*)\}\s*from\s*'(\.[^']+)'/g)){ const target=path.resolve(path.dirname(f),m[2]); if(!fs.existsSync(target)){ bad.push(`${path.relative(ROOT,f)}: ${m[2]} does not exist`); continue; }
      const ex=exportsOf(fs.readFileSync(target,'utf8')); for(const n of m[1].split(',')){ const name=n.trim().split(/\s+as\s+/)[0]; if(!name) continue; checked++; if(!ex.has(name)) bad.push(`${path.relative(ROOT,f)}: '${name}' is not exported by ${m[2]}`); } } }
  assert.deepEqual(bad,[]); assert.ok(checked>20,'checked '+checked);
});
test('the names app.js imports from v5/boot.js exist',()=>{
  const patch=fs.readFileSync(path.join(JS,'app.js'),'utf8'); const m=patch.match(/import \{([^}]*)\} from '\.\/v5\/boot\.js'/); assert.ok(m); const ex=exportsOf(fs.readFileSync(path.join(JS,'v5','boot.js'),'utf8')); for(const n of m[1].split(',')) assert.ok(ex.has(n.trim()),n);
  for(const need of ['hooks']) assert.ok(exportsOf(fs.readFileSync(path.join(JS,'brain','prompt.js'),'utf8')).has(need),'prompt.js must export '+need+' (v5 prompt hook)');
});
