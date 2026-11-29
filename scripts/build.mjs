import fs from 'node:fs/promises';
import path from 'node:path';
import {embeddingInput,embeddingKey} from './embedding-cache.mjs';
import {writeAsset,stableJson} from './build-assets.mjs';
import {createShards,shardVectorBytes} from './rag-shards.mjs';
import {execFileSync} from 'node:child_process';
import {build} from 'esbuild';

const root=path.resolve(import.meta.dirname,'..');process.chdir(root);
execFileSync('python',['scripts/prepare_data.py','--check'],{stdio:'inherit'});
const config=JSON.parse(await fs.readFile('config.json','utf8'));
// Keep validation and storage layout in the same Python module as the editor.
const {catalog,bundlePaths}=JSON.parse(execFileSync('python',['-c',[
 "import json, sys",
 "from pathlib import Path",
 "sys.path.insert(0, 'scripts')",
 "from mandates import catalog, bundle_relative_path",
 "data = catalog(Path('.'))",
 "print(json.dumps({'catalog': data, 'bundlePaths': {item['id']: str(bundle_relative_path(item)) for item in data['mandats']}}))"
].join('\n')],{encoding:'utf8'}));
const packageInfo=JSON.parse(await fs.readFile('package.json','utf8'));
const repositoryUrl=config.repository?.url?.replace(/\/$/,'')||'';
if(repositoryUrl&&!/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repositoryUrl))throw Error('URL du dépôt GitHub invalide');
const repositoryRef=process.env.GITHUB_ACTIONS==='true'?execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim():(config.repository?.ref||'main');
if(!/^[A-Za-z0-9._/-]+$/.test(repositoryRef))throw Error('Référence GitHub invalide');
const semantic=!process.argv.includes('--lexical');
await fs.rm('dist',{recursive:true,force:true});await fs.mkdir('dist/assets',{recursive:true});
await fs.cp('web','dist',{recursive:true,filter:p=>!p.endsWith('.mjs')});
for(const suffix of ['.mjs','.wasm','.jsep.mjs','.jsep.wasm'])await fs.copyFile('node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded'+suffix,'dist/assets/ort-wasm-simd-threaded'+suffix);
await fs.writeFile('dist/.nojekyll','');

