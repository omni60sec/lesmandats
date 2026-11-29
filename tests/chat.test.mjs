import vm from 'node:vm';
import test from 'node:test';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {createRagLoader} from '../web/rag-loader.mjs';
const source=fs.readFileSync('web/rag.mjs','utf8').replace(/^import[^\n]+\n/gm,'').replace(/^export /gm,'');
const asset=url=>({url,hash:'a'.repeat(64),bytes:1});
const manifestFor=(id,overrides={})=>({indexVersion:4,chunks:1,semantic:true,corpusVersion:'v1',mandateId:id,embedding:{dimensions:3,queryPrefix:'query: ',pooling:'mean',normalize:true},shards:[{id:'all',theme:'Santé',measureIds:['M-001'],chunkCount:1,chunks:asset(`mandats/${id}/rag/chunks.json`),vectors:asset(`mandats/${id}/rag/vectors.bin`)}],...overrides});
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.dataset={};this.attributes={};this.className='';this.value='';this.hidden=false;this._text='';this.listeners={};this.scrollTop=0;this.scrollHeight=100;}
 set textContent(v){this._text=String(v);this.children=[]} get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...els){for(const e of els){e.parent=this;this.children.push(e)}} replaceChildren(...els){this.children=[];this._text='';this.append(...els)}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this)}
 setAttribute(k,v){this.attributes[k]=v} removeAttribute(k){delete this.attributes[k]} focus(){} addEventListener(k,f){this.listeners[k]=f}
 querySelectorAll(q){return this.children.flatMap(c=>[...(c.className.split(' ').includes(q.slice(1))?[c]:[]),...c.querySelectorAll(q)])} querySelector(q){return this.querySelectorAll(q)[0]||null}
}
function setup(saved,sessionFactory,fetcher,sourceResolver){
 const ids={};for(const [,id]of fs.readFileSync('web/index.html','utf8').matchAll(/id="([^"]+)"/g))ids[id]=new Element();
 ids['ask-mode'].value='fulltext';const scroll=new Element();const listeners={};const storage=new Map(saved?[['clair.chats.mandat.v1:mandat-a',saved]]:[]);let quota=Infinity;
 const calls=[];const records=[{id:'chunk-1',title:'Une mesure',kind:'mesure',measureId:'M-001',sourceId:'SRC-001',text:'Une preuve précise.',locator:'p. 1',embedding:[1,2,3]}];
 const language={availability:async()=> 'available',create:async opts=>sessionFactory?sessionFactory(opts):({prompt:async()=> 'Réponse [1].',destroy(){}})};
 const window={clairMandateId:'mandat-a',clairRagManifestAsset:asset('mandats/mandat-a/rag/manifest.json'),clairCorpusVersion:'v1',clairContext:{mandateId:'mandat-a',mandateTitle:'Mandat A',label:'Santé',count:1,measureIds:['M-001'],counts:{Tenu:1}},LanguageModel:language,addEventListener:(e,f)=>(listeners[e]??=[]).push(f),dispatchEvent:e=>(listeners[e.type]||[]).forEach(f=>f(e)),openMeasure(){},openSource(){}};
 window.clairSourceRepositoryUrl=sourceResolver||((id,mandateId)=>mandateId===window.clairMandateId&&['SRC-001','SRC-002'].includes(id)?`https://github.com/example/clair/blob/main/mandats/${mandateId}/content/sources/${id}.md`:'');
 window.clairMeasureRepositoryUrl=(id,mandateId)=>mandateId===window.clairMandateId&&id==='M-001'?`https://github.com/example/clair/blob/main/mandats/${mandateId}/content/mesures/${id}.md`:'';
 const document={baseURI:'https://example.test/',querySelector:q=>q.startsWith('#')?ids[q.slice(1)]:q==='.chat-scroll'?scroll:ids['chat-history'].querySelector(q),createElement:tag=>new Element(tag)};
 const requests=[],fetch=fetcher|| (async path=>({ok:true,json:async()=>path.includes('manifest')?manifestFor(window.clairMandateId):records}));
 const loadAsset=async(asset,options)=>{requests.push({url:asset.url,...options});const response=await fetch(asset.url,options);return options.type==='arrayBuffer'?response.arrayBuffer():response.json()};
 const sandbox={window,document,console:{warn(){}},sessionStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>{if(v.length>quota)throw new DOMException('quota','QuotaExceededError');storage.set(k,v)}},LanguageModel:language,crypto:webcrypto,DOMException,AbortController,structuredClone,Event,URL,Float32Array,requestAnimationFrame:f=>f(),loadAsset,createRagLoader:manifest=>createRagLoader(manifest,{load:loadAsset,makeIndex:x=>x,yieldToBrowser:async()=>{}}),retrieve:(db,q,opts)=>{calls.push({q,opts});return db.map(document=>({document}))}};
 vm.createContext(sandbox);vm.runInContext(source+'\nglobalThis.testing={chat,saveChats,switchChat,previousTurns,showPassages,openChat,closeChat,setExtractor:factory=>{sharedExtractor=factory},get chats(){return chats},get active(){return activeRequest},get currentChatId(){return currentChatId},init,get manifest(){return manifest}}',sandbox);
 return {ids,window,language,calls,requests,testing:sandbox.testing,stored:()=>storage.get('clair.chats.mandat.v1:'+window.clairMandateId),allStored:storage,setQuota:q=>{quota=q},send:async q=>{ids['ask-question'].value=q;return ids['ask-form'].onsubmit({preventDefault(){}})}};
}
const deferred=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve}};
const tick=async()=>{await new Promise(setImmediate)};
// Deltas must concatenate, including repeated prefixes; user edits survive final cleanup.
{
 const pause=deferred();const env=setup(null,()=>({async *promptStreaming(){yield 'La ';await pause.promise;yield 'La mesure [1].'},destroy(){}}));
 const request=env.send('Que dit la mesure ?');await tick();assert.equal(env.testing.active.answerTarget.textContent,'La ');env.ids['ask-question'].value='Mon nouveau brouillon';pause.resolve();await request;
 assert.equal(env.testing.chat().turns[0].answer,'La La mesure [1].');assert.equal(env.ids['ask-question'].value,'Mon nouveau brouillon');const saved=JSON.parse(env.stored());assert.equal(saved.schemaVersion,1);assert.equal(saved.chats[0].turns[0].records[0].embedding,undefined);
 const restored=setup(env.stored());assert.equal(restored.testing.chat().turns[0].records[0].locator,'p. 1');assert.match(restored.ids['chat-history'].textContent,/La La mesure \[1\]/);assert.match(restored.ids['chat-history'].textContent,/SRC-001/);
}
// Basic prompt() fallback and unchanged draft cleanup happen only after completion.
{
 const pause=deferred();const env=setup(null,()=>({prompt:()=>pause.promise,destroy(){}}));const request=env.send('Une question');await tick();assert.equal(env.ids['ask-question'].value,'Une question');pause.resolve('Une réponse [1].');await request;assert.equal(env.ids['ask-question'].value,'');
 assert.equal(env.testing.chat().turns[0].kind,'answer');
}
// A previous stream finishing after switching chats cannot clobber a newer request.
{
 const old=deferred(),fresh=deferred();let count=0;const env=setup(null,()=>{const gate=++count===1?old:fresh;return {async *promptStreaming(){yield 'Début ';await gate.promise;yield 'fin [1].'},destroy(){}}});
 const request=env.send('Ancienne question');await tick();const oldId=env.testing.currentChatId;env.ids['chat-new'].onclick();assert.notEqual(env.testing.currentChatId,oldId);assert.equal(env.testing.active,null);
 const newRequest=env.send('Question actuelle');await tick();const active=env.testing.active;old.resolve();await request;assert.equal(env.testing.active,active);assert.equal(env.ids['ask-search'].disabled,true);fresh.resolve();await newRequest;assert.equal(env.testing.chat().turns[0].question,'Question actuelle');assert.equal(env.testing.chat().turns[0].answer,'Début fin [1].');
 env.testing.switchChat(oldId);assert.equal(env.testing.chat().turns[0].kind,'interrupted');assert.doesNotMatch(env.ids['chat-history'].textContent,/Début fin/);
}
// Invalid references never become follow-up history, and old corpus/context turns stay out.
{
 let response='Fait [99].';let prompts=[];const env=setup(null,()=>({prompt:async p=>{prompts.push(p);return response},destroy(){}}));await env.send('Question invalide');assert.equal(env.testing.chat().turns[0].kind,'error');assert.equal(env.ids['ask-question'].value,'Question invalide');response='Fait [1, 1].';await env.send('Question valide');assert.doesNotMatch(prompts.at(-1),/Question précédente : Question invalide/);
 await env.send('Et pourquoi ?');assert.match(prompts.at(-1),/Question précédente : Question valide/);
 env.window.clairContext={...env.window.clairContext,label:'Éducation'};env.window.dispatchEvent(new Event('clair:context'));await env.send('Autre contexte');assert.doesNotMatch(prompts.at(-1),/Question précédente/);
 const data=JSON.parse(env.stored());data.chats[0].turns.forEach(t=>t.corpusVersion='v0');const restored=setup(JSON.stringify(data),()=>({prompt:async p=>{prompts.push(p);return 'Réponse [1].'},destroy(){}}));assert.match(restored.ids['chat-history'].textContent,/ancienne version/);await restored.send('Nouvelles données');assert.doesNotMatch(prompts.at(-1),/Question précédente/);
}
// Session limits and quota recovery without throwing or deleting the active discussion.
{
 const env=setup();for(let i=0;i<9;i++)await env.send('Combien de mesures '+i+' ?');assert.equal(env.testing.chat().turns.length,8);assert.equal(env.ids['chat-history'].querySelectorAll('.chat-turn').length,8);
 for(let i=0;i<11;i++){env.ids['chat-new'].onclick();await env.send('Combien de mesures dans la sélection '+i+' ?')}
 assert.equal(env.testing.chats.length,10);assert.equal(JSON.parse(env.stored()).chats.length,10);
 env.setQuota(1500);env.testing.saveChats();const persisted=JSON.parse(env.stored());assert.ok(persisted.chats.some(c=>c.id===env.testing.currentChatId));assert.match(env.ids['chat-storage'].textContent,/moins d’anciens/);
 env.setQuota(1);env.testing.saveChats();assert.match(env.ids['chat-storage'].textContent,/Espace insuffisant/);
}
// Navigation changes abort a pending stream and preserve the question for a retry.
{
 const pause=deferred();const env=setup(null,()=>({async *promptStreaming(){yield 'Début ';await pause.promise;yield '[1]';},destroy(){}}));const pending=env.send('Question contextuelle');await tick();env.window.clairContext.label='Autre sélection';env.window.dispatchEvent(new Event('clair:context'));pause.resolve();await pending;assert.equal(env.testing.active,null);assert.equal(env.testing.chat().turns[0].kind,'interrupted');assert.equal(env.ids['ask-question'].value,'Question contextuelle');
}
console.log('OK — streaming deltas, fallback, draft preservation, chat switch races, citation restore/validation, context/corpus isolation, caps and quota recovery.');

