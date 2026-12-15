import {trackClips} from './audio';
import {perfTier} from './perf';
import type {Project} from './lib';

const MAX_STEPS=40,MIN_STEPS=3;

/**
 * Caps the undo history by the audio it keeps alive, not only by step count. Edits such as trim, split or tune create new
 * audio buffers, so 40 steps of a long take could hold gigabytes and get the app killed on a phone.
 */
export function trimHistory(stack:Project[],current:Project):Project[]{
 const budget=(perfTier()==='low'?128:perfTier()==='mid'?256:512)*1024*1024;
 const seen=new Set<AudioBuffer>();
 const bytesOf=(p:Project)=>{
  let n=0;
  for(const t of p.tracks)for(const c of trackClips(t))for(const b of [c.buffer,c.dry,c.unpolished,c.trimFull?.buffer]){
   if(b&&!seen.has(b)){seen.add(b);n+=b.length*b.numberOfChannels*4}
  }
  return n;
 };
 bytesOf(current);   // audio the open project uses anyway costs nothing extra
 const recent=stack.slice(-MAX_STEPS);
 let used=0,start=recent.length;
 while(start>0){
  used+=bytesOf(recent[start-1]);
  if(used>budget&&recent.length-start>=MIN_STEPS)break;
  start--;
 }
 return recent.slice(start);
}
