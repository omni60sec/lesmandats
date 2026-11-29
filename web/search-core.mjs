import { create, insertMultiple, search, save, load } from '@orama/orama';

export const schema = {scopeKeys:'enum[]',id:'string',parentId:'string',kind:'string',measureId:'string',sourceId:'string',title:'string',text:'string',theme:'string',verdict:'string',locator:'string',url:'string'};
export function createIndex(chunks, vectors=null, dimensions=384) {
  const db=create({schema:vectors?{...schema,embedding:`vector[${dimensions}]`}:schema,language:'french'});
  const sourceMeasures=new Map();
  for(const c of chunks)if(c.sourceId&&c.measureId){if(!sourceMeasures.has(c.sourceId))sourceMeasures.set(c.sourceId,new Set());sourceMeasures.get(c.sourceId).add(c.measureId)}
  insertMultiple(db,chunks.map((c,i)=>({...c,scopeKeys:Array.isArray(c.scopeKeys)?c.scopeKeys:c.measureId?[c.measureId]:[...(sourceMeasures.get(c.sourceId)||[])],...(vectors?{embedding:vectors[i]}:{})})));
  return db;
}
export function restoreIndex(snapshot, semantic=false, dimensions=384) {
  const db=create({schema:semantic?{...schema,embedding:`vector[${dimensions}]`}:schema,language:'french'});
  load(db,snapshot); return db;
}
export const serializeIndex=save;
export function retrieve(db, question, {vector=null,mode=vector?'hybrid':'fulltext',measureIds=null,theme='',limit=12}={}) {
  if(measureIds&&measureIds.length===0)return [];
  if(!['fulltext','hybrid','vector'].includes(mode))throw Error('Mode de recherche invalide');
  if(mode!=='fulltext'&&!vector)throw Error('Activez le modèle sémantique pour ce mode de recherche.');
  const where={...(theme?{theme}:{}),...(measureIds?{scopeKeys:{containsAny:measureIds}}:{})};
  const base={term:question,properties:['title','text','measureId','sourceId'],boost:{title:2,measureId:4,sourceId:3},tolerance:0,limit,where:Object.keys(where).length?where:undefined};
  // Avoid generic question words drowning out the documentary terms.
  const stop=new Set('le la les de du des un une et est sont a au aux en dans pour sur que quel quelle quels quelles comment pourquoi combien ce cette ces il elle ont t on dit bilan sujet propos par avec sans depuis vers peut peux pourriez nous vous mon ma mes son sa ses leur leurs été être faire fait sur ce ces est ai du aux d l t s et ou'.split(' '));
  const terms=question.toLocaleLowerCase('fr').replace(/[’']/g,' ').replace(/[^\p{L}\p{N}-]+/gu,' ').split(/\s+/).filter(w=>w&&!stop.has(w));
  base.term=terms.join(' ')||question;
  const withoutVectors=hits=>hits.map(h=>{const {embedding,...document}=h.document;return {...h,document}});
  if(mode==='fulltext')return search(db,{...base,mode:'fulltext'}).hits;
  const vectorQuery={...base,mode:'vector',vector:{value:vector,property:'embedding'},similarity:0.55,includeVectors:true};
  if(mode==='vector')return withoutVectors(search(db,vectorQuery).hits);
  // Reciprocal rank fusion avoids mixing incompatible BM25 and cosine score scales.
  const candidates=Math.max(60,limit*4);
  const semantic=search(db,{...vectorQuery,limit:candidates}).hits;
  const lexical=search(db,{...base,mode:'fulltext',limit:candidates}).hits;
  const scores=new Map();
  for(const [hits,weight] of [[semantic,0.65],[lexical,0.35]])hits.forEach((hit,i)=>{
    const old=scores.get(hit.id);scores.set(hit.id,{...hit,score:(old?.score||0)+weight/(60+i+1)});
  });
  return withoutVectors([...scores.values()].sort((a,b)=>b.score-a.score).slice(0,limit));
}
export function validCitationIds(answer,selected){
  const allowed=new Set(selected.map(c=>c.id));
  return [...answer.matchAll(/\[([^\]\n]+)\]/g)].map(m=>m[1]).filter(id=>allowed.has(id));
}
