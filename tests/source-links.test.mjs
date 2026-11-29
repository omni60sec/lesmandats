import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync('web/app.js','utf8').replace(/\ninit\(\);\s*$/,'');
class Element{
 constructor(){this.value='';this._text='';this.innerHTML='';this.children=[];this.dataset={};this.attributes={};this.hidden=false;this.open=false;this.classList={toggle(){}};this.listeners={}}
 set textContent(value){this._text=String(value);this.children=[]}get textContent(){return this._text+this.children.map(child=>child.textContent).join('')}
 append(...children){this.children.push(...children)}replaceChildren(...children){this.children=children}setAttribute(key,value){this.attributes[key]=value}querySelectorAll(){return []}querySelector(){return null}focus(){}showModal(){this.open=true}close(){this.open=false}addEventListener(key,fn){this.listeners[key]=fn}scrollIntoView(){}
}
const metadata={id:'mandat-a',title:'Mandat A',type:'presidentiel',country:'france',office:'Président',territory:'France',startYear:2017,endYear:2022,repositoryUrl:'https://github.com/omni60sec/lesmandats',repositoryMeasureBase:'https://github.com/omni60sec/lesmandats/blob/main/mandats/france/presidentiels/mandat-a/content/mesures/',repositorySourceBase:'https://github.com/omni60sec/lesmandats/blob/main/mandats/france/presidentiels/mandat-a/content/sources/'};
const record={'ID source':'SRC-001',Titre:'Une source','URL originale':'https://example.org/original','URL de la capture':'https://example.org/archive'};
const data={mandateId:'mandat-a',corpusVersion:'v1',aliases:{},sheets:{Mesures:[{'ID mesure':'M-001',Mesure:'Une mesure',Thématique:'Santé'}],Sources:[record],Preuves:[{'ID preuve':'P-001','ID mesure':'M-001','ID source':'SRC-001','Fait établi':'Un fait','Source en ligne':'https://example.org/proof'}],Citations:[{'ID mesure':'M-001','ID source':'SRC-001','Citation exacte':'Un passage','URL de la capture':'https://example.org/citation'}],Bilan:[]}};
async function setup(changes={},input=data){
 const nodes=new Map(),node=key=>{if(!nodes.has(key))nodes.set(key,new Element());return nodes.get(key)};
 const location=new URL('https://example.test/lesmandats/?mandat=mandat-a');const history={replaceState:(a,b,url)=>{location.href=new URL(url,location).href},pushState:(a,b,url)=>{location.href=new URL(url,location).href}};
 const document={querySelector:node,querySelectorAll:()=>[],addEventListener(){},createElement:()=>new Element(),title:''};
 const window={addEventListener(){},dispatchEvent(){},scrollTo(){}};
 const context={document,window,location,history,console,URL,URLSearchParams,AbortController,Event,CustomEvent:class extends Event{constructor(type,opts){super(type);this.detail=opts?.detail}},localStorage:{getItem:()=>null,setItem(){}},fetch:async()=>({ok:true,json:async()=>input}),setTimeout,clearTimeout};
 vm.createContext(context);vm.runInContext(source+`\nrenderSide=()=>{};render=()=>publishContext();globalThis.testing={chooseMandate,renderDetail,renderSources,openSource,setCatalog:value=>{mandateCatalog=value}}`,context);context.testing.setCatalog({defaultMandat:'mandat-a',showCountries:false,countries:[{id:'france',label:'France',code:'FR'}],mandats:[{...metadata,...changes}]});await context.testing.chooseMandate('mandat-a');return {testing:context.testing,window,node};
}
const expected=metadata.repositorySourceBase+'SRC-001.md';
test('A source URL requires a known source in the active mandate and uses only the published repository base',async()=>{
 const env=await setup();const link=env.window.clairSourceRepositoryUrl;assert.equal(link('SRC-001','mandat-a'),expected);assert.equal(link('SRC-001','mandat-b'),'');assert.equal(link('SRC-999','mandat-a'),'');assert.equal(link('../SRC-001','mandat-a'),'');assert.equal(link('SRC-001'), '');assert.equal(link('SRC-001.md','mandat-a'),'');
});
test('Cards, source modal, proofs and citations link to the GitHub source notice while preserving external originals',async()=>{
 const env=await setup();env.testing.renderSources();const cards=env.node('#source-results').innerHTML;assert.ok(cards.includes(expected));assert.match(cards,/Fiche source sur GitHub/);assert.match(cards,/https:\/\/example.org\/original/);assert.match(cards,/https:\/\/example.org\/archive/);
 env.testing.openSource('SRC-001');const sourceModal=env.node('#detail-body').innerHTML;assert.ok(sourceModal.includes(expected));assert.match(sourceModal,/Fiche documentaire du dépôt/);assert.match(sourceModal,/https:\/\/example.org\/original/);
 env.testing.renderDetail('M-001');const detail=env.node('#detail-body').innerHTML;assert.equal(detail.split(expected).length-1,2);assert.match(detail,/https:\/\/example.org\/proof/);assert.match(detail,/https:\/\/example.org\/citation/);assert.match(detail,/target="_blank" rel="noopener noreferrer"/);
});
test('Absent repository metadata does not invent GitHub links or leave an empty notice',async()=>{
 const env=await setup({repositoryUrl:undefined,repositorySourceBase:undefined});assert.equal(env.window.clairSourceRepositoryUrl('SRC-001','mandat-a'),'');env.testing.openSource('SRC-001');assert.doesNotMatch(env.node('#detail-body').innerHTML,/Fiche source sur GitHub|source-repository/);env.testing.renderDetail('M-001');assert.doesNotMatch(env.node('#detail-body').innerHTML,/Fiche source sur GitHub/);
});
test('Unsafe or mismatched repository metadata cannot create a source link',async()=>{
 for(const changes of [
  {repositorySourceBase:'javascript:alert(1)'},
  {repositorySourceBase:'https://github.com.evil.test/omni60sec/lesmandats/blob/main/content/sources/'},
  {repositorySourceBase:'https://github.com/other/repo/blob/main/content/sources/'},
  {repositorySourceBase:metadata.repositorySourceBase+'?download=1'},
  {repositorySourceBase:'https://user:secret@github.com/omni60sec/lesmandats/blob/main/content/sources/'},
  {repositorySourceBase:'https://github.com/omni60sec/lesmandats/blob//content/sources/'},
  {repositoryUrl:'http://github.com/omni60sec/lesmandats'}
 ]){const env=await setup(changes);assert.equal(env.window.clairSourceRepositoryUrl('SRC-001','mandat-a'),'')}
});

