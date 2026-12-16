import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {createHash} from 'node:crypto';import {resolve} from 'node:path';import vm from 'node:vm';
const root=resolve(import.meta.dirname,'..'),rows=new Map();let writes=0;
function ExternalObject(){return {ping:()=>42,handleCount:()=>0,unload(){},storePutText(n,k,type,hex){writes++;rows.set(n+':'+k,'V1:'+type+':'+hex);return String(writes)},storeGet(n,k){return rows.get(n+':'+k)||'V1:-1:'}}}
const ctx=vm.createContext({ExternalObject}),run=s=>vm.runInContext(s,ctx),load=p=>run(readFileSync(p,'utf8'));
load(resolve(root,'extendscript/esdb.jsx'));
const eson=readFileSync(resolve(process.env.ESDB_ESON || resolve(root,'../eson/dist/ESON.jsx')));
assert.equal(createHash('sha256').update(eson).digest('hex'),'7812b17582a998afbf7a3d2f5d41e0050b78e7593d94f6223ab5b43efc863fe4','ESON v1.4.1 release digest');
run(eson.toString('utf8'));
run('var s=ESDB.store("test");s.put("a",{nested:[1,true,null,"\\u0000\\uD83D\\uDE00"]});s.put("b",[1,2,3]);');
assert.equal(run('s.get("a").nested[3].length'),3);assert.equal(run('s.get("b").join(",")'),'1,2,3');
for(const expr of ['new Number(3)','new Boolean(false)','new String("x")','({toJSON:function(){return null}})','({toJSON:function(){return [1]}})','(function(){var a=[];a.toJSON=function(){return {x:1}};return a})()']){
 const before=writes;assert.throws(()=>run('s.put("bad",'+expr+')'),/codec output must be/);assert.equal(writes,before);
}
run('ESDB.useStructuredCodec({parse:ESON.parse,stringify:function(v){return " \\n\\t"+ESON.stringify(v)}});s.put("c",{x:2});');assert.equal(run('s.get("c").x'),2);
run('ESDB.useStructuredCodec(null);s.put("d",{x:3});');assert.equal(run('s.get("d").x'),3);
assert.equal(writes,4);console.log('ESDB real ESON structured codec regression PASS (mock wire bridge; no native DB claim)');
