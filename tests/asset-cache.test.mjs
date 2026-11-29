import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {brotliCompressSync,brotliDecompressSync} from 'node:zlib';
import {IDBFactory} from 'fake-indexeddb';
import {createAssetLoader} from '../web/asset-cache.mjs';

const baseURL='https://example.test/clair/';
function fixture(value,url='data/one.json'){
 const buffer=Buffer.from(JSON.stringify(value));
 return {buffer,asset:{url,hash:createHash('sha256').update(buffer).digest('hex'),bytes:buffer.length}};
}
function options(database,fetcher,extra={}){return {baseURL,indexedDB:database,fetch:fetcher,DecompressionStream:undefined,...extra}}
async function records(database){
 const db=await new Promise((resolve,reject)=>{const request=database.open('clair.public-assets.v1',1);request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)});
 try{return await new Promise((resolve,reject)=>{const request=db.transaction('assets').objectStore('assets').getAll();request.onsuccess=()=>resolve(request.result);request.onerror=()=>reject(request.error)})}finally{db.close()}
}

test('A new page session reads an unchanged asset from IndexedDB without a network request',async()=>{
 const database=new IDBFactory(),{asset,buffer}=fixture({hello:'monde'});let requests=0;
 const fetcher=async()=>{requests++;return new Response(buffer)};
 assert.deepEqual(await createAssetLoader(options(database,fetcher))(asset),{hello:'monde'});
 assert.deepEqual(await createAssetLoader(options(database,fetcher))(asset),{hello:'monde'});
 assert.equal(requests,1);
});

test('Only a changed content hash causes a fresh download',async()=>{
 const database=new IDBFactory(),first=fixture({value:1}),second=fixture({value:2});let requests=0;
 const load=createAssetLoader(options(database,async()=>new Response(++requests===1?first.buffer:second.buffer)));
 await load(first.asset);await load(first.asset);assert.deepEqual(await load(second.asset),{value:2});
 assert.equal(requests,2);
});

test('Missing or blocked IndexedDB and quota failures preserve network reading',async()=>{
 const {asset,buffer}=fixture({ok:true});
 for(const database of [undefined,{open(){throw new DOMException('blocked','SecurityError')}}]){
  assert.deepEqual(await createAssetLoader(options(database,async()=>new Response(buffer)))(asset),{ok:true});
 }
 const database=new IDBFactory(),factory=database.open.bind(database);
 database.open=(...args)=>{const request=factory(...args);request.addEventListener('success',()=>{const original=request.result.transaction.bind(request.result);request.result.transaction=(stores,mode)=>{if(mode==='readwrite')throw new DOMException('full','QuotaExceededError');return original(stores,mode)}});return request};
 assert.deepEqual(await createAssetLoader(options(database,async()=>new Response(buffer)))(asset),{ok:true});
});

test('Brotli is decoded and verified, with raw JSON fallback on an unsupported or broken decoder',async()=>{
 const {asset,buffer}=fixture({message:'Un texte documentaire répété. '.repeat(40)}),compressed=brotliCompressSync(buffer);
 asset.brotli={url:asset.url+'.br',bytes:compressed.length};
 class BrotliDecoder{
  constructor(format){assert.equal(format,'brotli');const parts=[];return new TransformStream({transform(value){parts.push(Buffer.from(value))},flush(controller){controller.enqueue(brotliDecompressSync(Buffer.concat(parts)))}})}
 }
 let urls=[];
 const load=createAssetLoader(options(new IDBFactory(),async url=>{urls.push(url);return new Response(url.endsWith('.br')?compressed:buffer)},{DecompressionStream:BrotliDecoder}));
 assert.deepEqual(await load(asset),JSON.parse(buffer));assert.deepEqual(urls,[baseURL+asset.brotli.url]);
 for(const Decoder of [class {constructor(){throw Error('unsupported')}},class {constructor(){return new TransformStream({transform(){throw Error('bad stream')}})}}]){
  urls=[];const fallback=createAssetLoader(options(undefined,async url=>{urls.push(url);return new Response(url.endsWith('.br')?compressed:buffer)},{DecompressionStream:Decoder}));
  assert.deepEqual(await fallback(asset),JSON.parse(buffer));assert.equal(urls.at(-1),baseURL+asset.url);
 }
});

test('HTTP-decoded Brotli is not decompressed a second time',async()=>{
 const {asset,buffer}=fixture({ok:1});asset.brotli={url:asset.url+'.br',bytes:20};let calls=0;
 class Decoder{constructor(){return new TransformStream({transform(){throw Error('must not decode twice')}})}}
 const load=createAssetLoader(options(undefined,async()=>{calls++;return new Response(buffer,{headers:{'Content-Encoding':'br'}})},{DecompressionStream:Decoder}));
 assert.deepEqual(await load(asset),{ok:1});assert.equal(calls,1);
});

test('Corrupt persisted bytes are replaced and a corrupt download is rejected',async()=>{
 const database=new IDBFactory(),{asset,buffer}=fixture({ok:1});
 await createAssetLoader(options(database,async()=>new Response(buffer)))(asset);
 const row=(await records(database))[0];row.buffer=new TextEncoder().encode('{"ok":0}').buffer;
 await new Promise((resolve,reject)=>{const request=database.open('clair.public-assets.v1',1);request.onsuccess=()=>{const db=request.result,tx=db.transaction('assets','readwrite');tx.objectStore('assets').put(row);tx.oncomplete=()=>{db.close();resolve()};tx.onerror=()=>reject(tx.error)}});
 let requests=0;
 assert.deepEqual(await createAssetLoader(options(database,async()=>{requests++;return new Response(buffer)}))(asset),{ok:1});assert.equal(requests,1);
 await assert.rejects(createAssetLoader(options(undefined,async()=>new Response('{"ok":9}')))(asset),/Version des données invalide/);
});

test('The persistent cache is bounded and keeps assets isolated by origin and path',async()=>{
 const database=new IDBFactory(),first=fixture({a:1},'a.json'),second=fixture({b:2},'b.json');
 const load=createAssetLoader(options(database,async url=>new Response(url.endsWith('a.json')?first.buffer:second.buffer),{maxEntries:1,maxBytes:100}));
 await load(first.asset);await load(second.asset);assert.equal((await records(database)).length,1);
 await assert.rejects(load({...first.asset,url:'https://other.test/a.json'}),/Adresse de données invalide/);
});

test('Aborted loads do not fetch or populate the cache, and binary assets round-trip',async()=>{
 const database=new IDBFactory(),{asset,buffer}=fixture({a:1}),controller=new AbortController();controller.abort();let calls=0;
 const load=createAssetLoader(options(database,async()=>{calls++;return new Response(buffer)}));
 await assert.rejects(load(asset,{signal:controller.signal}),{name:'AbortError'});assert.equal(calls,0);
 assert.deepEqual(Buffer.from(await load(asset,{type:'arrayBuffer'})),buffer);
});

test('The same build resolves relative assets at the domain root and under a nested deployment',async()=>{
 const {asset,buffer}=fixture({portable:true},'mandats/example/assets/data.json');
 for(const baseURL of ['https://example.test/','https://example.test/projects/clair/?mandat=example']){
  let requested;
  const load=createAssetLoader(options(undefined,async url=>{requested=url;return new Response(buffer)},{baseURL}));
  assert.deepEqual(await load(asset),{portable:true});
  assert.equal(requested,new URL(asset.url,baseURL).href);
 }
});
