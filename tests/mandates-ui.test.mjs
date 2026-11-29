import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/app.js','utf8').replace(/\ninit\(\);\s*$/,'').replace("import('./assets/asset-cache.js')",'importAssetLoader()');
class Element {
 constructor(){this.value='';this._text='';this.innerHTML='';this.children=[];this.dataset={};this.attributes={};this.hidden=false;this.open=false;this.classList={toggle(){}};this.listeners={}}
 set textContent(value){this._text=String(value);this.children=[]}get textContent(){return this._text+this.children.map(c=>c.textContent).join('')}
 append(...children){this.children.push(...children)}replaceChildren(...children){this.children=children}setAttribute(key,value){this.attributes[key]=value}querySelectorAll(){return []}querySelector(){return null}focus(){}showModal(){this.open=true}close(){this.open=false}addEventListener(key,fn){this.listeners[key]=fn}scrollIntoView(){}
}
const catalog={defaultMandat:'mandat-a',defaultCountry:'france',countries:[{id:'france',label:'France',code:'FR'}],showCountries:false,releaseChannel:'stable',description:'Clair, explorer les mandats.',mandats:[{id:'mandat-a',country:'france',type:'municipal',title:'Équipe A · 2020–2026',office:'Maire',territory:'Ville A',startYear:2020,endYear:2026,measureCount:1},{id:'mandat-b',country:'france',type:'autre',title:'Équipe B · 2022–2027',office:'Député',territory:'Territoire B',startYear:2022,endYear:2027,measureCount:1}]};
const dataFor=id=>({mandateId:id,corpusVersion:'same-version',name:'CSV',aliases:{},sheets:{Mesures:[{'ID mesure':'M-001',Mesure:'École '+id,Thématique:'Éducation'}],Bilan:[],Preuves:[],Citations:[],Sources:[]}});
function setup(fetcher,assetLoad,baseHref='https://example.test/lesmandats/?mandat=mandat-a'){
 const assetCalls=[],assetImports=[];const nodes=new Map(),storage=new Map(),events=[];const node=key=>{if(!nodes.has(key))nodes.set(key,new Element());return nodes.get(key)};
 const location=new URL(baseHref);const history={replaceState:(a,b,url)=>{location.href=new URL(url,location).href},pushState:(a,b,url)=>{location.href=new URL(url,location).href}};
 const document={baseURI:baseHref,querySelector:node,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new Element(),title:''};
 const window={addEventListener(){},dispatchEvent:event=>events.push(event.type),scrollTo(){}};
 const context={importAssetLoader:async()=>{assetImports.push('assets/asset-cache.js');return {loadAsset:async(asset,options)=>{assetCalls.push({asset,options});return assetLoad?assetLoad(asset,options):dataFor('mandat-a')}}},document,window,location,history,console,URL,URLSearchParams,AbortController,Event,CustomEvent:class extends Event{constructor(type,opts){super(type);this.detail=opts?.detail}},localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},fetch:fetcher|| (async path=>({ok:true,json:async()=>dataFor(path.split('/')[1])})),setTimeout,clearTimeout};
 vm.createContext(context);vm.runInContext(source+`\nrenderSide=()=>{};render=()=>publishContext();globalThis.testing={chooseMandate,loadData,openMeasure,toggleFavorite,renderMandates,setCatalog:value=>{mandateCatalog=value},get data(){return data},get favorites(){return [...favorites]},get storeKey(){return storeKey},get active(){return activeMandate}}`,context);context.testing.setCatalog(catalog);
 return {testing:context.testing,window,location,document,node,storage,events,assetCalls,assetImports};
}
const deferred=()=>{let resolve;return {promise:new Promise(r=>resolve=r),resolve}};
test('A late data fetch cannot replace the selected mandate, even with the same corpus version and local ID',async()=>{
 const slow=deferred();const env=setup(async path=>path.includes('mandat-a/')?slow.promise:{ok:true,json:async()=>dataFor('mandat-b')});
 const pending=env.testing.chooseMandate('mandat-a');await env.testing.chooseMandate('mandat-b');slow.resolve({ok:true,json:async()=>dataFor('mandat-a')});await pending;
 assert.equal(env.testing.data.mandateId,'mandat-b');assert.equal(env.window.clairMandateId,'mandat-b');assert.equal(env.window.clairContext.mandateId,'mandat-b');assert.match(env.window.clairContext.label,/Équipe B/);assert.equal(env.location.search,'?mandat=mandat-b');
});
test('Favorites are stable within a mandate and never copied to another local M-001',async()=>{
 const env=setup();await env.testing.chooseMandate('mandat-a');env.testing.toggleFavorite('M-001');assert.deepEqual(Array.from(env.testing.favorites),['M-001']);await env.testing.chooseMandate('mandat-b');assert.equal(env.testing.favorites.length,0);await env.testing.chooseMandate('mandat-a');assert.deepEqual(Array.from(env.testing.favorites),['M-001']);assert.equal(env.testing.storeKey,'clair-favorites:mandat:mandat-a');
});
test('Measure deep links retain their mandate and cross-mandate passage links cannot open the wrong M-001',async()=>{
 const env=setup();await env.testing.chooseMandate('mandat-b');env.testing.openMeasure('M-001','mandat-a');assert.equal(env.node('#detail').open,false);env.testing.openMeasure('M-001','mandat-b');assert.equal(env.node('#detail').open,true);assert.equal(env.location.search,'?mandat=mandat-b');assert.equal(env.location.hash,'#mesure=M-001');assert.match(env.node('#detail-eyebrow').textContent,/Équipe B/);
});
test('Unknown mandate IDs produce an explicit choice instead of silently displaying another mandate',async()=>{
 const env=setup();await env.testing.chooseMandate('inconnu');assert.equal(env.testing.data,null);assert.equal(env.window.clairMandateId,'');assert.match(env.node('#content').innerHTML,/Ce mandat n’est pas disponible/);assert.equal(env.node('#download-csv').disabled,true);
});
test('The mandate picker searches accents, territories, offices and periods',async()=>{
 const env=setup();env.node('#mandate-search').value='depute 2027';env.testing.renderMandates();const list=env.node('#mandate-list');assert.equal(list.children.length,1);assert.match(list.children[0].textContent,/Équipe B/);env.node('#mandate-search').value='ville a';env.testing.renderMandates();assert.equal(list.children.length,1);assert.match(list.children[0].textContent,/Équipe A/);
});

