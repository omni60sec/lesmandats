import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createIndex,restoreIndex,serializeIndex,retrieve,validCitationIds} from '../web/search-core.mjs';
const bundlePath=execFileSync('python',['-c',"import sys; from pathlib import Path; sys.path.insert(0, 'scripts'); from mandates import resolve; print(resolve(Path('.')))"],{cwd:new URL('..',import.meta.url),encoding:'utf8'}).trim();
const chunks=JSON.parse(fs.readFileSync(bundlePath+'/data/normalized/chunks.json','utf8'));
const db=createIndex(chunks);
test('Exact measure identifier retrieves the requested measure',()=>assert.ok(retrieve(db,chunks.find(c=>c.measureId).measureId).some(h=>h.document.measureId===chunks.find(c=>c.measureId).measureId)));
test('French search handles accented words',()=>{const sample=createIndex([{...chunks[0],id:'accent-test',text:'Développer la télémédecine',title:'Santé'}]);assert.ok(retrieve(sample,'télémédecine').some(h=>h.id==='accent-test'))});
test('Serialized index retains search results',()=>assert.deepEqual(retrieve(restoreIndex(serializeIndex(db)),'maisons santé').map(h=>h.id),retrieve(db,'maisons santé').map(h=>h.id)));
test('Citation validation excludes invented references',()=>assert.deepEqual(validCitationIds('Oui [P-001]. Faux [P-999].',[{id:'P-001'}]),['P-001']));
test('Hybrid search supports provided vectors',()=>{
  const items=[{...chunks[0],id:'a',text:'habitation logement'},{...chunks[0],id:'b',text:'école enseignement'}];
  const index=createIndex(items,[[1,0,0],[0,1,0]],3);
  assert.ok(retrieve(index,'logement',{vector:[1,0,0]}).some(h=>h.id==='a'));
});
import {embeddingKey} from '../scripts/embedding-cache.mjs';
test('Embedding cache invalidates only on model or embedded text changes',()=>{
 const cfg={model:'test',revision:'v1',passagePrefix:'passage: '};
 const c={id:'M-001',title:'Santé',text:'Un constat',verdict:'Tenu'};
 assert.equal(embeddingKey(c,cfg),embeddingKey({...c,id:'M-002',verdict:'Non tenu'},cfg));
 assert.notEqual(embeddingKey(c,cfg),embeddingKey({...c,text:'Autre constat'},cfg));
 assert.notEqual(embeddingKey(c,cfg),embeddingKey(c,{...cfg,revision:'v2'}));
});
test('Rebuilt index excludes deleted records and includes modifications',()=>{
 const old={...chunks[0],id:'old',text:'xylophone',title:'ancien'};
 const keep={...chunks[0],id:'keep',text:'chocolat',title:'stable'};
 assert.ok(retrieve(createIndex([old,keep]),'xylophone').some(h=>h.id==='old'));
 const current=createIndex([{...keep,text:'pistache'}]);
 assert.equal(retrieve(current,'xylophone').length,0);
 assert.equal(retrieve(current,'chocolat').length,0);
 assert.equal(retrieve(current,'pistache')[0].id,'keep');
});
test('Context strictly scopes all three search modes, including empty selections',()=>{
 const items=[{...chunks[0],id:'a',measureId:'M-1',title:'école',text:'école'},{...chunks[0],id:'b',measureId:'M-2',title:'école',text:'école'}];
 const idx=createIndex(items,[[1,0,0],[1,0,0]],3);
 for(const mode of ['fulltext','vector','hybrid']){
   const hits=retrieve(idx,'école',{mode,vector:[1,0,0],measureIds:['M-2']});
   assert.ok(hits.length);assert.ok(hits.every(h=>h.document.measureId==='M-2'));
   assert.equal(retrieve(idx,'école',{mode,vector:[1,0,0],measureIds:[]}).length,0);
 }
});
test('A source document is included only in the context of linked measures',()=>{
 const items=[{...chunks[0],id:'link',sourceId:'SRC-1',measureId:'M-1',text:'rapport'},{...chunks[0],id:'doc',sourceId:'SRC-1',measureId:'',text:'rapport'}];
 assert.ok(retrieve(createIndex(items),'rapport',{measureIds:['M-1']}).some(h=>h.id==='doc'));
 assert.equal(retrieve(createIndex(items),'rapport',{measureIds:['M-2']}).length,0);
});

test('Separate mandate indexes isolate identical measure and proof IDs in every retrieval mode',()=>{
 const a=createIndex([{...chunks[0],id:'P-001',measureId:'M-001',title:'Mandat A',text:'Bibliothèque municipale alpha'}],[[1,0,0]],3);
 const b=createIndex([{...chunks[0],id:'P-001',measureId:'M-001',title:'Mandat B',text:'Bibliothèque municipale beta'}],[[1,0,0]],3);
 for(const mode of ['fulltext','vector','hybrid']){
  const left=retrieve(a,'bibliothèque',{mode,vector:[1,0,0],measureIds:['M-001']}),right=retrieve(b,'bibliothèque',{mode,vector:[1,0,0],measureIds:['M-001']});assert.ok(left.length&&right.length);assert.ok(left.every(hit=>hit.document.title==='Mandat A'));assert.ok(right.every(hit=>hit.document.title==='Mandat B'));
 }
});
test('A new mandate without records has a valid empty index',()=>{assert.deepEqual(retrieve(createIndex([]),'école',{measureIds:[]}),[])});
test('Explicit document scope survives loading one thematic shard without its cross-theme relation',()=>{
 const document={...chunks[0],id:'doc-scoped',measureId:'',sourceId:'SRC-1',title:'Rapport territorial',text:'rapport territorial',scopeKeys:['M-1','M-2']};
 const index=createIndex([document],[[1,0,0]],3);
 for(const mode of ['fulltext','hybrid','vector']){
  assert.equal(retrieve(index,'rapport',{mode,vector:[1,0,0],measureIds:['M-2']})[0]?.id,'doc-scoped');
  assert.equal(retrieve(index,'rapport',{mode,vector:[1,0,0],measureIds:['M-3']}).length,0);
 }
});
