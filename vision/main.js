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
const update=tracker();
const cam=await watch({scale:2});
try {
  let total=0, nonempty=0, ms=0;
  for(let i=0;i<30;i++){
    const f=await cam.next();
    const t=Date.now();
    const hits=await f.find("#ff3030",{near:65,min:16,limit:100});
    const found=candidates(hits,f.width,f.height);
    const tracked=update(found,f.width,f.height);
    ms+=Date.now()-t; total+=found.length;
    if(found.length)nonempty++;
    if(i%5===0||i===29)print(JSON.stringify({frame:i+1,width:f.width,height:f.height,raw:hits.length,tracked,candidates:found.slice(0,12)}));
  }
  print(JSON.stringify({frames:30,nonempty,total,meanMs:ms/30}));
} finally {await cam.stop();}
