import { createCipheriv,createDecipheriv,randomBytes } from 'node:crypto';
import { mkdir,readFile,writeFile,rename,unlink,readdir,stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Pool } from 'pg';
import { seed,type State,type Media } from './domain';

const data = resolve(/*turbopackIgnore: true*/ process.env.DATA_DIR || '.data');
const pool = process.env.DATABASE_URL ? new Pool({connectionString:process.env.DATABASE_URL,max:5}) : undefined;
let queue = Promise.resolve();
let initialized:Promise<unknown>|undefined;

export function transact<T>(operation:(state:State)=>T, write=false):Promise<T> {
  if(pool) return (async()=>{
    initialized ??= pool.query('CREATE TABLE IF NOT EXISTS grievance_state (singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton), data jsonb NOT NULL)')
      .catch(error=>{initialized=undefined;throw error;});
    await initialized;
    const client=await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query('INSERT INTO grievance_state VALUES (true,$1) ON CONFLICT DO NOTHING',[JSON.stringify(seed())]);
      const result=await client.query(`SELECT data FROM grievance_state WHERE singleton ${write?'FOR UPDATE':''}`);
      const state=result.rows[0].data as State;
      const value=operation(state);
      if(write) await client.query('UPDATE grievance_state SET data=$1 WHERE singleton',[JSON.stringify(state)]);
      await client.query('COMMIT');
      return value;
    } catch(error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {client.release();}
  })();
  const job=queue.then(async()=>{
    await mkdir(data,{recursive:true,mode:0o700});
    const file=resolve(data,'records.json');
    const previous=await readFile(file,'utf8').catch(error=>{if(error.code==='ENOENT') return null;throw error;});
    const state:State=previous?JSON.parse(previous):seed();
    const result=operation(state);
    if(write || !previous) {
      await writeFile(file+'.tmp',JSON.stringify(state),{mode:0o600});
      await rename(file+'.tmp',file);
    }
    return result;
  });
  queue=job.then(()=>{},()=>{});
  return job;
}

let key:Promise<Buffer>|undefined;
async function mediaKey() {
  key ??= (async()=>{
    await mkdir(data,{recursive:true,mode:0o700});
    const path=resolve(data,'media.key');
    await writeFile(path,randomBytes(32),{flag:'wx',mode:0o600}).catch(error=>{if(error.code!=='EEXIST')throw error;});
    return readFile(path);
  })().catch(error=>{key=undefined;throw error;});
  return key;
}
const mediaDir=resolve(data,'private');
export async function saveMedia(media:Media, bytes:Buffer) {
  await mkdir(mediaDir,{recursive:true,mode:0o700});
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',await mediaKey(),iv);
  const encrypted=Buffer.concat([cipher.update(bytes),cipher.final()]);
  await writeFile(resolve(mediaDir,media.id),Buffer.concat([iv,cipher.getAuthTag(),encrypted]),{flag:'wx',mode:0o600});
}
const retention=Math.max(1,Number(process.env.MEDIA_RETENTION_DAYS)||30)*86400000;
export function mediaExpired(at:string) {return Date.now()-Date.parse(at)>retention;}
export async function loadMedia(id:string) {
  const bytes=await readFile(resolve(mediaDir,id));
  const decipher=createDecipheriv('aes-256-gcm',await mediaKey(),bytes.subarray(0,12));
  decipher.setAuthTag(bytes.subarray(12,28));
  return Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]);
}
export async function deleteMedia(id:string) {
  await unlink(resolve(mediaDir,id)).catch(error=>{if(error.code!=='ENOENT')throw error;});
}
let lastSweep=0;
export async function sweepMedia() {
  if(Date.now()-lastSweep<3600000)return;
  lastSweep=Date.now();
  const files=await readdir(mediaDir).catch(error=>{if(error.code==='ENOENT')return [];throw error;});
  await Promise.all(files.map(async id=>{
    const file=await stat(resolve(mediaDir,id)).catch(()=>null);
    if(file && Date.now()-file.mtimeMs>retention) await deleteMedia(id);
  }));
}
