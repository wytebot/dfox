/** Parameter automation: per-track volume and pan lanes made of time/value points (linear between points, held at both ends).
 *  Pure maths + AudioParam scheduling, shared by live playback, offline mix/stem rendering and the lane editor. */

export type AutoParam='volume'|'pan';
export type AutoPoint={t:number;v:number};
export type TrackAutomation=Partial<Record<AutoParam,AutoPoint[]>>;

export const AUTO_PARAMS:AutoParam[]=['volume','pan'];
export const AUTO_RANGE:Record<AutoParam,{min:number;max:number;neutral:number;label:string}>={
 volume:{min:0,max:2,neutral:1,label:'Volume'},
 pan:{min:-1,max:1,neutral:0,label:'Pan'}
};
export const MAX_AUTO_POINTS=256;

const clamp=(x:number,lo:number,hi:number)=>Math.max(lo,Math.min(hi,x));
const finite=(x:unknown)=>typeof x==='number'&&Number.isFinite(x);

/** Sorted, clamped, de-duplicated copy. Anything malformed (e.g. from an imported archive) is dropped. */
export function normalizePoints(param:AutoParam,pts:unknown):AutoPoint[]{
 if(!Array.isArray(pts))return [];
 const r=AUTO_RANGE[param],out:AutoPoint[]=[];
 for(const p of pts as Partial<AutoPoint>[]){if(p&&finite(p.t)&&finite(p.v))out.push({t:Math.max(0,p.t as number),v:clamp(p.v as number,r.min,r.max)})}
 out.sort((a,b)=>a.t-b.t);
 const dedup:AutoPoint[]=[];
 for(const p of out){const last=dedup[dedup.length-1];if(last&&p.t-last.t<.001)last.v=p.v;else dedup.push(p)}
 return dedup.slice(0,MAX_AUTO_POINTS);
}
export function normalizeAutomation(a:unknown):TrackAutomation|undefined{
 if(!a||typeof a!=='object')return undefined;
 const src=a as Record<string,unknown>,out:TrackAutomation={};
 for(const k of AUTO_PARAMS){const pts=normalizePoints(k,src[k]);if(pts.length)out[k]=pts}
 return Object.keys(out).length?out:undefined;
}

/** Value of a lane at timeline time `t` (seconds). `fallback` applies when the lane has no points. */
export function valueAt(pts:readonly AutoPoint[]|undefined,t:number,fallback:number):number{
 if(!pts||!pts.length)return fallback;
 if(t<=pts[0].t)return pts[0].v;
 const last=pts[pts.length-1];if(t>=last.t)return last.v;
 let lo=0,hi=pts.length-1;
 while(hi-lo>1){const mid=(lo+hi)>>1;if(pts[mid].t<=t)lo=mid;else hi=mid}
 const a=pts[lo],b=pts[hi],f=(t-a.t)/(b.t-a.t);
 return a.v+(b.v-a.v)*f;
}
export const laneOf=(t:{automation?:TrackAutomation},param:AutoParam)=>{const l=t.automation?.[param];return l&&l.length?l:undefined};
export const hasAutomation=(t:{automation?:TrackAutomation})=>!!(laneOf(t,'volume')||laneOf(t,'pan'));

/** Schedule `pts` on an AudioParam.
 *  `fromSec`: timeline position playback starts from; `ctxAtFrom`: AudioContext time at which that position is heard;
 *  `ctxOf`: timeline seconds -> AudioContext seconds; `toValue`: lane value -> param value. */
export function scheduleLane(p:AudioParam,pts:readonly AutoPoint[],toValue:(v:number)=>number,fromSec:number,ctxAtFrom:number,ctxOf:(sec:number)=>number){
 const hold=(p as AudioParam&{cancelAndHoldAtTime?:(t:number)=>AudioParam}).cancelAndHoldAtTime;
 try{if(typeof hold==='function')hold.call(p,ctxAtFrom);else p.cancelScheduledValues(ctxAtFrom)}catch{p.cancelScheduledValues(ctxAtFrom)}
 const v0=toValue(valueAt(pts,fromSec,pts[0].v));
 p.setValueAtTime(v0,ctxAtFrom);
 for(const pt of pts){if(pt.t<=fromSec)continue;p.linearRampToValueAtTime(toValue(pt.v),Math.max(ctxAtFrom,ctxOf(pt.t)))}
}