test('The picker groups only existing mandate types and searches their labels without accents',()=>{
 const env=setup();const presidential={id:'mandat-c',country:'france',type:'presidentiel',title:'Personne C · 2017–2022',office:'Président de la République',territory:'France',startYear:2017,endYear:2022,measureCount:1};env.testing.setCatalog({...catalog,mandats:[...catalog.mandats,presidential]});env.testing.renderMandates();
 const list=env.node('#mandate-list');assert.deepEqual(list.children.map(group=>group.dataset.mandateType),['presidentiel','municipal','autre']);assert.match(list.children[0].textContent,/Mandats présidentiels/);assert.match(list.children[1].textContent,/Mandats municipaux/);
 env.node('#mandate-search').value='presidentiel';env.testing.renderMandates();assert.equal(list.children.length,1);assert.equal(list.children[0].dataset.mandateType,'presidentiel');assert.match(list.children[0].textContent,/Personne C/);assert.doesNotMatch(list.textContent,/Équipe A|Équipe B/);
 env.node('#mandate-search').value='municipal ville';env.testing.renderMandates();assert.equal(list.children.length,1);assert.equal(list.children[0].dataset.mandateType,'municipal');assert.match(list.children[0].textContent,/Équipe A/);
 env.node('#mandate-search').value='aucun résultat';env.testing.renderMandates();assert.equal(list.children.length,0);assert.equal(env.node('#mandate-empty').hidden,false);
});
test('The current mandate type is visible while metadata and shareable IDs remain unchanged',async()=>{
 const env=setup();const presidential={...catalog.mandats[0],type:'presidentiel',office:'Président de la République',territory:'France'};env.testing.setCatalog({...catalog,mandats:[presidential]});await env.testing.chooseMandate('mandat-a');
 assert.equal(env.node('#mandate-type').textContent,'Mandat présidentiel');assert.equal(env.node('#mandate-type').hidden,false);assert.match(env.node('#mandate-meta').textContent,/Président de la République · 2020–2026/);assert.equal(env.location.search,'?mandat=mandat-a');env.testing.renderMandates();assert.equal(env.node('#mandate-list').children.length,1);assert.equal(env.node('#mandate-list').children[0].dataset.mandateType,'presidentiel');
});
test('Missing or unfamiliar mandate types stay in the neutral other-mandates group',async()=>{
 const env=setup();env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],type:undefined},{...catalog.mandats[1],type:'non-reconnu'}]});env.testing.renderMandates();const list=env.node('#mandate-list');assert.equal(list.children.length,1);assert.equal(list.children[0].dataset.mandateType,'autre');assert.match(list.textContent,/Autres mandats/);await env.testing.chooseMandate('mandat-a');assert.equal(env.node('#mandate-type').textContent,'Autre mandat');
});

