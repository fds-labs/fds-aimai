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

function train(){
 let best={gain:0.1,loss:Infinity};
 for(const gain of [0.05,0.1,0.2,0.3,0.4]){
  const loss=[1,2,3].reduce((s,k)=>s+runEpisode(gain,k).mse,0)/3;
  if(loss<best.loss)best={gain,loss};
 }
 return best;
}

// SPDX-License-Identifier: Apache-2.0
// Read-only red marker candidate detector for authorized test scenes.
function candidates(hits,w,h) {
  return hits.filter(a=>{
    const bw=a.right-a.left,bh=a.bottom-a.top;
    if(bw<4||bh<4||bw>w*.12||bh>h*.12)return false;
    const ratio=bw/bh, fill=a.size/(bw*bh);
    return ratio>=.5&&ratio<=2.5&&fill>=.18&&fill<=.85;
  }).map(a=>({x:a.x,y:a.y,box:[a.left,a.top,a.right,a.bottom],fill:Math.round(100*a.size/((a.right-a.left)*(a.bottom-a.top)))/100}));
}
function tracker(){
 let p=null, misses=0;
 return function update(points,w,h){
  const valid=points.filter(a=>Number.isFinite(a.x)&&Number.isFinite(a.y)&&a.x>=0&&a.y>=0&&a.x<w&&a.y<h);
  if(!valid.length){if(++misses>=3)p=null;return null;}
  const distance=a=>p?Math.hypot(a.x-p.x,a.y-p.y):0;
  valid.sort((a,b)=>distance(a)-distance(b));
  const a=valid[0];
  if(p&&distance(a)>Math.hypot(w,h)*0.15){if(++misses>=3)p=null;return null;}
  misses=0;
  p=p?{x:p.x*.35+a.x*.65,y:p.y*.35+a.y*.65}:{x:a.x,y:a.y};
  return {...p};
 };
}
async function observe(limit=300){
const update=tracker();
const cam=await watch({scale:2});
try {
  let total=0, nonempty=0, ms=0;
  for(let i=0;i<limit;i++){
    const f=await cam.next();
    const t=Date.now();
    const hits=await f.find("#ff3030",{near:65,min:16,limit:100});
    const found=candidates(hits,f.width,f.height);
    const tracked=update(found,f.width,f.height);
    ms+=Date.now()-t; total+=found.length;
    if(found.length)nonempty++;
    if(i%5===0||i===limit-1)print(JSON.stringify({frame:i+1,width:f.width,height:f.height,raw:hits.length,tracked,candidates:found.slice(0,12)}));
  }
  print(JSON.stringify({frames:limit,nonempty,total,meanMs:ms/limit}));
} finally {await cam.stop();}

}
function visionTests(){
 const t=tracker();
 if(t([{x:10,y:10}],100,100).x!==10)throw Error("initial");
 if(Math.abs(t([{x:90,y:90},{x:12,y:10}],100,100).x-11.3)>1e-9)throw Error("association");
 for(let i=0;i<3;i++)if(t([],100,100)!==null)throw Error("missing");
 if(t([{x:90,y:90}],100,100).x!==90)throw Error("reacquire");
 if(candidates([{left:0,top:0,right:10,bottom:10,x:5,y:5,size:50}],100,100).length!==1)throw Error("candidate");
 return "5 vision checks passed";
}
function adaptiveEpisode(seed=4){
 let gain=.1,x=0,v=0,loss=0,previous=null;
 const history=[];
 for(let t=0;t<240;t++){
  const target=Math.sin(t/25+seed)*.7,error=target-x;
  loss+=error*error;
  if(previous!==null&&t%10===0){
   gain=Math.max(.05,Math.min(.4,gain+(Math.abs(error)>Math.abs(previous)?.025:.01)));
   history.push({tick:t,gain});
  }
  previous=error;
  const u=Math.max(-.15,Math.min(.15,gain*error-.2*v));
  v=.8*v+u;x+=v;
 }
 return {gain,mse:loss/240,history};
}
function adaptiveTests(){
 const a=adaptiveEpisode(4),b=adaptiveEpisode(4);
 if(JSON.stringify(a)!==JSON.stringify(b))throw Error("determinism");
 if(a.history.some(h=>h.gain<.05||h.gain>.4))throw Error("bounds");
 if(!(a.mse<runEpisode(.05,4).mse))throw Error("baseline");
 return "3 adaptive checks passed";
}
// Closed loop in a synthetic arena, never sends device input.
function arena(seed=4,limit=240){
 const track=tracker(),e=episode(limit);e.start();
 let x=50,y=50,vx=0,vy=0,misses=0,seen=0;
 for(let t=0;t<limit;t++){
  const tx=50+25*Math.sin(t/25+seed),ty=50+20*Math.cos(t/31+seed);
  const hits=t%17===0?[]:[{x:tx,y:ty,left:tx-4,right:tx+4,top:ty-4,bottom:ty+4,size:32}];
  const p=track(candidates(hits,100,100),100,100);
  if(p){seen++;vx=.8*vx+Math.max(-2,Math.min(2,.3*(p.x-x)-.2*vx));vy=.8*vy+Math.max(-2,Math.min(2,.3*(p.y-y)-.2*vy));}
  else {misses++;vx=0;vy=0;}
  x=Math.max(0,Math.min(100,x+vx));y=Math.max(0,Math.min(100,y+vy));
  e.step(Math.hypot(tx-x,ty-y));
 }
 return {...e.report(),seen,misses,x,y};
}
function arenaTests(){
 const a=arena(),b=arena();
 if(a.state!=="complete"||a.seen+a.misses!==240)throw Error("lifecycle");
 if(JSON.stringify(a)!==JSON.stringify(b))throw Error("determinism");
 if(a.x<0||a.x>100||a.y<0||a.y>100||!Number.isFinite(a.mse))throw Error("bounds");
 return "3 arena checks passed";
}
// Screenshot-derived HUD geometry; read-only diagnostic.
function sceneMarkers(hits,w,h){
 return hits.filter(a=>{
 const x=a.x/w,y=a.y/h,bw=(a.right-a.left)/w,bh=(a.bottom-a.top)/h;
 return Number.isFinite(x)&&Number.isFinite(y)&&x>=0&&x<=1&&y>=.055&&y<.88&&!(x<.18&&y<.39)&&!(x>.35&&x<.65&&y<.13)&&bw>=.005&&bw<=.025&&bh>=.009&&bh<=.05;
 }).map(a=>({x:a.x,y:a.y}));
}
async function inspectScene(){
 const cam=await watch({scale:1});
 try{
 for(let i=0;i<120;i++){
 const f=await cam.next();
 if(f.still)continue;
 const hits=await f.find("#b94b4b",{near:45,min:8,limit:100});
 const markers=sceneMarkers(hits,f.width,f.height);
 if(i%5===0)print(JSON.stringify({frame:i,age:f.age,markers,reticleReference:[f.width*.5,f.height*.404]}));
 }
 }finally{await cam.stop();}
}
function sceneTests(){
 const h=(x,y)=>({x,y,left:x-9,right:x+9,top:y-8,bottom:y+8});
 const a=sceneMarkers([h(180,170),h(750,270),h(760,30),h(800,650)],1536,698);
 if(a.length!==1||a[0].x!==750)throw Error("HUD exclusion");
 return "scene geometry check passed";
}
const mode=await input("FDS-AimAI · 授权测试",["场景诊断","视觉测试","模拟实验","退出"]);
if(mode==="场景诊断"){await inspectScene();}
else if(mode==="视觉测试"){const n=await input("采集帧数",["30","300","900","退出"]);if(["30","300","900"].includes(n))await observe(Number(n));}
else if(mode==="模拟实验"){const m=await input("实验类型",["模拟训练","自适应实验","闭环竞技场","退出"]);if(m==="模拟训练"){const best=train();print(JSON.stringify({tests:[tests(),visionTests(),sceneTests()],training:best,validation:runEpisode(best.gain,4)}));}else if(m==="自适应实验"){print(JSON.stringify({tests:adaptiveTests(),result:adaptiveEpisode()}));}else if(m==="闭环竞技场"){print(JSON.stringify({tests:arenaTests(),result:arena()}));}}
