// SPDX-License-Identifier: Apache-2.0
// Synthetic episode lifecycle; no device commands.
function episode(limit=240){
 if(!Number.isInteger(limit)||limit<1)throw Error("invalid limit");
 let state="idle", ticks=0, loss=0;
 return {
  start(){if(state!=="idle")throw Error("already started");state="running";},
  step(error){if(state!=="running")throw Error("not running");if(!Number.isFinite(error))throw Error("invalid error");loss+=error*error;if(++ticks===limit)state="complete";},
  stop(){if(state==="running")state="stopped";},
  report(){return {state,ticks,mse:ticks?loss/ticks:null};}
 };
}
function runEpisode(gain,seed=1){
 const e=episode();e.start();
 let x=0,v=0;
 for(let t=0;t<240;t++){
  const target=Math.sin(t/25+seed)*0.7,error=target-x;
  e.step(error);
  const u=Math.max(-0.15,Math.min(0.15,gain*error-0.2*v));
  v=0.8*v+u;x+=v;
 }
 return e.report();
}
function tests(){
 const e=episode(2);e.start();e.step(2);e.step(0);
 if(e.report().state!=="complete"||e.report().mse!==2)throw Error("completion");
 let rejected=false;try{e.step(1)}catch(_){rejected=true}
 if(!rejected)throw Error("terminal guard");
 const s=episode();s.start();s.stop();if(s.report().state!=="stopped")throw Error("stop");
 if(!(runEpisode(.4,4).mse<runEpisode(.05,4).mse))throw Error("control");
 return "4 episode checks passed";
}
print(tests());
