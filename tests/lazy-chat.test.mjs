import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/chat-bootstrap.js','utf8').replace('import(path)','importAssistant(path)');
class Element{
 constructor(){this.hidden=false;this.value='';this.textContent='';this.attributes={};this.listeners={};this.focused=0}
 setAttribute(key,value){this.attributes[key]=value}focus(){this.focused++}addEventListener(key,listener){(this.listeners[key]??=[]).push(listener)}
}
function setup(importer,baseHref='https://host.test/lesmandats/'){
 const ids={};for(const [,id]of fs.readFileSync('web/index.html','utf8').matchAll(/id="([^"]+)"/g))ids[id]=new Element();ids['chat-panel'].hidden=true;
 const imported=[],resolvedImports=[],opened=[],closed=[],listeners={};const api={openChat:async()=>{opened.push(ids['ask-question'].value);ids['chat-panel'].hidden=false;ids['ask-search'].disabled=false;ids['ask-question'].focus()},closeChat:()=>{closed.push(true);ids['chat-panel'].hidden=true;ids['chat-launcher'].setAttribute('aria-expanded','false');ids['chat-launcher'].focus()}};
 const window={clairMandateId:'mandat-a',addEventListener:(key,listener)=>(listeners[key]??=[]).push(listener)};
 const context={document:{baseURI:baseHref,querySelector:selector=>ids[selector.slice(1)]},window,console:{warn(){}},importAssistant:async path=>{imported.push(path);resolvedImports.push(new URL(path,new URL('chat-bootstrap.js',baseHref)).href);return importer?importer(path,api):api}};vm.createContext(context);vm.runInContext(source,context);
 return {ids,window,api,imported,resolvedImports,opened,closed,emit:(type,detail)=>Promise.all((listeners[type]||[]).map(listener=>listener({detail})))};
}
const deferred=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve}};
test('The initial page imports no RAG module and the first opening loads it once',async()=>{
 const env=setup();assert.equal(env.imported.length,0);const html=fs.readFileSync('web/index.html','utf8');assert.doesNotMatch(html,/<script[^>]+src="assets\/rag\.js"/);assert.match(html,/<script defer src="chat-bootstrap\.js"/);
 await env.ids['ask-open'].onclick();assert.deepEqual(env.imported,['./assets/rag.js']);assert.equal(env.opened.length,1);assert.equal(env.ids['chat-panel'].hidden,false);env.ids['chat-close'].onclick();await env.ids['ask-open'].onclick();assert.equal(env.imported.length,1);assert.equal(env.opened.length,2);
});
test('A question from a measure opens the assistant without losing a draft typed during its first download',async()=>{
 const gate=deferred();const env=setup((path,api)=>gate.promise.then(()=>api));const pending=env.emit('clair:ask',{question:'Quel est son bilan ?'});assert.equal(env.ids['ask-question'].value,'Quel est son bilan ?');assert.equal(env.ids['chat-panel'].hidden,false);assert.ok(env.ids['ask-question'].focused);env.ids['ask-question'].value='Ma question précisée';gate.resolve();await pending;assert.deepEqual(env.opened,['Ma question précisée']);assert.equal(env.ids['ask-question'].value,'Ma question précisée');
});
test('Closing during download prevents a late module from reopening the panel',async()=>{
 const gate=deferred();const env=setup((path,api)=>gate.promise.then(()=>api));const pending=env.ids['ask-open'].onclick();env.ids['chat-close'].onclick();gate.resolve();await pending;assert.equal(env.ids['chat-panel'].hidden,true);assert.equal(env.opened.length,0);assert.ok(env.ids['chat-launcher'].focused);
});
test('Concurrent opening intents share one module download and retain only the latest question',async()=>{
 const gate=deferred();const env=setup((path,api)=>gate.promise.then(()=>api));const first=env.emit('clair:ask',{question:'Ancienne question'}),last=env.emit('clair:ask',{question:'Question actuelle'});gate.resolve();await Promise.all([first,last]);assert.equal(env.imported.length,1);assert.deepEqual(env.opened,['Question actuelle']);
});
test('A loading error offers a retry and keeps the question while reattempting the module',async()=>{
 let attempts=0;const env=setup((path,api)=>{if(!attempts++)throw Error('Réseau indisponible');return api});await env.emit('clair:ask',{question:'Une question à conserver'});assert.equal(env.ids['chat-load-retry'].hidden,false);assert.match(env.ids['ask-status'].textContent,/réessayez/);assert.equal(env.ids['ask-question'].value,'Une question à conserver');await env.ids['chat-load-retry'].onclick();assert.equal(env.ids['chat-load-retry'].hidden,true);assert.deepEqual(env.imported,['./assets/rag.js','./assets/rag.js?retry=1']);assert.deepEqual(env.opened,['Une question à conserver']);
});
test('A contextual question from the old mandate is cleared if navigation changes before the module arrives',async()=>{
 const gate=deferred();const env=setup((path,api)=>gate.promise.then(()=>api));const pending=env.emit('clair:ask',{question:'Quel est son bilan ?'});env.window.clairMandateId='mandat-b';await env.emit('clair:data');gate.resolve();await pending;assert.equal(env.ids['ask-question'].value,'');assert.deepEqual(env.opened,['']);
});

test('Lazy imports remain relative at a root URL and within nested static deployments',async()=>{
 for(const baseHref of ['https://host.test/','https://host.test/outils/observatoire/index.html?mandat=mandat-a']){
  const env=setup(null,baseHref);assert.equal(env.resolvedImports.length,0);await env.emit('clair:ask',{question:'Une question contextuelle'});assert.deepEqual(env.resolvedImports,[new URL('assets/rag.js',baseHref).href]);assert.deepEqual(env.opened,['Une question contextuelle']);
 }
});