test('Countries stay internal by default, while a municipality remains visible and beta is absent',async()=>{
 const env=setup();await env.testing.chooseMandate('mandat-a');env.testing.renderMandates();assert.equal(env.node('#mandate-country').hidden,true);assert.equal(env.node('#mandate-country').textContent,'');assert.equal(env.node('#mandate-type').textContent,'Mandat municipal');assert.match(env.node('#mandate-meta').textContent,/Maire · Ville A/);assert.doesNotMatch(env.document.title,/Bêta/);assert.doesNotMatch(fs.readFileSync('web/index.html','utf8'),/Bêta|bêta|release-badge/);
 assert.equal(env.node('#mandate-country-caption').hidden,true);assert.equal(env.node('#mandate-country-caption').textContent,'');assert.ok(env.node('#mandate-list').children.every(group=>group.dataset.mandateType));assert.doesNotMatch(env.node('#mandate-list').textContent,/France/);
 env.node('#mandate-search').value='municipal';env.testing.renderMandates();assert.equal(env.node('#mandate-list').children.length,1);assert.match(env.node('#mandate-list').textContent,/Mandat municipal/);
});
test('A national territory identical to the hidden country is omitted from the public context',async()=>{
 const env=setup();env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],type:'presidentiel',office:'Président de la République',territory:'France'}]});await env.testing.chooseMandate('mandat-a');env.testing.renderMandates();assert.doesNotMatch(env.node('#mandate-meta').textContent,/France/);assert.doesNotMatch(env.node('#dataset-caption').textContent,/France/);assert.doesNotMatch(env.node('#mandate-list').textContent,/France/);assert.match(env.node('#mandate-list').textContent,/Mandats présidentiels/);
});
test('When several countries have mandates the picker groups by country, then by existing type',()=>{
 const env=setup();const other={...catalog.mandats[0],id:'mandat-c',country:'belgique',title:'Équipe C',territory:'Ville C'};env.testing.setCatalog({...catalog,showCountries:true,countries:[...catalog.countries,{id:'belgique',label:'Belgique',code:'BE'}],mandats:[...catalog.mandats,other]});env.testing.renderMandates();const list=env.node('#mandate-list');assert.equal(env.node('#mandate-country-caption').hidden,true);assert.deepEqual(list.children.map(group=>group.dataset.country),['france','belgique']);assert.equal(list.children[1].children[1].dataset.mandateType,'municipal');
 env.node('#mandate-search').value='be municipal';env.testing.renderMandates();assert.equal(list.children.length,1);assert.equal(list.children[0].dataset.country,'belgique');assert.match(list.textContent,/Belgique/);assert.doesNotMatch(list.textContent,/Équipe A|Équipe B/);
});
test('An older mandate without country metadata is not silently attributed to France',async()=>{
 const env=setup();env.testing.setCatalog({...catalog,showCountries:true,mandats:[{...catalog.mandats[0],country:undefined}]});await env.testing.chooseMandate('mandat-a');env.testing.renderMandates();assert.equal(env.node('#mandate-country').textContent,'Pays non renseigné');assert.equal(env.node('#mandate-country-caption').textContent,'Pays non renseigné');assert.doesNotMatch(env.node('#mandate-list').textContent,/France/);env.node('#mandate-search').value='France';env.testing.renderMandates();assert.equal(env.node('#mandate-list').children.length,0);
});

test('Data descriptors pass their versions and cancellation signal to the shared asset cache without loading RAG',async()=>{
 const legacyFetches=[];const env=setup(async path=>{legacyFetches.push(path);return {ok:true,json:async()=>dataFor('mandat-a')}});const assetV1={url:'mandats/mandat-a/data.json',brUrl:'mandats/mandat-a/data.json.br',sha256:'a'.repeat(64)},ragManifestAsset={url:'mandats/mandat-a/rag/manifest.json',sha256:'c'.repeat(64)};
 env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],dataAsset:assetV1,ragManifestAsset}]});await env.testing.chooseMandate('mandat-a');assert.equal(env.assetCalls.length,1);assert.equal(env.assetCalls[0].asset,assetV1);assert.equal(env.assetCalls[0].options.type,'json');assert.equal(env.assetCalls[0].options.signal.aborted,false);assert.equal(env.window.clairRagManifestAsset,ragManifestAsset);assert.equal(legacyFetches.length,0);
 const assetV2={...assetV1,sha256:'b'.repeat(64)};env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],dataAsset:assetV2,ragManifestAsset}]});await env.testing.chooseMandate('mandat-a');assert.equal(env.assetCalls[0].options.signal.aborted,true);assert.equal(env.assetCalls[1].asset.sha256,'b'.repeat(64));assert.deepEqual(env.assetImports,['assets/asset-cache.js']);assert.equal(legacyFetches.length,0);
});
test('Legacy published data URLs still work when no asset descriptor is available',async()=>{
 const paths=[];const env=setup(async path=>{paths.push(path);return {ok:true,json:async()=>dataFor('mandat-a')}});env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],dataUrl:'published/legacy-data.json'}]});await env.testing.chooseMandate('mandat-a');assert.deepEqual(paths,['published/legacy-data.json']);assert.equal(env.assetImports.length,0);assert.equal(env.window.clairRagManifestAsset,null);
});

