import {loadAsset} from './asset-cache.mjs';
import {createIndex} from './search-core.mjs';

function checkAbort(signal){if(signal?.aborted)throw new DOMException('Recherche arrêtée','AbortError')}
const paint=()=>new Promise(resolve=>typeof requestAnimationFrame==='function'?requestAnimationFrame(resolve):resolve());

export function selectShards(manifest,measureIds=null){
 if(measureIds===null)return manifest.shards;
 if(!Array.isArray(measureIds))throw Error('Sélection de mesures invalide.');
 const selected=new Set(measureIds);
 return manifest.shards.filter(shard=>shard.measureIds.some(id=>selected.has(id)));
}

// One loader belongs to one immutable mandate/corpus manifest. The asset cache
// handles persistence; this small memory cache avoids reparsing shards and keeps
// only the latest assembled Orama index when the selection changes.
export function createRagLoader(manifest,{load=loadAsset,makeIndex=createIndex,yieldToBrowser=paint}={}){
 if(manifest?.indexVersion!==4||!Array.isArray(manifest.shards)||!Number.isInteger(manifest.chunks)||manifest.chunks<0)throw Error('Format de recherche indisponible. Rechargez la page.');
 const ids=new Set();
 for(const shard of manifest.shards){
  if(!shard||typeof shard.id!=='string'||!shard.id||ids.has(shard.id)||!Array.isArray(shard.measureIds)||shard.measureIds.some(id=>typeof id!=='string')||!Number.isInteger(shard.chunkCount)||shard.chunkCount<0||!shard.chunks)throw Error('Manifeste de recherche incomplet.');
  ids.add(shard.id);
 }
 const chunkCache=new Map(),vectorCache=new Map();let assembled=null;
 async function readChunks(shard,signal){
  if(chunkCache.has(shard.id))return chunkCache.get(shard.id);
  const records=await load(shard.chunks,{signal,type:'json'});checkAbort(signal);
  if(!Array.isArray(records)||records.length!==shard.chunkCount||records.some(record=>!record||typeof record.id!=='string'||!record.id||typeof record.text!=='string'))throw Error('Passages de recherche incomplets. Rechargez la page.');
  chunkCache.set(shard.id,records);return records;
 }
 async function readVectors(shard,dimensions,signal){
  if(vectorCache.has(shard.id))return vectorCache.get(shard.id);
  if(!shard.vectors)throw Error('Vecteurs indisponibles. Choisissez le mode « Mots-clés ».');
  const buffer=await load(shard.vectors,{signal,type:'arrayBuffer'});checkAbort(signal);
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==shard.chunkCount*dimensions*4)throw Error('Index sémantique incomplet. Rechargez la page.');
  const values=new Float32Array(buffer);
  if(values.some(value=>!Number.isFinite(value)))throw Error('Index sémantique invalide.');
  vectorCache.set(shard.id,values);return values;
 }
 return {
  async prepare({measureIds=null,semantic=false,signal,onProgress=()=>{}}={}){
   checkAbort(signal);
   if(semantic&&!manifest.semantic)throw Error('L’index sémantique n’est pas publié. Choisissez le mode « Mots-clés ».');
   const dimensions=manifest.embedding?.dimensions;
   if(semantic&&(!Number.isInteger(dimensions)||dimensions<1||dimensions>4096))throw Error('Dimensions du modèle de recherche invalides.');
   const selected=selectShards(manifest,measureIds),key=JSON.stringify(selected.map(shard=>shard.id));
   if(assembled?.key===key&&(!semantic||assembled.semantic))return assembled;
   if(!selected.length)return {key,index:null,chunks:[],shardIds:[],semantic};
   let cursor=0,completed=0;
   await Promise.all(Array.from({length:Math.min(4,selected.length)},async()=>{
    while(cursor<selected.length){
     checkAbort(signal);const shard=selected[cursor++];
     await readChunks(shard,signal);
     if(semantic)await readVectors(shard,dimensions,signal);
     checkAbort(signal);onProgress({stage:'assets',completed:++completed,total:selected.length});
    }
   }));
   checkAbort(signal);onProgress({stage:'index',completed,total:selected.length});await yieldToBrowser();checkAbort(signal);
   const seen=new Set(),chunks=[],vectors=semantic?[]:null;
   for(const shard of selected){
    const records=chunkCache.get(shard.id),values=semantic?vectorCache.get(shard.id):null;
    for(let i=0;i<records.length;i++)if(!seen.has(records[i].id)){
     seen.add(records[i].id);chunks.push(records[i]);
     if(semantic)vectors.push(Array.from(values.subarray(i*dimensions,(i+1)*dimensions)));
    }
   }
   if(chunks.length>manifest.chunks||(selected.length===manifest.shards.length&&chunks.length!==manifest.chunks))throw Error('Corpus de recherche incomplet. Rechargez la page.');
   checkAbort(signal);
   const result={key,index:chunks.length?makeIndex(chunks,vectors,dimensions):null,chunks,shardIds:selected.map(shard=>shard.id),semantic};
   checkAbort(signal);assembled=result;return result;
  }
 };
}
