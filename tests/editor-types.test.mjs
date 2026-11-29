import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../editor/editor.js',import.meta.url),'utf8').replace(/\nstart\(\);\s*$/,'');
const html=fs.readFileSync(new URL('../editor/index.html',import.meta.url),'utf8');
class Element {
 constructor(tag='div'){this.tagName=tag;this.children=[];this.value='';this.textContent='';this.dataset={};this.hidden=false;this.disabled=false;this.open=false;this.classList={toggle(){}}}
 append(...nodes){this.children.push(...nodes)}replaceChildren(...nodes){this.children=nodes}setAttribute(){}addEventListener(){}querySelectorAll(){return []}focus(){}showModal(){this.open=true}close(){this.open=false}
}
const metadata=(id,type,office='Fonction libre')=>({id,...(type?{type,country:'france'}:{}),title:'Mandat '+id,person:'Équipe '+id,office,territory:'Territoire '+id,startYear:2020,endYear:2026,assessmentDate:''});
const catalog={token:'test-token',countries:[{id:'france',label:'France',code:'FR'}],defaultCountry:'france',defaultMandat:'national',mandats:[metadata('ville','municipal'),metadata('national','presidentiel'),metadata('ancien',undefined,'Président'),metadata('autre','autre')]};
function setup({requested='national',fetcher}={}){
 const nodes=new Map(),node=key=>{if(!nodes.has(key))nodes.set(key,new Element());return nodes.get(key)};
 const location=new URL('http://127.0.0.1:8765/editor/?mandat='+requested);
 const document={querySelector:node,querySelectorAll:()=>[],createElement:tag=>new Element(tag)};
 const context={document,window:{addEventListener(){}},location,history:{replaceState(a,b,url){location.href=new URL(url,location).href}},URL,URLSearchParams,console,setTimeout,clearTimeout,FormData:class{constructor(form){return Object.entries(form.values)}},fetch:fetcher|| (async()=>({ok:true,json:async()=>structuredClone(catalog)}))};
 vm.createContext(context);vm.runInContext(source+'\nglobalThis.testing={state,renderMandates,renderCountryChoices,loadCatalog,createMandate,setBusy,skipStart:()=>{start=async()=>{}}};',context);
 context.testing.state.catalog=structuredClone(catalog);context.testing.state.mandate=requested;context.testing.state.token=catalog.token;
 return {testing:context.testing,node,location};
}

test('Editor groups every existing mandate by explicit type and preserves stable IDs and export URLs',()=>{
 const {testing,node,location}=setup();testing.renderMandates();
 const groups=node('#mandate-select').children;
 assert.deepEqual(groups.map(group=>group.label),['Mandats présidentiels','Mandats municipaux','Autres mandats','Type non renseigné']);
 assert.deepEqual(groups.flatMap(group=>group.children.map(option=>option.value)),['national','ville','autre','ancien']);
 assert.equal(node('#mandate-type').textContent,'Mandat présidentiel');
 assert.equal(node('#mandate-country').hidden,true);
 assert.doesNotMatch(groups[0].children[0].textContent,/France|Pays/);
 assert.equal(node('#mandate-select').value,'national');
 assert.equal(node('#export-csv').href,'/api/export.csv.zip?mandat=national');
 assert.equal(location.search,'?mandat=national');
 testing.state.mandate='ancien';testing.renderMandates();
 assert.equal(node('#mandate-type').textContent,'Type non renseigné');
 assert.equal(node('#mandate-country').hidden,true);
 assert.equal(testing.state.catalog.mandats[2].type,undefined);
 assert.equal(testing.state.catalog.mandats[2].country,undefined);
});

test('An unknown explicit mandate remains blocked while valid grouped choices stay available',async()=>{
 const {testing,node,location}=setup({requested:'inconnu'});
 await assert.rejects(testing.loadCatalog(),error=>error.code==='unknown_mandat');
 assert.equal(testing.state.mandate,'inconnu');
 assert.equal(node('#mandate-select').children[0].disabled,true);
 assert.equal(node('#mandate-select').children.filter(item=>item.tagName==='optgroup').length,4);
 assert.equal(node('#mandate-type').hidden,true);
 assert.equal(node('#mandate-country').hidden,true);
 assert.equal(node('#export-csv').hidden,true);
 assert.equal(location.search,'?mandat=inconnu');
});

