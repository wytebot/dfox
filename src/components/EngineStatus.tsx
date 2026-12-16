import {useEffect,useState} from 'react';
import type {AudioStudio} from '../audio';
import {nativeEngineStatus} from '../nativeAudio';

/** One-line debug readout: "native engine active" when the Oboe plugin is loaded and running, otherwise the exact reason audio is on the browser fallback. */
export default function EngineStatus({engine}:{engine:AudioStudio}){
 const [st,setSt]=useState(()=>nativeEngineStatus(engine.native));
 useEffect(()=>{
  let live=true;const m=engine.native;
  const tick=()=>{if(live)setSt(nativeEngineStatus(m))};
  // Starting is idempotent and is what the first play/record does anyway; doing it here makes the line a real confirmation.
  if(m&&!m.failed)void m.ensureStarted().then(tick).catch(()=>{});
  tick();
  const id=window.setInterval(tick,1500);
  return()=>{live=false;window.clearInterval(id)};
 },[engine]);
 return <p className={`hint engine-status ${st.ok?'ok':'warn'}`} role="status" data-engine={st.kind}>Audio engine: {st.text}</p>;
}