function changeMandate(env,id,title=id){env.window.clairMandateId=id;env.window.clairRagManifestAsset=asset('mandats/'+id+'/rag/manifest.json');env.window.clairCorpusVersion='v1';env.window.clairContext={mandateId:id,mandateTitle:title,label:'Même filtre Santé',count:1,measureIds:['M-001'],counts:{Tenu:1}};env.window.dispatchEvent(new Event('clair:data'))}
const mandateRecord=id=>({id:'chunk-1',title:'Mesure '+id,kind:'mesure',measureId:'M-001',sourceId:'SRC-001',text:'Preuve propre à '+id,locator:'p. 1'});
function responseFor(path){const id=path.split('/')[1];return {ok:true,json:async()=>path.includes('manifest')?manifestFor(id,{semantic:false}):[mandateRecord(id)]}}
test('Same local IDs keep separate chat histories, passages and follow-up context in two mandates',async()=>{
 const prompts=[];const env=setup(null,()=>({prompt:async p=>{prompts.push(p);return 'Fait [1].'},destroy(){}}),async path=>responseFor(path));
 await env.send('Question dans A');assert.equal(env.testing.chat().turns[0].records[0].text,'Preuve propre à mandat-a');assert.equal(env.testing.chat().turns[0].records[0].mandateId,'mandat-a');
 changeMandate(env,'mandat-b','Mandat B');assert.equal(env.testing.chat().turns.length,0);await env.send('Et dans B ?');assert.equal(env.testing.chat().turns[0].records[0].text,'Preuve propre à mandat-b');assert.doesNotMatch(prompts.at(-1),/Question dans A|Preuve propre à mandat-a/);
 assert.ok(env.allStored.has('clair.chats.mandat.v1:mandat-a'));assert.ok(env.allStored.has('clair.chats.mandat.v1:mandat-b'));
 changeMandate(env,'mandat-a','Mandat A');assert.equal(env.testing.chat().turns[0].question,'Question dans A');assert.doesNotMatch(env.ids['chat-history'].textContent,/Et dans B/);
});
test('A pending stream cannot finish into the next mandate with the same measure ID',async()=>{
 const pause=deferred();let destroyed=0;const env=setup(null,()=>({async *promptStreaming(){yield 'Ancien mandat ';await pause.promise;yield 'fin [1].'},destroy(){destroyed++}}),async path=>responseFor(path));
 const pending=env.send('Question A');await tick();changeMandate(env,'mandat-b');pause.resolve();await pending;assert.equal(env.testing.active,null);assert.equal(env.testing.chat().turns.length,0);assert.doesNotMatch(env.ids['chat-history'].textContent,/Ancien mandat/);assert.ok(destroyed);
 changeMandate(env,'mandat-a');assert.equal(env.testing.chat().turns[0].kind,'interrupted');
});
test('A delayed old index response cannot replace the new mandate index',async()=>{
 const old=deferred();const env=setup(null,null,async path=>path==='mandats/mandat-a/rag/chunks.json'?old.promise:responseFor(path));
 const pending=env.send('Question A');await tick();changeMandate(env,'mandat-b');await env.send('Question B');assert.equal(env.testing.manifest.mandateId,'mandat-b');old.resolve(responseFor('mandats/mandat-a/rag/chunks.json'));await pending;
 assert.equal(env.testing.manifest.mandateId,'mandat-b');assert.equal(env.testing.chat().turns.length,1);assert.equal(env.testing.chat().turns[0].records[0].text,'Preuve propre à mandat-b');
});
test('An index advertising another mandate is rejected even if its corpus version matches',async()=>{
 const env=setup(null,null,async path=>({ok:true,json:async()=>manifestFor('mandat-b',{semantic:false})}));await env.send('Question A');assert.equal(env.testing.chat().turns[0].kind,'error');assert.equal(env.calls.length,0);
});