test('Creation sends the chosen country and type with the free office and optional values through the existing protected API',async()=>{
 const requests=[];
 const {testing,node}=setup({fetcher:async(path,options)=>{requests.push({path,...options});return {ok:true,json:async()=>({mandat:{id:'nouvelle-equipe'}})}}});
 testing.skipStart();
 node('#mandate-form').values={id:'nouvelle-equipe',title:'Nouvelle équipe',country:'france',type:'municipal',person:'Une équipe',office:'Maire déléguée',territory:'Une ville',startYear:'2026',endYear:'',assessmentDate:'',description:''};
 await testing.createMandate({preventDefault(){}});
 assert.equal(requests.length,1);assert.equal(requests[0].path,'/api/mandats');
 assert.equal(requests[0].headers['X-Clair-Token'],'test-token');
 assert.deepEqual(JSON.parse(requests[0].body),{id:'nouvelle-equipe',title:'Nouvelle équipe',country:'france',type:'municipal',person:'Une équipe',office:'Maire déléguée',territory:'Une ville',startYear:2026,endYear:null,assessmentDate:'',description:''});
 assert.equal(testing.state.mandate,'nouvelle-equipe');
});

test('The type choice defaults to Autre and is disabled with the creation form during a write',()=>{
 assert.match(html,/<select id="mandate-type-input" name="type"[^>]*>[\s\S]*?<option value="autre" selected>Autre<\/option><\/select>/);
 const {testing,node}=setup();const choice=node('#mandate-type-input'),country=node('#mandate-country-input');
 node('#mandate-form').querySelectorAll=selector=>selector.split(',').includes('select')?[choice,country]:[];
 testing.setBusy(true);assert.equal(choice.disabled,true);assert.equal(country.disabled,true);assert.equal(node('#mandate-search').disabled,true);
 testing.setBusy(false);assert.equal(choice.disabled,false);assert.equal(country.disabled,false);
});

test('Country choices come from the catalog and default to its declared country without inventing others',()=>{
 const {testing,node}=setup();testing.renderCountryChoices();
 assert.deepEqual(node('#mandate-country-input').children.map(option=>[option.value,option.textContent]),[['france','France']]);
 assert.equal(node('#mandate-country-input').value,'france');
 assert.equal(node('#mandate-country-field').hidden,true);
 assert.doesNotMatch(html,/bêta|editor-beta/);
 testing.state.catalog.mandats[1].territory='France';testing.renderMandates();assert.doesNotMatch(node('#mandate-context').textContent,/France/);
 testing.state.catalog.countries.push({id:'suisse',label:'Suisse',code:'CH'});testing.renderCountryChoices();testing.renderMandates();
 assert.equal(node('#mandate-country-field').hidden,false);assert.equal(node('#mandate-country').hidden,false);assert.equal(node('#mandate-country').textContent,'France');
 testing.state.mandate='ancien';testing.renderMandates();assert.equal(node('#mandate-country').textContent,'Pays non renseigné');
 testing.state.catalog.countries=[];testing.renderCountryChoices();
 assert.equal(node('#mandate-country-input').value,'');
 assert.equal(node('#mandate-country-input').children[0].textContent,'Aucun pays configuré');
});

test('Country names, codes and accented types are searchable without changing the active mandate or draft',()=>{
 const {testing,node,location}=setup();
 testing.state.catalog.countries.push({id:'suisse',label:'Suisse',code:'CH'});testing.state.catalog.mandats[3].country='suisse';
 testing.state.queue=[{op:{action:'add',table:'mesures',row:{Mesure:'Brouillon'}}}];
 const visible=()=>node('#mandate-select').children.flatMap(group=>group.children.map(option=>option.value));
 for(const query of ['suisse','CH autre']){node('#mandate-search').value=query;testing.renderMandates();assert.deepEqual(visible(),['national','autre']);assert.match(node('#mandate-search-state').textContent,/1 mandat correspond/)}
 node('#mandate-search').value='fr PRÉSIDENTIEL';testing.renderMandates();assert.deepEqual(visible(),['national']);
 node('#mandate-search').value='introuvable';testing.renderMandates();assert.deepEqual(visible(),['national']);assert.match(node('#mandate-search-state').textContent,/Aucun mandat.*actuel reste sélectionné/);
 assert.equal(testing.state.mandate,'national');assert.equal(node('#mandate-select').value,'national');assert.equal(location.search,'?mandat=national');assert.equal(testing.state.queue.length,1);
 node('#mandate-search').value='';testing.renderMandates();assert.equal(visible().length,4);assert.equal(node('#mandate-search-state').hidden,true);
});

test('A missing or unknown creation country is rejected before sending a write',async()=>{
 let calls=0;const {testing,node}=setup({fetcher:async()=>{calls++;throw Error('Unexpected request')}});
 for(const country of ['', 'inconnu']){node('#mandate-form').values={country};await testing.createMandate({preventDefault(){}});assert.match(node('#mandate-message').textContent,/Choisissez un pays présent dans le catalogue/)}
 assert.equal(calls,0);assert.equal(testing.state.mandate,'national');
});
