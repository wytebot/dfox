import {Track,AudioClip,defaultEffects,migrateEffects,audioBufferToWavAsync,trackClips} from './audio';
import {normalizeAutomation} from './automation';
import {asScale,type Project,type TrackSettings} from './lib';

export type SavedProject={id:string;name:string;updated:number;tracks:Omit<Track,'buffer'>[]};
type ProjectLike={mix?:{blob:Blob;ext:string};finished?:boolean;id:string;name:string;updated:number;tracks:Track[];stored?:StoredRow;savedSettings?:unknown[];musicalKey?:string;musicalScale?:string};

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
function wavFor(buffer:AudioBuffer){let b=wavCache.get(buffer);if(!b){b=audioBufferToWavAsync(buffer);wavCache.set(buffer,b);b.catch(()=>wavCache.delete(buffer))}return b}

// Writes for one project run one at a time and in order, so an older, slower save can never land after a newer one
// (or bring back a deleted project). A save that is already out of date when its turn comes is skipped.
const queue=new Map<string,Promise<unknown>>(),latest=new Map<string,number>();
function enqueue<T>(id:string,job:()=>Promise<T>):Promise<T>{
 const next=(queue.get(id)||Promise.resolve()).catch(()=>{}).then(job);
 queue.set(id,next);return next;
}

async function writeRow(row:StoredRow){
 const db=await openDB();
 try{await new Promise<void>((resolve,reject)=>{
  const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).put(row);
  tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
 })}finally{db.close()}
}

/** Resolves with the written row, or undefined when a newer save replaced this one. */
export function saveProjectLocal(project:ProjectLike):Promise<StoredRow|undefined>{
 const version=(latest.get(project.id)||0)+1;latest.set(project.id,version);
 return enqueue(project.id,async()=>{
  if(latest.get(project.id)!==version)return undefined;
  const meta={id:project.id,name:project.name,updated:project.updated,savedSettings:(project.savedSettings||[]) as TrackSettings[],musicalKey:project.musicalKey||'C',musicalScale:project.musicalScale||'Major',finished:!!project.finished,mix:project.mix};
  // A project whose audio is not loaded keeps its stored tracks: only the details (e.g. the name) change.
  const tracks=project.stored?project.stored.tracks:await Promise.all(project.tracks.map(async t=>({...t,buffer:undefined,audio:undefined,clips:await Promise.all(trackClips(t).map(async c=>({...c,buffer:undefined,dry:undefined,unpolished:undefined,trimFull:undefined,audio:await wavFor(c.buffer),effects:c.effects||undefined})))}))) as unknown as StoredTrack[];
  const row:StoredRow={...meta,tracks};
  await writeRow(row);
  return row;
 });
}

/** What is stored in IndexedDB: tracks and clips with their audio as WAV blobs instead of decoded buffers. */
type StoredClip=Omit<AudioClip,'buffer'|'dry'|'unpolished'|'trimFull'>&{audio:Blob};
type StoredTrack=Omit<Track,'buffer'|'clips'>&{clips?:StoredClip[];audio?:Blob};
export type StoredRow={mix?:{blob:Blob;ext:string};finished?:boolean;id:string;name:string;updated:number;tracks?:StoredTrack[];savedSettings?:TrackSettings[];musicalKey?:string;musicalScale?:string};

/** A library entry that holds only the compressed-in-place WAV blobs; audio is decoded when the project is opened. */
export function unloadedProject(row:StoredRow):Project{
 return{id:row.id,name:row.name,updated:row.updated,tracks:[],stored:row,savedSettings:Array.isArray(row.savedSettings)?row.savedSettings:[],musicalKey:row.musicalKey||'C',musicalScale:asScale(row.musicalScale),finished:!!row.finished,mix:row.mix};
}

export async function loadProjectsLocal():Promise<Project[]>{
 const db=await openDB();
 let rows:StoredRow[];
 try{rows=await new Promise<StoredRow[]>((resolve,reject)=>{const r=db.transaction(STORE,'readonly').objectStore(STORE).getAll();r.onsuccess=()=>resolve((r.result||[]) as StoredRow[]);r.onerror=()=>reject(r.error)})}
 finally{db.close()}
 return rows.map(unloadedProject).sort((a,b)=>b.updated-a.updated);
}

/** Decodes a library entry's audio. Throws if any clip fails, so a partly loaded project can never be saved over the full one. */
export async function openStoredProject(project:Project,ctx:BaseAudioContext):Promise<Project>{
 const{stored,...meta}=project;
 if(!stored)return project;
 const decode=async(blob:Blob)=>{const buffer=await ctx.decodeAudioData(await blob.arrayBuffer());wavCache.set(buffer,Promise.resolve(blob));return buffer};
 const tracks:Track[]=[];
 for(const t of stored.tracks||[]){
  const clips:AudioClip[]=[];
  if(Array.isArray(t.clips)&&t.clips.length){for(const c of t.clips){const{audio,...m}=c;clips.push({...m,effects:m.effects?{...defaultEffects(),...migrateEffects(m.effects)}:undefined,buffer:await decode(audio)})}}
  else if(t.audio)clips.push({id:`${t.id}:main`,buffer:await decode(t.audio),offsetMs:t.offsetMs||0});
  if(!clips.length)continue;
  const{audio,...m}=t;
  tracks.push({...m,automation:normalizeAutomation(m.automation),clips:Array.isArray(t.clips)?clips:undefined,effects:{...defaultEffects(),...migrateEffects(m.effects)},fxBase:m.fxBase?{...defaultEffects(),...migrateEffects(m.fxBase)}:undefined,buffer:clips[0].buffer,offsetMs:clips[0].offsetMs||0});
 }
 return{...meta,tracks};
}

export function deleteProjectLocal(id:string){
 latest.set(id,(latest.get(id)||0)+1);
 return enqueue(id,async()=>{
  const db=await openDB();
  try{await new Promise<void>((resolve,reject)=>{const tx=db.transaction(STORE,'readwrite');tx.objectStore(STORE).delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error)})}
  finally{db.close()}
 });
}

/** Erases everything Onion keeps on this device: the project database, every `dfox.*` setting (including cached Pro status) and cached app files. */
export async function clearAllLocalData():Promise<void>{
 await new Promise<void>((resolve,reject)=>{
  const r=indexedDB.deleteDatabase(DB);
  r.onsuccess=()=>resolve();r.onerror=()=>reject(r.error);
  r.onblocked=()=>resolve();   // a connection is still closing; the database is removed as soon as it does
 });
 try{for(const k of Object.keys(localStorage))if(k.startsWith('dfox.')||k.startsWith('dfox-'))localStorage.removeItem(k)}catch{/* storage unavailable */}
 try{sessionStorage.clear()}catch{/* storage unavailable */}
 try{if('caches' in window){for(const k of await caches.keys())await caches.delete(k)}}catch{/* cache unavailable */}
}