test('RAG source references link to existing GitHub fiches and preserve multiple sources across session restoration',async()=>{
 const records=[{...mandateRecord('mandat-a'),sourceIds:['SRC-001','SRC-002','SRC-001','SRC-999'],text:'Passage exact <mark data-audit="neutral">à conserver</mark>.'}];
 const env=setup(null,null,async path=>({ok:true,json:async()=>path.includes('manifest')?manifestFor('mandat-a',{semantic:false}):records}));
 await env.send('Quelles sont les preuves ?');
 const links=env.ids['chat-history'].querySelectorAll('.source-repository-link');
 assert.equal(links.length,2);assert.match(links[0].href,/mandat-a\/content\/sources\/SRC-001\.md$/);assert.match(links[1].href,/SRC-002\.md$/);
 for(const link of links){assert.equal(link.tagName,'a');assert.equal(link.textContent,'Fiche source sur GitHub');assert.equal(link.target,'_blank');assert.equal(link.rel,'noopener noreferrer')}
 assert.equal(env.ids['chat-history'].querySelectorAll('.measure-repository-link').length,0);
 assert.match(env.ids['chat-history'].textContent,/<mark data-audit="neutral">à conserver<\/mark>/);
 const calls=[];env.window.openSource=(...args)=>calls.push(args);
 const sourceButton=env.ids['chat-history'].querySelectorAll('.text-link').find(node=>node.tagName==='button'&&node.textContent==='SRC-002');sourceButton.onclick();
 assert.deepEqual(calls,[['SRC-002','mandat-a']]);
 const saved=JSON.parse(env.stored());assert.deepEqual(saved.chats[0].turns[0].records[0].sourceIds,['SRC-001','SRC-002','SRC-999']);
 const restored=setup(env.stored());assert.equal(restored.ids['chat-history'].querySelectorAll('.source-repository-link').length,2);
});

