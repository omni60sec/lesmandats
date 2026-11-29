import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto} from 'node:crypto';
import {IDBFactory} from 'fake-indexeddb';
import {createAssetLoader} from '../web/asset-cache.mjs';
import {createRagLoader,selectShards} from '../web/rag-loader.mjs';
import {retrieve} from '../web/search-core.mjs';

const baseURL='https://example.test/clair/';
function fixture(mandateId='mandat-a'){
 const files=new Map();
 const asset=(url,value)=>{
  const bytes=value instanceof Float32Array?Buffer.from(value.buffer):Buffer.from(JSON.stringify(value));
  files.set(new URL(url,baseURL).href,bytes);
  return {url,hash:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};
 };
 const record=(id,measureId,scopeKeys,sourceId='')=>({id,parentId:id,kind:measureId?'mesure':'document',measureId,sourceId,title:id+' '+mandateId,text:'Document commun '+id+' '+mandateId,theme:'',verdict:'',locator:'',url:'',scopeKeys});
 const shared=record('DOC-SHARED','',['M-001','M-002'],'SRC-001');
 const groups=[
  {id:'sante',measureIds:['M-001','M-003'],records:[record('A','M-001',['M-001']),record('A-OTHER','M-003',['M-003']),shared],vectors:[1,0,0,1,0,0,0.9,0.1,0]},
  {id:'ecole',measureIds:['M-002'],records:[record('B','M-002',['M-002']),shared],vectors:[0,1,0,0.9,0.1,0]},
  {id:'sans-mesure',measureIds:[],records:[record('ORPHAN','',[],'SRC-999')],vectors:[0,0,1]}
 ];
 const shards=groups.map(group=>({id:group.id,theme:group.id,measureIds:group.measureIds,chunkCount:group.records.length,chunks:asset(`mandats/${mandateId}/rag/${group.id}.json`,group.records),vectors:asset(`mandats/${mandateId}/rag/${group.id}.bin`,new Float32Array(group.vectors))}));
 return {files,asset,manifest:{indexVersion:4,mandateId,corpusVersion:'v1',semantic:true,embedding:{dimensions:3},chunks:5,shards}};
}
function network(fixtures){
 const files=new Map(fixtures.flatMap(f=>[...f.files])),requests=[],database=new IDBFactory();
 const freshLoad=()=>createAssetLoader({baseURL,indexedDB:database,crypto:webcrypto,DecompressionStream:undefined,fetch:async(url,{signal}={})=>{if(signal?.aborted)throw new DOMException('Aborted','AbortError');requests.push(url);assert(files.has(url),'Unexpected asset '+url);return new Response(files.get(url))}});
 return {files,requests,freshLoad,load:freshLoad()};
}
const loaderOptions=load=>({load,yieldToBrowser:async()=>{}});

test('No request at construction; lexical retrieval loads only intersecting theme shards and keeps the exact measure filter',async()=>{
 const f=fixture(),net=network([f]),loader=createRagLoader(f.manifest,loaderOptions(net.load));
 assert.equal(net.requests.length,0);
 const selection=await loader.prepare({measureIds:['M-001']});
 assert.deepEqual(net.requests,[new URL('mandats/mandat-a/rag/sante.json',baseURL).href]);
 assert.deepEqual(selection.shardIds,['sante']);assert.equal(selection.chunks.length,3);
 const hits=retrieve(selection.index,'document commun',{measureIds:['M-001'],mode:'fulltext'});
 assert.deepEqual(new Set(hits.map(hit=>hit.document.id)),new Set(['A','DOC-SHARED']));
 const sameShard=await loader.prepare({measureIds:['M-003']});assert.equal(sameShard.index,selection.index);assert.equal(net.requests.length,1);
 assert.deepEqual(retrieve(sameShard.index,'document commun',{measureIds:['M-003'],mode:'fulltext'}).map(hit=>hit.document.id),['A-OTHER']);
});

test('Lexical then semantic retrieval reuses text, loads only matching vectors, and preserves vector/document alignment',async()=>{
 const f=fixture(),net=network([f]),loader=createRagLoader(f.manifest,loaderOptions(net.load));
 await loader.prepare({measureIds:['M-001']});
 const semantic=await loader.prepare({measureIds:['M-001'],semantic:true});
 assert.deepEqual(net.requests.map(url=>url.split('/').at(-1)),['sante.json','sante.bin']);
 for(const mode of ['vector','hybrid']){
  const hits=retrieve(semantic.index,'document commun',{mode,vector:[1,0,0],measureIds:['M-001']});
  assert.equal(hits[0].document.id,'A');assert.deepEqual(new Set(hits.map(hit=>hit.document.id)),new Set(['A','DOC-SHARED']));
 }
 const again=await loader.prepare({measureIds:['M-001'],semantic:false});assert.equal(again.index,semantic.index);assert.equal(net.requests.length,2);
});

