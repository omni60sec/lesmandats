/** Content-addressed public files. URLs are always relative to the site document. */
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {brotliCompress,constants} from 'node:zlib';
import {promisify} from 'node:util';

const compress=promisify(brotliCompress);
export const MAX_ASSET_BYTES=64*1024*1024;
export const sha256=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
export const stableJson=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

export async function writeAsset(dist,folder,stem,extension,content){
 if(!/^[a-z0-9-]+$/.test(stem)||!/^\.[a-z0-9]+$/.test(extension)||path.posix.isAbsolute(folder)||folder.split('/').some(part=>!part||part==='.'||part==='..'||!/^[-a-zA-Z0-9_]+$/.test(part)))throw Error('Chemin de fichier public invalide');
 const bytes=Buffer.isBuffer(content)?content:Buffer.from(content);
 if(bytes.length>MAX_ASSET_BYTES)throw Error('Le fichier public dépasse la limite de 64 Mio : '+stem);
 const hash=sha256(bytes);
 const url=`${folder}/${stem}-${hash}${extension}`,filename=path.join(dist,...url.split('/'));
 const compressed=await compress(bytes,{params:{[constants.BROTLI_PARAM_QUALITY]:6,[constants.BROTLI_PARAM_MODE]:extension==='.json'?constants.BROTLI_MODE_TEXT:constants.BROTLI_MODE_GENERIC,[constants.BROTLI_PARAM_SIZE_HINT]:bytes.length}});
 await fs.mkdir(path.dirname(filename),{recursive:true});
 await fs.writeFile(filename,bytes);
 if(compressed.length<=MAX_ASSET_BYTES){
  await fs.writeFile(filename+'.br',compressed);
  return {url,hash,bytes:bytes.length,brotli:{url:url+'.br',bytes:compressed.length}};
 }
 return {url,hash,bytes:bytes.length};
}
