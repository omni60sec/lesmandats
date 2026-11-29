import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {brotliDecompressSync} from 'node:zlib';
import {embeddingKey} from '../scripts/embedding-cache.mjs';
import {sha256} from '../scripts/build-assets.mjs';

test('The build resolves country/type folders and legacy bundles while preserving public mandate URLs',async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'clair-build-paths-'));
 try{
  for(const name of ['scripts','web'])await fs.cp(name,path.join(root,name),{recursive:true,filter:p=>!p.includes('__pycache__')});
  for(const name of ['package.json','config.json'])await fs.copyFile(name,path.join(root,name));
  await fs.symlink(path.resolve('node_modules'),path.join(root,'node_modules'),'dir');
  execFileSync('python',['-c',`
import json, sys, shutil
from pathlib import Path
sys.path.insert(0,'scripts')
import mandates, dataset
root=Path('.')
(root/'mandats').mkdir()
catalog={'version':1,'countries':[{'id':'france','label':'France','code':'FR'},{'id':'belgique','label':'Belgique','code':'BE'}],'defaultCountry':'france','defaultMandat':None,'mandats':[]}
(root/'mandats/index.json').write_text(json.dumps(catalog))
for identifier,country,kind in [('france-presidentiel','france','presidentiel'),('france-municipal','france','municipal'),('belgique-autre','belgique','autre'),('legacy-flat','france','autre')]:
    mandates.create_mandate(root,{'id':identifier,'country':country,'type':kind,'title':identifier,'person':'Équipe de test','office':'Fonction de test','territory':'Territoire de test','startYear':2020,'endYear':2026})
dataset.apply_operations([{'action':'add','table':'mesures','row':{'ID mesure':'M-001','Mesure':'Santé de test','Thématique':'Santé'}},{'action':'add','table':'mesures','row':{'ID mesure':'M-002','Mesure':'École de test','Thématique':'Éducation'}}],apply=True,root=mandates.resolve(root,'france-presidentiel'))
catalog=json.loads((root/'mandats/index.json').read_text())
legacy=catalog['mandats'][-1]
shutil.move(str(mandates.resolve(root,legacy['id'])),str(root/'mandats'/legacy['id']))
legacy.pop('country');legacy.pop('type')
(root/'mandats/index.json').write_text(json.dumps(catalog))
`],{cwd:root,stdio:'pipe'});
  execFileSync('python',['scripts/prepare_data.py'],{cwd:root,stdio:'pipe'});
  execFileSync('git',['init','--quiet','--initial-branch=main'],{cwd:root,stdio:'pipe'});
  execFileSync('git',['-c','user.name=Clair test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--quiet','--allow-empty','-m','Build fixture'],{cwd:root,stdio:'pipe'});
  const revision=execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim();
  execFileSync(process.execPath,['scripts/build.mjs','--lexical'],{cwd:root,stdio:'pipe',env:{...process.env,GITHUB_ACTIONS:'true'}});
  const catalog=JSON.parse(await fs.readFile(path.join(root,'dist/mandats.json'),'utf8'));
  assert.equal(catalog.mandats.length,4);
  assert.equal(catalog.showCountries,false);
  assert.equal(catalog.releaseChannel,undefined);
  assert.deepEqual(catalog.countries.map(item=>item.id),['france','belgique']);
  assert.equal(catalog.defaultCountry,'france');
  for(const item of catalog.mandats){
   assert.equal(item.dataUrl,`mandats/${item.id}/data.json`);
   assert.equal(item.ragBase,`mandats/${item.id}/rag/`);
   const data=JSON.parse(await fs.readFile(path.join(root,'dist',item.dataUrl),'utf8'));
   const manifest=JSON.parse(await fs.readFile(path.join(root,'dist',item.ragBase,'manifest.json'),'utf8'));
   assert.equal(data.mandateId,item.id);
   assert.equal(data.mandate.country,item.country);
   assert.equal(data.mandate.type,item.type);
   assert.equal(manifest.corpusVersion,data.corpusVersion);
   assert.equal(manifest.semantic,false);assert.equal(manifest.indexVersion,4);assert.equal(manifest.shards.length,item.id==='france-presidentiel'?2:0);
   assert.equal(manifest.chunks,item.id==='france-presidentiel'?2:0);
   for(const descriptor of [item.dataAsset,item.ragManifestAsset,...manifest.shards.map(shard=>shard.chunks)]){
    assert.match(descriptor.hash,/^[a-f0-9]{64}$/);assert.ok(Number.isInteger(descriptor.bytes));
    for(const url of [descriptor.url,descriptor.brotli.url]){
     assert.ok(!url.startsWith('/')&&!/^[a-z]+:/i.test(url));
     assert.equal(new URL(url,'https://example.test/lesmandats/').pathname,'/lesmandats/'+url);
     assert.equal(new URL(url,'https://example.test/').pathname,'/'+url);
     assert.ok((await fs.stat(path.join(root,'dist',url))).isFile());
    }
    const bytes=await fs.readFile(path.join(root,'dist',descriptor.url));assert.equal(sha256(bytes),descriptor.hash);assert.equal(bytes.length,descriptor.bytes);
    assert.deepEqual(brotliDecompressSync(await fs.readFile(path.join(root,'dist',descriptor.brotli.url))),bytes);
   }
   assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'dist',item.dataAsset.url),'utf8')),data);
   assert.deepEqual(JSON.parse(await fs.readFile(path.join(root,'dist',item.ragManifestAsset.url),'utf8')),manifest);
   assert.ok(item.repositorySourceBase.startsWith(`https://github.com/omni60sec/lesmandats/blob/${revision}/mandats/`));
   assert.ok(item.repositorySourceBase.endsWith('/content/sources/'));
  }
  assert.equal(catalog.mandats.find(item=>item.id==='belgique-autre').country,'belgique');
  assert.match(catalog.mandats.find(item=>item.id==='belgique-autre').repositorySourceBase,/\/belgique\/autres\/belgique-autre\/content\/sources\/$/);
  assert.equal(catalog.mandats.find(item=>item.id==='legacy-flat').country,undefined);
  // Cached vectors make the semantic build independent from model downloads.
  // This intentionally invalid model name would fail if the extractor were loaded.
  const config=JSON.parse(await fs.readFile(path.join(root,'config.json'),'utf8'));
  config.embedding={model:'clair/no-model-should-load',revision:'test',dtype:'q8',dimensions:3,pooling:'mean',normalize:true,queryPrefix:'query: ',passagePrefix:'passage: '};
  await fs.writeFile(path.join(root,'config.json'),JSON.stringify(config));
  const normalized=JSON.parse(await fs.readFile(path.join(root,'mandats/france/presidentiels/france-presidentiel/data/normalized/chunks.json'),'utf8'));
  const vectorMap=new Map(normalized.map((chunk,index)=>[chunk.id,[index,0.25,-0.5]]));
  await fs.mkdir(path.join(root,'.cache/vectors'),{recursive:true});
  for(const chunk of normalized)await fs.writeFile(path.join(root,'.cache/vectors',embeddingKey(chunk,config.embedding)+'.json'),JSON.stringify(vectorMap.get(chunk.id)));
  const log=execFileSync(process.execPath,['scripts/build.mjs'],{cwd:root,encoding:'utf8',env:{...process.env,GITHUB_ACTIONS:'true'}});
  assert.match(log,/"embeddingsReused":2/);assert.match(log,/"embeddingsComputed":0/);
  const semanticCatalog=JSON.parse(await fs.readFile(path.join(root,'dist/mandats.json'),'utf8'));
  const item=semanticCatalog.mandats.find(item=>item.id==='france-presidentiel');
  const semanticManifest=JSON.parse(await fs.readFile(path.join(root,'dist',item.ragManifestAsset.url),'utf8'));
  assert.equal(semanticManifest.indexVersion,4);assert.equal(semanticManifest.semantic,true);
  for(const shard of semanticManifest.shards){
   const records=JSON.parse(await fs.readFile(path.join(root,'dist',shard.chunks.url),'utf8'));
   const bytes=await fs.readFile(path.join(root,'dist',shard.vectors.url));
   assert.equal(sha256(bytes),shard.vectors.hash);assert.equal(bytes.length,shard.chunkCount*3*4);
   assert.deepEqual(brotliDecompressSync(await fs.readFile(path.join(root,'dist',shard.vectors.brotli.url))),bytes);
   for(let row=0;row<records.length;row++)assert.deepEqual([0,1,2].map(column=>bytes.readFloatLE((row*3+column)*4)),vectorMap.get(records[row].id));
  }
  await assert.rejects(fs.access(path.join(root,'dist',item.ragBase,'vectors.bin')));
  await assert.rejects(fs.access(path.join(root,'dist',item.ragBase,'chunks.json')));
  assert.ok((await fs.stat(path.join(root,'dist/assets/asset-cache.js'))).isFile());

 }finally{await fs.rm(root,{recursive:true,force:true})}
});