test('Measure and bilan passages without source IDs use the existing measure fiche with the correct label',()=>{
 const env=setup();const target=new Element();
 env.testing.showPassages([{id:'B-M-001',kind:'bilan',measureId:'M-001',mandateId:'mandat-a',title:'Bilan',text:'Constat'}],target,'mandat-a');
 const links=target.querySelectorAll('.repository-link');assert.equal(links.length,1);assert.equal(links[0].textContent,'Fiche mesure sur GitHub');assert.match(links[0].href,/mandat-a\/content\/mesures\/M-001\.md$/);
 env.testing.showPassages([{id:'M-999',kind:'mesure',measureId:'M-999',mandateId:'mandat-a',title:'Inconnue',text:'Texte'}],target,'mandat-a');assert.equal(target.querySelectorAll('.repository-link').length,0);
});

test('Old or unscoped references cannot borrow identical source and measure IDs from the active mandate',async()=>{
 const env=setup();await env.send('Question A');const saved=JSON.parse(env.stored());
 saved.chats[0].turns[0].records[0].mandateId='mandat-b';
 const restored=setup(JSON.stringify(saved));assert.equal(restored.ids['chat-history'].querySelectorAll('.repository-link').length,0);
 const opened=[];restored.window.openSource=(...args)=>opened.push(args);restored.ids['chat-history'].querySelectorAll('.text-link').find(node=>node.textContent==='SRC-001').onclick();assert.deepEqual(opened,[['SRC-001','mandat-b']]);
 const target=new Element();
 env.testing.showPassages([{sourceId:'SRC-001',title:'Sans origine',text:'Texte'},{measureId:'M-001',mandateId:'mandat-b',title:'Autre mandat',text:'Texte'}],target);
 assert.equal(target.querySelectorAll('.repository-link').length,0);
});

