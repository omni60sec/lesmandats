import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {brotliDecompressSync} from 'node:zlib';
import {writeAsset,sha256,stableJson} from '../scripts/build-assets.mjs';
import {createShards,shardVectorBytes} from '../scripts/rag-shards.mjs';

function fixture(){
 const site={sheets:{Mesures:[{'ID mesure':'M-1','Thématique':'Santé'},{'ID mesure':'M-2','Thématique':'Éducation'},{'ID mesure':'M-3','Thématique':'Santé'}],
  Preuves:[{'ID mesure':'M-1','ID source':'SRC-1'},{'ID mesure':'M-2','ID source':'SRC-1'}],
  Citations:[{'ID mesure':'M-1','ID source':'SRC-2'}],
  Bilan:[{'ID mesure':'M-2','Toutes les sources du bilan':'SRC-3'}],
  'Par thématique':[{'ID mesure':'M-1','Thématique':'Éducation'}]}};
 const chunk=(id,measureId,sourceId='',theme='')=>({id,measureId,sourceId,theme,title:id,text:'Texte '+id,kind:measureId?'mesure':'document'});
 return {site,chunks:[chunk('M-1','M-1','','Éducation'),chunk('M-2','M-2'),chunk('M-3','M-3'),chunk('DOC-shared','','SRC-1'),chunk('DOC-health','','SRC-2'),chunk('DOC-bilan','','SRC-3'),chunk('DOC-orphan','','SRC-9')]};
}

test('Published assets use the uncompressed SHA256 and matching Brotli bytes with portable URLs',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'clair-assets-'));
 try{
  const bytes=Buffer.from(stableJson({text:'Réserves, citations et école. '.repeat(100)}));
  const asset=await writeAsset(root,'mandats/test/rag','theme-chunks','.json',bytes);
  assert.equal(asset.hash,sha256(bytes));assert.equal(asset.bytes,bytes.length);assert.ok(asset.url.includes(asset.hash));
  const raw=await fs.readFile(path.join(root,asset.url)),compressed=await fs.readFile(path.join(root,asset.brotli.url));
  assert.deepEqual(raw,bytes);assert.deepEqual(brotliDecompressSync(compressed),bytes);assert.equal(asset.brotli.bytes,compressed.length);assert.ok(compressed.length<bytes.length);
  for(const url of [asset.url,asset.brotli.url]){assert.ok(!url.startsWith('/')&&!/^[a-z]+:/i.test(url));for(const base of ['https://example.test/','https://example.test/lesmandats/'])assert.equal(new URL(url,base).href,base+url)}
  assert.deepEqual(await writeAsset(root,'mandats/test/rag','theme-chunks','.json',bytes),asset);
  const changed=await writeAsset(root,'mandats/test/rag','theme-chunks','.json',Buffer.from('Texte corrigé'));
  assert.notEqual(changed.url,asset.url);assert.notEqual(changed.hash,asset.hash);
  await assert.rejects(writeAsset(root,'../outside','unsafe','.json','x'),/Chemin/);
 }finally{await fs.rm(root,{recursive:true,force:true})}
});

test('Shards follow the primary theme, cover every unique chunk, and copy shared sources with complete scopes',()=>{
 const {site,chunks}=fixture(),original=structuredClone(chunks),result=createShards(chunks,site);
 const health=result.shards.find(shard=>shard.theme==='Santé'),education=result.shards.find(shard=>shard.theme==='Éducation'),orphan=result.shards.find(shard=>shard.id==='documents-sans-mesure');
 assert.deepEqual(health.measureIds,['M-1','M-3']);assert.deepEqual(education.measureIds,['M-2']);assert.deepEqual(orphan.measureIds,[]);
 assert.ok(health.chunks.some(chunk=>chunk.id==='M-1'));assert.ok(!education.chunks.some(chunk=>chunk.id==='M-1'));
 assert.deepEqual(health.chunks.find(chunk=>chunk.id==='DOC-shared').scopeKeys,['M-1','M-2']);
 assert.deepEqual(health.chunks.find(chunk=>chunk.id==='DOC-shared'),education.chunks.find(chunk=>chunk.id==='DOC-shared'));
 assert.deepEqual(health.chunks.find(chunk=>chunk.id==='DOC-health').scopeKeys,['M-1']);
 assert.deepEqual(education.chunks.find(chunk=>chunk.id==='DOC-bilan').scopeKeys,['M-2']);
 assert.deepEqual(orphan.chunks.map(chunk=>chunk.id),['DOC-orphan']);assert.deepEqual(orphan.chunks[0].scopeKeys,[]);
 assert.equal(result.chunks.length,chunks.length);assert.equal(result.shards.flatMap(shard=>shard.chunks).length,chunks.length+1);
 assert.deepEqual([...new Set(result.shards.flatMap(shard=>shard.chunks.map(chunk=>chunk.id)))].sort(),chunks.map(chunk=>chunk.id).sort());
 assert.deepEqual(chunks,original);
});

test('Sharding is deterministic, deduplicates identical IDs and rejects conflicting records',()=>{
 const {site,chunks}=fixture(),first=createShards(chunks,site);
 assert.deepEqual(createShards([...chunks].reverse(),site),first);
 assert.deepEqual(createShards([...chunks,structuredClone(chunks[0])],site),first);
 assert.throws(()=>createShards([...chunks,{...chunks[0],text:'Texte différent'}],site),/ambigu/);
 assert.throws(()=>createShards([{...chunks[0],measureId:'M-absente'}],site),/mesure inconnue/);
 assert.deepEqual(createShards([],{sheets:{Mesures:[]}}),{chunks:[],shards:[]});
});

test('Changing a measure leaves unrelated thematic and orphan assets unchanged',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'clair-shard-diff-'));
 try{
  const {site,chunks}=fixture(),before=createShards(chunks,site);
  const after=createShards(chunks.map(chunk=>chunk.id==='M-1'?{...chunk,text:'Contenu corrigé'}:chunk),site);
  for(const previous of before.shards){
   const current=after.shards.find(shard=>shard.id===previous.id);
   const a=await writeAsset(root,'mandats/test/rag',previous.id+'-chunks','.json',stableJson(previous.chunks));
   const b=await writeAsset(root,'mandats/test/rag',current.id+'-chunks','.json',stableJson(current.chunks));
   if(previous.theme==='Santé')assert.notEqual(a.hash,b.hash);else assert.deepEqual(a,b);
  }
 }finally{await fs.rm(root,{recursive:true,force:true})}
});

test('Shard vector rows align with chunk order, including each copy of shared documents',()=>{
 const {site,chunks}=fixture(),result=createShards(chunks,site),vectors=new Map(result.chunks.map((chunk,i)=>[chunk.id,[i,0.25,-0.5]]));
 for(const shard of result.shards){
  const bytes=shardVectorBytes(shard.chunks,vectors,3);assert.equal(bytes.length,shard.chunks.length*3*4);
  shard.chunks.forEach((chunk,row)=>assert.deepEqual([0,1,2].map(column=>bytes.readFloatLE((row*3+column)*4)),vectors.get(chunk.id)));
 }
 assert.throws(()=>shardVectorBytes(result.chunks,new Map(),3),/Vecteur absent/);
});
