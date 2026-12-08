import {Track,AudioClip,defaultEffects,migrateEffects,audioBufferToWavAsync,trackClips} from './audio';
import {normalizeAutomation} from './automation';
import {asScale,type Project,type TrackSettings} from './lib';

export type SavedProject={id:string;name:string;updated:number;tracks:Omit<Track,'buffer'>[]};
type ProjectLike={id:string;name:string;updated:number;tracks:Track[];savedSettings?:unknown[];musicalKey?:string;musicalScale?:string};

const DB='dfox-local-studio',STORE='projects';

function openDB(){
 return new Promise<IDBDatabase>((resolve,reject)=>{
  const r=indexedDB.open(DB,1);
  r.onupgradeneeded=()=>{if(!r.result.objectStoreNames.contains(STORE))r.result.createObjectStore(STORE,{keyPath:'id'})};
  r.onsuccess=()=>resolve(r.result);
  r.onerror=()=>reject(r.error);
 });
}

// Encoding audio to WAV is the expensive part of a save. Audio buffers never change once
// recorded/imported, so encode each one once and reuse the blob on every later autosave.
const wavCache=new WeakMap<AudioBuffer,Promise<Blob>>();
function wavFor(buffer:AudioBuffer){let b=wavCache.get(buffer);if(!b){b=audioBufferToWavAsync(buffer);wavCache.set(buffer,b)}return b}

export async function saveProjectLocal(project:ProjectLike){
 const db=await openDB();
 try{
  const tracks=await Promise.all(project.tracks.map(async t=>({...t,buffer:undefined,audio:undefined,clips:await Promise.all(trackClips(t).map(async c=>({...c,buffer:undefined,dry:undefined,unpolished:undefined,audio:await wavFor(c.buffer),effects:c.effects||undefined})))})));
  const record={id:project.id,name:project.name,updated:project.updated,tracks,savedSettings:project.savedSettings||[],musicalKey:project.musicalKey||'C',musicalScale:project.musicalScale||'Major'};
  await new Promise<void>((resolve,reject)=>{
   const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(record);
   tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
  });
 }finally{db.close()}
}

/** What is stored in IndexedDB: tracks and clips with their audio as WAV blobs instead of decoded buffers. */
type StoredClip=Omit<AudioClip,'buffer'|'dry'|'unpolished'>&{audio:Blob};
type StoredTrack=Omit<Track,'buffer'|'clips'>&{clips?:StoredClip[];audio?:Blob};
type StoredRow={id:string;name:string;updated:number;tracks?:StoredTrack[];savedSettings?:TrackSettings[];musicalKey?:string;musicalScale?:string};

export async function loadProjectsLocal(ctx:AudioContext):Promise<Project[]>{
 const db=await openDB();
 let rows:StoredRow[];
 try{rows=await new Promise<StoredRow[]>((resolve,reject)=>{const r=db.transaction(STORE,'readonly').objectStore(STORE).getAll();r.onsuccess=()=>resolve((r.result||[]) as StoredRow[]);r.onerror=()=>reject(r.error)})}
 finally{db.close()}
 const result:Project[]=[];
 for(const row of rows){
  const tracks:Track[]=[];
  for(const t of row.tracks||[]){
   try{
    const clips:AudioClip[]=[];
    if(Array.isArray(t.clips)&&t.clips.length){for(const c of t.clips){const buffer=await ctx.decodeAudioData(await c.audio.arrayBuffer());wavCache.set(buffer,Promise.resolve(c.audio));const {audio,...meta}=c;clips.push({...meta,effects:meta.effects?{...defaultEffects(),...migrateEffects(meta.effects)}:undefined,buffer})}}
    else if(t.audio){const buffer=await ctx.decodeAudioData(await t.audio.arrayBuffer());wavCache.set(buffer,Promise.resolve(t.audio));clips.push({id:`${t.id}:main`,buffer,offsetMs:t.offsetMs||0})}
    if(!clips.length)continue;
    const {audio,...meta}=t;
    tracks.push({...meta,automation:normalizeAutomation(meta.automation),clips:Array.isArray(t.clips)?clips:undefined,effects:{...defaultEffects(),...migrateEffects(meta.effects)},fxBase:meta.fxBase?{...defaultEffects(),...migrateEffects(meta.fxBase)}:undefined,buffer:clips[0].buffer,offsetMs:clips[0].offsetMs||0});
   }catch(e){console.warn('DFox: could not decode a stored track',e)}
  }
  result.push({id:row.id,name:row.name,updated:row.updated,tracks,savedSettings:Array.isArray(row.savedSettings)?row.savedSettings:[],musicalKey:row.musicalKey||'C',musicalScale:asScale(row.musicalScale)});
 }
 return result.sort((a,b)=>b.updated-a.updated);
}

export async function deleteProjectLocal(id:string){
 const db=await openDB();
 try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
 finally{db.close()}
}