test('Measure references use their own scoped GitHub notice and never invent a source reference',async()=>{
 const env=await setup();const link=env.window.clairMeasureRepositoryUrl;assert.equal(link('M-001','mandat-a'),metadata.repositoryMeasureBase+'M-001.md');assert.equal(link('M-001','mandat-b'),'');assert.equal(link('M-002','mandat-a'),'');assert.equal(link('SRC-001','mandat-a'),'');assert.equal(env.window.clairSourceRepositoryUrl('M-001','mandat-a'),'');const missing=await setup({repositoryMeasureBase:undefined});assert.equal(missing.window.clairMeasureRepositoryUrl('M-001','mandat-a'),'');
});

test('Every known source in the assessment reference list is linked without altering separators or exposing markup',async()=>{
 const input=structuredClone(data);input.sheets.Sources.push({...record,'ID source':'SRC-002',Titre:'Une autre source'});const references='SRC-001 ; SRC-002\nSRC-001 / SRC-999 — <img src=x onerror=alert(1)>';input.sheets.Bilan=[{'ID mesure':'M-001',Verdict:'Tenu',Justification:'Un bilan','Toutes les sources du bilan':references}];
 const env=await setup({},input);env.testing.renderDetail('M-001');const detail=env.node('#detail-body').innerHTML;const list=detail.match(/<small>Toutes les sources du bilan<\/small><p style="white-space:pre-wrap">([\s\S]*?)<\/p>/)[1];assert.equal(list.split(expected).length-1,2);assert.ok(list.includes(metadata.repositorySourceBase+'SRC-002.md'));assert.doesNotMatch(list,/href="[^"]*SRC-999/);assert.match(list,/aria-label="SRC-001 — Fiche source sur GitHub"/);
 const withoutLinks=list.replace(/<a\b[^>]*>([^<]+)<\/a>/g,'$1');assert.equal(withoutLinks,'SRC-001 ; SRC-002\nSRC-001 / SRC-999 — &lt;img src=x onerror=alert(1)&gt;');assert.doesNotMatch(list,/<img/);
 const missing=await setup({repositorySourceBase:undefined},input);missing.testing.renderDetail('M-001');const noLinks=missing.node('#detail-body').innerHTML.match(/<small>Toutes les sources du bilan<\/small><p style="white-space:pre-wrap">([\s\S]*?)<\/p>/)[1];assert.equal(noLinks,withoutLinks);
});
test('Reference linking matches complete source identifiers, not look-alike words',async()=>{
 const input=structuredClone(data);input.sheets.Bilan=[{'ID mesure':'M-001',Verdict:'Tenu','Toutes les sources du bilan':'XSRC-001 SRC-001x éSRC-001 SRC-001-extra (SRC-001)'}];const env=await setup({},input);env.testing.renderDetail('M-001');const list=env.node('#detail-body').innerHTML.match(/<small>Toutes les sources du bilan<\/small><p style="white-space:pre-wrap">([\s\S]*?)<\/p>/)[1];assert.equal(list.split(expected).length-1,1);assert.match(list,/XSRC-001 SRC-001x éSRC-001 SRC-001-extra/);
});