test('Data, RAG descriptors and shared measure links preserve a root or nested deployment prefix',async()=>{
 for(const baseHref of ['https://host.test/?lang=fr','https://host.test/outils/observatoire/index.html?lang=fr']){
  const requests=[],descriptor={url:'mandats/mandat-a/data.json',sha256:'d'.repeat(64)},ragDescriptor={url:'mandats/mandat-a/rag/manifest.json',sha256:'e'.repeat(64)};
  const env=setup(async path=>{requests.push(new URL(path,baseHref).href);return {ok:true,json:async()=>dataFor('mandat-a')}},null,baseHref);
  env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],dataUrl:'mandats/mandat-a/data.json',ragManifestAsset:ragDescriptor}]});await env.testing.chooseMandate('mandat-a');env.testing.openMeasure('M-001','mandat-a');assert.equal(requests[0],new URL('mandats/mandat-a/data.json',baseHref).href);assert.equal(env.location.pathname,new URL(baseHref).pathname);assert.equal(env.location.searchParams.get('lang'),'fr');assert.equal(env.location.searchParams.get('mandat'),'mandat-a');assert.equal(env.location.hash,'#mesure=M-001');assert.equal(new URL(env.window.clairRagManifestAsset.url,env.document.baseURI).href,new URL('mandats/mandat-a/rag/manifest.json',baseHref).href);
  env.testing.setCatalog({...catalog,mandats:[{...catalog.mandats[0],dataAsset:descriptor,ragManifestAsset:ragDescriptor}]});await env.testing.chooseMandate('mandat-a');assert.equal(env.assetCalls[0].asset.url,'mandats/mandat-a/data.json');assert.equal(new URL(env.assetImports[0],baseHref).href,new URL('assets/asset-cache.js',baseHref).href);
 }
});

test('The document title belongs to the site and remains independent from the selected mandate',async()=>{
 const env=setup();const title='Les Mandats - Du mandat au bilan.';const named={...catalog,title,mandats:[{...catalog.mandats[0],title:'Emmanuel Macron · 2017–2022',person:'Emmanuel Macron'},catalog.mandats[1]]};env.testing.setCatalog(named);env.testing.renderMandates();assert.equal(env.document.title,title);
 await env.testing.chooseMandate('mandat-a');assert.equal(env.document.title,title);assert.match(env.node('#mandate-title').textContent,/Emmanuel Macron/);await env.testing.chooseMandate('mandat-b');assert.equal(env.document.title,title);assert.doesNotMatch(env.document.title,/Emmanuel Macron|Équipe B/);await env.testing.chooseMandate('inconnu');assert.equal(env.document.title,title);
});
test('A legacy catalogue or a loading error retains the neutral site title',async()=>{
 const env=setup();await env.testing.chooseMandate('mandat-a');assert.equal(env.document.title,'Les Mandats - Du mandat au bilan.');const custom='Clair — Observatoire des engagements';env.testing.setCatalog({...catalog,title:custom});await env.testing.chooseMandate('mandat-b');assert.equal(env.document.title,custom);
 const failed=setup(async()=>{throw Error('Réseau indisponible')});failed.testing.setCatalog({...catalog,title:custom,mandats:[{...catalog.mandats[0],title:'Emmanuel Macron · 2017–2022'}]});await failed.testing.chooseMandate('mandat-a');assert.equal(failed.document.title,custom);assert.match(failed.node('#content').innerHTML,/pas pu être chargé/);assert.doesNotMatch(failed.document.title,/Emmanuel Macron/);assert.match(fs.readFileSync('web/index.html','utf8'),/<title>Les Mandats - Du mandat au bilan.<\/title>/);
});
