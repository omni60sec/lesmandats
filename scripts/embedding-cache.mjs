import crypto from 'node:crypto';
export const embeddingInput=(chunk,config)=>config.passagePrefix+chunk.title.slice(0,300)+'\n'+chunk.text;
export const embeddingKey=(chunk,config)=>crypto.createHash('sha256').update(JSON.stringify(config)+embeddingInput(chunk,config)).digest('hex');