test('Repository links reject unsafe or non-GitHub resolver URLs and never interpret reference text as HTML',()=>{
 for(const url of ['javascript:void(0)','data:text/plain,example','http://github.com/example/clair','https://github.com.example.test/file','https://user:password@github.com/example/clair','https://github.com:8443/example/clair','/relative']){
  const env=setup(null,null,null,()=>url),target=new Element();
  env.testing.showPassages([{sourceId:'SRC-001',mandateId:'mandat-a',title:'<mark>titre</mark>',text:'<mark>passage</mark>'}],target,'mandat-a');
  assert.equal(target.querySelectorAll('.repository-link').length,0,url);assert.match(target.textContent,/<mark>passage<\/mark>/);
 }
});

test('Refreshing the active corpus rechecks source existence before keeping historical repository links',async()=>{
 const env=setup();await env.send('Question A');assert.equal(env.ids['chat-history'].querySelectorAll('.repository-link').length,1);
 env.window.clairSourceRepositoryUrl=()=>'';env.window.clairCorpusVersion='v2';env.window.dispatchEvent(new Event('clair:data'));
 assert.equal(env.ids['chat-history'].querySelectorAll('.repository-link').length,0);assert.equal(env.testing.chat().turns.length,1);assert.match(env.ids['chat-history'].textContent,/ancienne version des données/);
});

