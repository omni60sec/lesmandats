/** Deterministic thematic shards, retaining source documents and explicit scopes. */
import {sha256,stableJson} from './build-assets.mjs';

const compare=(a,b)=>a<b?-1:a>b?1:0;
const sourceIds=chunk=>[...new Set([chunk.sourceId,...(Array.isArray(chunk.sourceIds)?chunk.sourceIds:[])].filter(id=>typeof id==='string'&&id))];

export function createShards(inputChunks,site){
 const sheets=site.sheets||{},themes=new Map(),sourceMeasures=new Map(),raw=new Map();
 for(const measure of sheets.Mesures||[]){
  const id=measure['ID mesure'];
  if(typeof id!=='string'||!id||themes.has(id))throw Error('Mesure absente ou en double dans le site : '+id);
  themes.set(id,String(measure['Thématique']||''));
 }
 const link=(source,measure)=>{
  if(!source||!themes.has(measure))return;
  if(!sourceMeasures.has(source))sourceMeasures.set(source,new Set());
  sourceMeasures.get(source).add(measure);
 };
 for(const table of ['Preuves','Citations'])for(const row of sheets[table]||[])link(row['ID source'],row['ID mesure']);
 for(const row of sheets.Bilan||[])for(const [field,value]of Object.entries(row))if(field.startsWith('Source de bilan')||field==='Toutes les sources du bilan')for(const source of String(value||'').match(/\bSRC-\d+\b/g)||[])link(source,row['ID mesure']);
 for(const chunk of inputChunks){
  if(!chunk||typeof chunk.id!=='string'||!chunk.id)throw Error('Identifiant de passage absent');
  const previous=raw.get(chunk.id);
  if(previous&&stableJson(previous)!==stableJson(chunk))throw Error('Identifiant de passage ambigu : '+chunk.id);
  raw.set(chunk.id,chunk);
  if(chunk.measureId&&!themes.has(chunk.measureId))throw Error('Passage rattaché à une mesure inconnue : '+chunk.id);
  for(const source of sourceIds(chunk))link(source,chunk.measureId);
 }
 const shards=new Map(),chunks=[];
 const thematic=theme=>{
  const id='theme-'+sha256(theme).slice(0,20);
  if(!shards.has(id))shards.set(id,{id,theme,measureIds:new Set(),chunks:new Map()});
  return shards.get(id);
 };
 for(const [measure,theme]of themes)thematic(theme).measureIds.add(measure);
 for(const original of [...raw.values()].sort((a,b)=>compare(a.id,b.id))){
  const scopeKeys=original.measureId?[original.measureId]:[...new Set(sourceIds(original).flatMap(source=>[...(sourceMeasures.get(source)||[])]))].sort(compare);
  const chunk={...original,scopeKeys};chunks.push(chunk);
  const targets=new Set(scopeKeys.map(id=>themes.get(id)));
  if(!targets.size){
   const id='documents-sans-mesure';
   if(!shards.has(id))shards.set(id,{id,theme:'',measureIds:new Set(),chunks:new Map()});
   shards.get(id).chunks.set(chunk.id,chunk);
  }else for(const theme of targets)thematic(theme).chunks.set(chunk.id,chunk);
 }
 return {chunks,shards:[...shards.values()].filter(shard=>shard.chunks.size).sort((a,b)=>compare(a.id,b.id)).map(shard=>({id:shard.id,theme:shard.theme,measureIds:[...shard.measureIds].sort(compare),chunks:[...shard.chunks.values()].sort((a,b)=>compare(a.id,b.id))}))};
}

export function shardVectorBytes(chunks,vectors,dimensions){
 if(!Number.isInteger(dimensions)||dimensions<1)throw Error('Dimension de vecteurs invalide');
 const output=Buffer.alloc(chunks.length*dimensions*4);
 for(let row=0;row<chunks.length;row++){
  const vector=vectors.get(chunks[row].id);
  if(!Array.isArray(vector)||vector.length!==dimensions||vector.some(value=>!Number.isFinite(value)))throw Error('Vecteur absent ou invalide : '+chunks[row].id);
  for(let column=0;column<dimensions;column++)output.writeFloatLE(vector[column],(row*dimensions+column)*4);
 }
 return output;
}