// The model and text cache are shared; every published corpus and index is isolated.
let extractor,totalReused=0,totalComputed=0,totalChunks=0;
const published=[];
try{
 for(const mandate of catalog.mandats){
  if(!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(mandate.id))throw Error('Identifiant de mandat invalide');
  const source=path.join(bundlePaths[mandate.id],'data/normalized');
  const corpus=JSON.parse(await fs.readFile(path.join(source,'manifest.json'),'utf8'));
  const rawChunks=JSON.parse(await fs.readFile(path.join(source,'chunks.json'),'utf8'));
  const destination=path.join('dist/mandats',mandate.id);
  await fs.mkdir(path.join(destination,'rag'),{recursive:true});
  const site=JSON.parse(await fs.readFile(path.join(source,'site.json'),'utf8'));
  const data=stableJson({...site,mandateId:mandate.id,mandate});
  const dataAsset=await writeAsset('dist',`mandats/${mandate.id}`,'data','.json',data);
  await fs.writeFile(path.join(destination,'data.json'),data);
  const {chunks,shards}=createShards(rawChunks,site),hasSemantic=semantic&&chunks.length>0;
  const manifest={...corpus,mandateId:mandate.id,indexVersion:4,semantic:hasSemantic,embedding:hasSemantic?config.embedding:null,chunks:chunks.length,shards:[]};
  let reused=0,computed=0;
  const vectors=new Map();
  if(hasSemantic){
   const options=config.embedding;
   await fs.mkdir('.cache/vectors',{recursive:true});
   for(let i=0;i<chunks.length;i++){
    const input=embeddingInput(chunks[i],options),key=embeddingKey(chunks[i],options);
    const cache=path.join('.cache/vectors',key+'.json');let vector;
    try{vector=JSON.parse(await fs.readFile(cache,'utf8'))}catch{}
    if(Array.isArray(vector)&&vector.length===options.dimensions&&vector.every(Number.isFinite))reused++;
    else{
     if(!extractor){
      const {pipeline,env}=await import('@huggingface/transformers');
      env.cacheDir=path.join(root,'.cache/models');
      extractor=await pipeline('feature-extraction',options.model,{revision:options.revision,dtype:options.dtype,device:'cpu',session_options:{intraOpNumThreads:2,interOpNumThreads:1}});
     }
     computed++;
     const tokens=await extractor.tokenizer(input,{truncation:false});
     if(tokens.input_ids.dims.at(-1)>512)throw Error('Passage trop long pour E5 : '+mandate.id+'/'+chunks[i].id);
     const tensor=await extractor(input,{pooling:options.pooling,normalize:options.normalize});
     vector=Array.from(tensor.data);tensor.dispose();
     if(vector.length!==options.dimensions||vector.some(value=>!Number.isFinite(value)))throw Error('Vecteur invalide : '+mandate.id+'/'+chunks[i].id);
     await fs.writeFile(cache,JSON.stringify(vector));
    }
    vectors.set(chunks[i].id,vector);
    if(i%500===0)console.log(`${mandate.id} : embeddings ${i}/${chunks.length}`);
   }
  }
  for(const shard of shards){
   const chunksAsset=await writeAsset('dist',`mandats/${mandate.id}/rag`,shard.id+'-chunks','.json',stableJson(shard.chunks));
   const descriptor={id:shard.id,theme:shard.theme,measureIds:shard.measureIds,chunkCount:shard.chunks.length,chunks:chunksAsset};
   if(hasSemantic)descriptor.vectors=await writeAsset('dist',`mandats/${mandate.id}/rag`,shard.id+'-vectors','.bin',shardVectorBytes(shard.chunks,vectors,config.embedding.dimensions));
   manifest.shards.push(descriptor);
  }
  const manifestData=stableJson(manifest);
  const ragManifestAsset=await writeAsset('dist',`mandats/${mandate.id}/rag`,'manifest','.json',manifestData);
  await fs.writeFile(path.join(destination,'rag/manifest.json'),manifestData);
  const repositoryBase=repositoryUrl?`${repositoryUrl}/blob/${encodeURIComponent(repositoryRef)}/${bundlePaths[mandate.id].split(path.sep).map(encodeURIComponent).join('/')}/`:'';
  published.push({...mandate,repositoryUrl,repositorySourceBase:repositoryBase?repositoryBase+'content/sources/':'',repositoryMeasureBase:repositoryBase?repositoryBase+'content/mesures/':'',measureCount:corpus.counts.mesures,sourceCount:corpus.counts.sources,assessedCount:corpus.counts.bilans,corpusVersion:corpus.corpusVersion,dataAsset,ragManifestAsset,dataUrl:`mandats/${mandate.id}/data.json`,ragBase:`mandats/${mandate.id}/rag/`});
  totalReused+=reused;totalComputed+=computed;totalChunks+=chunks.length;
  console.log(JSON.stringify({mandateId:mandate.id,chunks:chunks.length,embeddingsReused:reused,embeddingsComputed:computed}));
 }
}finally{await extractor?.dispose()}
await fs.writeFile('dist/mandats.json',JSON.stringify({version:catalog.version,title:config.title||'Les Mandats - Du mandat au bilan.',appVersion:packageInfo.version,showCountries:config.showCountries===true,description:config.description||'',countries:catalog.countries||[],defaultCountry:catalog.defaultCountry||null,defaultMandat:catalog.defaultMandat,mandats:published}));
await build({entryPoints:['web/rag.mjs','web/asset-cache.mjs'],outdir:'dist/assets',bundle:true,format:'esm',splitting:true,platform:'browser',target:'es2022',minify:true,entryNames:'[name]',chunkNames:'[name]-[hash]',external:[]});
console.log(JSON.stringify({semantic,mandats:published.length,chunks:totalChunks,embeddingsReused:totalReused,embeddingsComputed:totalComputed}));