test('Lazy module evaluation does no fetching; opening loads only the manifest and preserves the draft',async()=>{
 let modelSessions=0;const env=setup(null,()=>{modelSessions++;return {prompt:async()=> 'Fait [1].',destroy(){}}});
 assert.equal(env.requests.length,0);env.ids['ask-question'].value='Mon brouillon';
 await env.testing.openChat();await env.testing.openChat();
 assert.deepEqual(env.requests.map(request=>request.url),['mandats/mandat-a/rag/manifest.json']);assert.equal(modelSessions,0);assert.equal(env.ids['ask-question'].value,'Mon brouillon');
 await env.send('Question dans la sélection');
 assert.deepEqual(env.requests.map(request=>request.url),['mandats/mandat-a/rag/manifest.json','mandats/mandat-a/rag/chunks.json']);assert.equal(env.calls[0].opts.mode,'fulltext');
});

test('Counts and empty selections never fetch documentary shards or vectors',async()=>{
 let modelSessions=0;const env=setup(null,()=>{modelSessions++;return {prompt:async()=> 'Fait [1].',destroy(){}}});
 await env.send('Combien de mesures ?');assert.equal(env.testing.chat().turns.at(-1).kind,'count');
 env.window.clairContext={...env.window.clairContext,count:0,measureIds:[]};env.window.dispatchEvent(new Event('clair:context'));
 await env.send('Quels sont les engagements ?');assert.equal(env.testing.chat().turns.at(-1).kind,'empty');
 assert.deepEqual(env.requests.map(request=>request.url),['mandats/mandat-a/rag/manifest.json']);assert.equal(modelSessions,0);assert.equal(env.calls.length,0);
});

test('An unavailable semantic index automatically uses lexical search and persistently identifies the effective mode',async()=>{
 const env=setup(null,null,async path=>responseFor(path));env.ids['ask-mode'].value='hybrid';
 await env.send('Que dit la mesure ?');assert.equal(env.testing.chat().turns.at(-1).kind,'answer');assert.equal(env.ids['ask-mode'].value,'hybrid');assert.equal(env.calls.length,1);assert.equal(env.calls[0].opts.mode,'fulltext');
 assert.deepEqual(env.requests.map(request=>request.url),['mandats/mandat-a/rag/manifest.json','mandats/mandat-a/rag/chunks.json']);
 const saved=JSON.parse(env.stored()).chats[0].turns[0];assert.equal(saved.requestedMode,'hybrid');assert.equal(saved.effectiveMode,'fulltext');assert.equal(saved.semanticFallback,true);
 assert.match(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,/mots-clés utilisée automatiquement/);
 const restored=setup(env.stored());assert.match(restored.ids['chat-history'].querySelector('.chat-search-mode').textContent,/mots-clés utilisée automatiquement/);
});

test('Changing filters aborts old shard loading and cannot replace results from the newly selected group',async()=>{
 const old=deferred();
 const manifest=manifestFor('mandat-a',{chunks:2,semantic:false,shards:[
  {id:'a',measureIds:['M-001'],chunkCount:1,chunks:asset('mandats/mandat-a/rag/a.json')},
  {id:'b',measureIds:['M-002'],chunkCount:1,chunks:asset('mandats/mandat-a/rag/b.json')}
 ]});
 const env=setup(null,null,async path=>path.endsWith('a.json')?old.promise:{ok:true,json:async()=>path.includes('manifest')?manifest:[{...mandateRecord('mandat-a'),id:'chunk-b',measureId:'M-002',text:'Passage du nouveau filtre'}]});
 const pending=env.send('Ancien filtre');await tick();
 const oldRequest=env.requests.find(request=>request.url.endsWith('a.json'));assert(oldRequest);
 env.window.clairContext={...env.window.clairContext,label:'Nouveau filtre',measureIds:['M-002']};env.window.dispatchEvent(new Event('clair:context'));assert.equal(oldRequest.signal.aborted,true);
 await env.send('Nouveau filtre');old.resolve({ok:true,json:async()=>[mandateRecord('mandat-a')]});await pending;
 assert.equal(env.testing.chat().turns[0].kind,'interrupted');assert.equal(env.testing.chat().turns.at(-1).records[0].id,'chunk-b');assert.equal(env.calls.length,1);assert.deepEqual(Array.from(env.calls[0].opts.measureIds),['M-002']);
});

