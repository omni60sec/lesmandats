// Public corpus assets only. Conversations continue to use sessionStorage.
const DATABASE='clair.public-assets.v1',STORE='assets';
const MAX_ASSET_BYTES=64*1024*1024;
const aborted=signal=>{if(signal?.aborted)throw new DOMException('Chargement arrêté','AbortError')};

export function createAssetLoader({
 baseURL=()=>globalThis.document?.baseURI||globalThis.location?.href,
 fetch:fetcher=globalThis.fetch?.bind(globalThis),
 indexedDB:database=globalThis.indexedDB,
 crypto:cryptography=globalThis.crypto,
 DecompressionStream:Decoder=globalThis.DecompressionStream,
 maxBytes=128*1024*1024,maxEntries=256
}={}){
 let opening;
 function open(){
  if(!database)return Promise.resolve(null);
  if(!opening)opening=new Promise(resolve=>{
   let settled=false,request;
   const finish=db=>{if(settled){db?.close();return}settled=true;clearTimeout(timer);resolve(db)};
   const timer=setTimeout(()=>finish(null),1500);
   try{
    request=database.open(DATABASE,1);
    request.onupgradeneeded=()=>{const store=request.result.createObjectStore(STORE,{keyPath:'key'});store.createIndex('age',['touched','bytes'])};
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>db.close();finish(db)};
    request.onerror=()=>finish(null);request.onblocked=()=>finish(null);
   }catch{finish(null)}
  });
  return opening;
 }
 async function transaction(mode,action){
  const db=await open();if(!db)return undefined;
  return new Promise((resolve,reject)=>{
   try{
    const tx=db.transaction(STORE,mode),store=tx.objectStore(STORE);let value;
    tx.oncomplete=()=>resolve(value);tx.onerror=tx.onabort=()=>reject(tx.error||Error('Cache indisponible'));
    action(store,result=>{value=result});
   }catch(error){reject(error)}
  });
 }
 async function read(key){
  try{return await transaction('readonly',(store,set)=>{const request=store.get(key);request.onsuccess=()=>set(request.result)})}catch{return undefined}
 }
 async function remove(key){try{await transaction('readwrite',store=>store.delete(key))}catch{}}
 async function write(key,buffer){
  if(buffer.byteLength>maxBytes)return;
  try{
   await transaction('readwrite',store=>{
    store.put({key,buffer,bytes:buffer.byteLength,touched:Date.now()});
    // Key-only cursor: eviction does not read every cached binary into memory.
    const entries=[],request=store.index('age').openKeyCursor();
    request.onsuccess=()=>{
     const cursor=request.result;
     if(cursor){entries.push({key:cursor.primaryKey,bytes:cursor.key[1]});cursor.continue();return}
     let bytes=entries.reduce((sum,item)=>sum+item.bytes,0),count=entries.length;
     for(const item of entries){if(bytes<=maxBytes&&count<=maxEntries)break;store.delete(item.key);bytes-=item.bytes;count--}
    };
   });
  }catch{/* Storage restrictions and quota failures never prevent reading the site. */}
 }
 function resolveUrl(value){
  const base=new URL(typeof baseURL==='function'?baseURL():baseURL),url=new URL(value,base);
  if(!['https:','http:'].includes(url.protocol)||url.origin!==base.origin||url.username||url.password||url.hash)throw Error('Adresse de données invalide');
  return url.href;
 }
 async function matches(buffer,asset){
  if(!(buffer instanceof ArrayBuffer)||buffer.byteLength!==asset.bytes)return false;
  const digest=await cryptography.subtle.digest('SHA-256',buffer);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===asset.hash;
 }
 async function bounded(stream,limit,signal){
  const reader=stream.getReader(),parts=[];let length=0;
  try{
   for(;;){aborted(signal);const {done,value}=await reader.read();if(done)break;length+=value.byteLength;if(length>limit)throw Error('Fichier de données trop volumineux');parts.push(value)}
   aborted(signal);const result=new Uint8Array(length);let offset=0;
   for(const part of parts){result.set(part,offset);offset+=part.byteLength}
   return result.buffer;
  }catch(error){await reader.cancel().catch(()=>{});throw error}
  finally{reader.releaseLock()}
 }
 async function download(url,limit,signal){
  const response=await fetcher(url,{signal,credentials:'omit'});
  if(!response.ok||!response.body)throw Error('Fichier de données indisponible');
  return bounded(response.body,limit,signal);
 }
 async function network(asset,url,signal){
  let decoder;
  if(asset.brotli&&typeof asset.brotli.url==='string'&&Number.isSafeInteger(asset.brotli.bytes)&&asset.brotli.bytes>=0&&asset.brotli.bytes<=MAX_ASSET_BYTES&&Decoder)try{decoder=new Decoder('brotli')}catch{}
  if(decoder){
   try{
    const compressed=await download(resolveUrl(asset.brotli.url),Math.max(asset.bytes,asset.brotli.bytes||0),signal);
    // Some hosts may already apply Content-Encoding; verify before decoding twice.
    if(await matches(compressed,asset))return compressed;
    const buffer=await bounded(new Blob([compressed]).stream().pipeThrough(decoder),asset.bytes,signal);
    if(await matches(buffer,asset))return buffer;
   }catch(error){if(signal?.aborted||error.name==='AbortError')throw error}
  }
  aborted(signal);
  const buffer=await download(url,asset.bytes,signal);
  if(!await matches(buffer,asset))throw Error('Version des données invalide. Rechargez la page.');
  return buffer;
 }
 return async function loadAsset(asset,{signal,type='json'}={}){
  aborted(signal);
  if(!asset||typeof asset.url!=='string'||!/^[a-f0-9]{64}$/.test(asset.hash)||!Number.isSafeInteger(asset.bytes)||asset.bytes<0||asset.bytes>MAX_ASSET_BYTES)throw Error('Descripteur de données invalide');
  if(!['json','arrayBuffer'].includes(type))throw Error('Format de données invalide');
  const url=resolveUrl(asset.url),key=url+'#'+asset.hash,cached=await read(key);aborted(signal);
  let buffer=cached?.buffer;
  if(!buffer||!await matches(buffer,asset)){if(cached)await remove(key);buffer=await network(asset,url,signal)}
  aborted(signal);
  const value=type==='json'?JSON.parse(new TextDecoder().decode(buffer)):buffer;
  await write(key,buffer);aborted(signal);
  return value;
 };
}

export const loadAsset=createAssetLoader();