test('Expanding the selection loads only new groups and deduplicates shared documents before ranking',async()=>{
 const f=fixture(),net=network([f]),loader=createRagLoader(f.manifest,loaderOptions(net.load));
 await loader.prepare({measureIds:['M-001'],semantic:true});
 const expanded=await loader.prepare({measureIds:['M-001','M-002'],semantic:true});
 assert.deepEqual(net.requests.map(url=>url.split('/').at(-1)),['sante.json','sante.bin','ecole.json','ecole.bin']);
 assert.equal(expanded.chunks.length,4);assert.equal(expanded.chunks.filter(record=>record.id==='DOC-SHARED').length,1);
 assert.deepEqual(expanded.chunks.find(record=>record.id==='DOC-SHARED').scopeKeys,['M-001','M-002']);
 const school=retrieve(expanded.index,'document commun',{mode:'vector',vector:[0,1,0],measureIds:['M-002']});assert.equal(school[0].document.id,'B');assert(school.every(hit=>hit.document.scopeKeys.includes('M-002')));
});

test('Empty scope fetches nothing; unlinked documents are fetched only for an explicit global null scope',async()=>{
 const f=fixture(),net=network([f]),loader=createRagLoader(f.manifest,loaderOptions(net.load));
 assert.deepEqual(selectShards(f.manifest,[]),[]);assert.equal((await loader.prepare({measureIds:[]})).index,null);assert.equal(net.requests.length,0);
 assert.deepEqual(selectShards(f.manifest,['M-001']).map(shard=>shard.id),['sante']);
 const all=await loader.prepare({measureIds:null});assert.equal(all.chunks.length,5);assert(net.requests.some(url=>url.endsWith('sans-mesure.json')));assert(net.requests.every(url=>url.endsWith('.json')));
 const count=net.requests.length;assert.equal((await loader.prepare({measureIds:[],semantic:true})).chunks.length,0);assert.equal(net.requests.length,count);
});

test('Fresh loaders reuse hashed assets in IndexedDB while a changed corpus fetches only changed bytes',async()=>{
 const f=fixture(),net=network([f]);
 await createRagLoader(f.manifest,loaderOptions(net.load)).prepare({measureIds:['M-001'],semantic:true});assert.equal(net.requests.length,2);
 await createRagLoader(f.manifest,loaderOptions(net.freshLoad())).prepare({measureIds:['M-001'],semantic:true});assert.equal(net.requests.length,2);
 const updated=structuredClone(f.manifest),shard=updated.shards[0],url=new URL(shard.chunks.url,baseURL).href;
 const records=JSON.parse(net.files.get(url));records[0].text='Nouveau passage de la même mesure';
 const bytes=Buffer.from(JSON.stringify(records));net.files.set(url,bytes);shard.chunks={url:shard.chunks.url,hash:createHash('sha256').update(bytes).digest('hex'),bytes:bytes.length};updated.corpusVersion='v2';
 const selected=await createRagLoader(updated,loaderOptions(net.freshLoad())).prepare({measureIds:['M-001'],semantic:true});
 assert.equal(net.requests.length,3);assert.equal(net.requests.at(-1),url);assert.equal(selected.chunks[0].text,'Nouveau passage de la même mesure');
});

test('Equal chunk and measure IDs in another mandate never reuse the first mandate content',async()=>{
 const a=fixture('mandat-a'),b=fixture('mandat-b'),net=network([a,b]);
 const first=await createRagLoader(a.manifest,loaderOptions(net.load)).prepare({measureIds:['M-001']});
 const second=await createRagLoader(b.manifest,loaderOptions(net.load)).prepare({measureIds:['M-001']});
 assert(first.chunks.every(record=>record.text.includes('mandat-a')));assert(second.chunks.every(record=>record.text.includes('mandat-b')));assert.equal(net.requests.length,2);
});

test('An aborted shard load cannot build or publish an index and can be retried',async()=>{
 const f=fixture(),net=network([f]),controller=new AbortController();let resolve,first=true,builds=0;
 const gate=new Promise(r=>{resolve=r});
 const loader=createRagLoader(f.manifest,{...loaderOptions(async(asset,options)=>{if(first){first=false;await gate}return net.load(asset,{...options,signal:undefined})}),makeIndex:chunks=>{builds++;return chunks}});
 const pending=loader.prepare({measureIds:['M-001'],signal:controller.signal});controller.abort();resolve();
 await assert.rejects(pending,error=>error.name==='AbortError');assert.equal(builds,0);
 const retry=await loader.prepare({measureIds:['M-001']});assert.equal(retry.chunks.length,3);assert.equal(builds,1);
});

test('Malformed shard data and vector lengths fail before constructing a misleading index',async()=>{
 const f=fixture();
 const load=async(asset,{type})=>type==='json'?JSON.parse(f.files.get(new URL(asset.url,baseURL).href)):new Float32Array([1,0,0]).buffer;
 const loader=createRagLoader(f.manifest,loaderOptions(load));await assert.rejects(loader.prepare({measureIds:['M-001'],semantic:true}),/Index sémantique incomplet/);
 const invalid=createRagLoader(f.manifest,loaderOptions(async()=>[]));await assert.rejects(invalid.prepare({measureIds:['M-001']}),/Passages de recherche incomplets/);
 const lexical=structuredClone(f.manifest);lexical.semantic=false;
 await assert.rejects(createRagLoader(lexical,loaderOptions(load)).prepare({measureIds:['M-001'],semantic:true}),/Mots-clés/);
});