function semanticResponse(path){return {ok:true,json:async()=>path.includes('manifest')?manifestFor('mandat-a'):[mandateRecord('mandat-a')],arrayBuffer:async()=>new Float32Array([1,0,0]).buffer}}
const fakeExtractor=async()=>async()=>({data:new Float32Array([1,0,0]),dispose(){}});

test('E5 loading failure automatically finds lexical passages even without Chrome AI or any remote generation service',async()=>{
 let nanoCalls=0;const env=setup(null,()=>{nanoCalls++;throw Error('Should not create Nano')},async path=>semanticResponse(path));delete env.window.LanguageModel;
 env.testing.setExtractor(async()=>{throw Error('E5 could not load')});env.ids['ask-mode'].value='vector';
 await env.send('Quelles preuves ?');const turn=env.testing.chat().turns.at(-1);
 assert.equal(turn.kind,'sources');assert.equal(turn.effectiveMode,'fulltext');assert.equal(turn.requestedMode,'vector');assert.equal(turn.records.length,1);assert.equal(nanoCalls,0);
 assert.equal(env.calls.length,1);assert.equal(env.calls[0].opts.mode,'fulltext');assert.deepEqual(Array.from(env.calls[0].opts.measureIds),['M-001']);
 assert(env.requests.every(request=>request.url.startsWith('mandats/mandat-a/')));assert.match(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,/automatiquement/);assert.equal(env.ids['chat-history'].querySelectorAll('.source-repository-link').length,1);
});

test('Failed vector download reuses already loaded passages for lexical search without presenting a hybrid result',async()=>{
 const env=setup(null,null,async path=>{if(path.endsWith('vectors.bin'))throw Error('Vector download failed');return semanticResponse(path)});
 env.testing.setExtractor(fakeExtractor);env.ids['ask-mode'].value='hybrid';await env.send('Que dit cette mesure ?');
 assert.equal(env.testing.chat().turns.at(-1).kind,'answer');assert.equal(env.testing.chat().turns.at(-1).effectiveMode,'fulltext');assert.equal(env.calls[0].opts.mode,'fulltext');
 assert.equal(env.requests.filter(request=>request.url.endsWith('chunks.json')).length,1);assert.equal(env.requests.filter(request=>request.url.endsWith('vectors.bin')).length,1);
 assert.doesNotMatch(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,/Recherche hybride/);assert.match(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,/mots-clés/);
});

test('E5 inference failure falls back after preparation and generation failure still preserves passages and the effective mode',async()=>{
 const env=setup(null,()=>({prompt:async()=>{throw Error('Nano generation failed')},destroy(){}}),async path=>semanticResponse(path));
 env.testing.setExtractor(async()=>async()=>{throw Error('E5 inference failed')});env.ids['ask-mode'].value='hybrid';await env.send('Question à conserver');
 const turn=env.testing.chat().turns.at(-1);assert.equal(turn.kind,'error');assert.equal(turn.effectiveMode,'fulltext');assert.equal(turn.records.length,1);assert.match(turn.answer,/passages retrouvés restent consultables/);assert.equal(env.ids['ask-question'].value,'Question à conserver');
 assert.equal(env.calls.length,1);assert.equal(env.calls[0].opts.mode,'fulltext');assert.equal(env.requests.filter(request=>request.url.endsWith('chunks.json')).length,1);assert.match(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,/mots-clés utilisée automatiquement/);
});

test('Failed lexical data after semantic fallback is an explicit loading error, never a claim of no matching passage',async()=>{
 const env=setup(null,null,async path=>{if(path.endsWith('chunks.json'))throw Error('Passages unavailable');return responseFor(path)});env.ids['ask-mode'].value='hybrid';
 await env.send('Question documentaire');const turn=env.testing.chat().turns.at(-1);
 assert.equal(turn.kind,'error');assert.equal(turn.effectiveMode,'');assert.equal(turn.semanticFallback,true);assert.equal(env.calls.length,0);assert.match(turn.answer,/n’ont pas pu être chargés/);assert.doesNotMatch(turn.answer,/Aucun passage/);assert.equal(env.ids['ask-question'].value,'Question documentaire');
});

test('Semantic AbortError stays an interruption and never triggers automatic lexical retrieval',async()=>{
 const env=setup(null,null,async path=>semanticResponse(path));env.ids['ask-mode'].value='hybrid';env.testing.setExtractor(async()=>{throw new DOMException('Stopped','AbortError')});
 await env.send('Question interrompue');assert.equal(env.testing.chat().turns.at(-1).kind,'interrupted');assert.equal(env.testing.chat().turns.at(-1).semanticFallback,false);assert.equal(env.calls.length,0);assert.equal(env.ids['ask-question'].value,'Question interrompue');
});

test('A late E5 failure after changing context cannot start fallback or overwrite the new response',async()=>{
 const old=deferred(),env=setup(null,null,async path=>semanticResponse(path));env.ids['ask-mode'].value='hybrid';env.testing.setExtractor(()=>old.promise);
 const pending=env.send('Ancienne question');await tick();env.window.clairContext={...env.window.clairContext,label:'Nouveau contexte'};env.window.dispatchEvent(new Event('clair:context'));
 env.ids['ask-mode'].value='fulltext';await env.send('Nouvelle question');old.resolve(Promise.reject(Error('Late E5 failure')));await pending;
 assert.equal(env.testing.chat().turns[0].kind,'interrupted');assert.equal(env.testing.chat().turns[0].semanticFallback,false);assert.equal(env.testing.chat().turns.at(-1).question,'Nouvelle question');assert.equal(env.testing.chat().turns.at(-1).kind,'answer');assert.equal(env.calls.length,1);assert.equal(env.calls[0].q,'Nouvelle question');
});

test('Successful semantic retrieval retains its real mode and disposes the query tensor',async()=>{
 for(const mode of ['hybrid','vector']){
  let disposed=0;const env=setup(null,null,async path=>semanticResponse(path));env.ids['ask-mode'].value=mode;
  env.testing.setExtractor(async()=>async()=>({data:new Float32Array([1,0,0]),dispose(){disposed++}}));await env.send('Question sémantique');
  assert.equal(env.testing.chat().turns.at(-1).effectiveMode,mode);assert.equal(env.testing.chat().turns.at(-1).semanticFallback,false);assert.equal(env.calls[0].opts.mode,mode);assert.equal(disposed,1);
  assert.equal(env.ids['chat-history'].querySelector('.chat-search-mode').textContent,mode==='hybrid'?'Recherche hybride.':'Recherche sémantique.');
 }
});

test('An invalid E5 query vector is disposed and falls back to keywords before any semantic ranking',async()=>{
 let disposed=0;const env=setup(null,null,async path=>semanticResponse(path));env.ids['ask-mode'].value='vector';
 env.testing.setExtractor(async()=>async()=>({data:new Float32Array([NaN,0,0]),dispose(){disposed++}}));await env.send('Question avec vecteur invalide');
 assert.equal(disposed,1);assert.equal(env.calls.length,1);assert.equal(env.calls[0].opts.mode,'fulltext');assert.equal(env.testing.chat().turns.at(-1).semanticFallback,true);
});
