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
const cam=await watch({scale:2});
try {
  let total=0, nonempty=0, ms=0;
  for(let i=0;i<30;i++){
    const f=await cam.next();
    const t=Date.now();
    const hits=await f.find("#ff3030",{near:65,min:16,limit:100});
    const found=candidates(hits,f.width,f.height);
    ms+=Date.now()-t; total+=found.length;
    if(found.length)nonempty++;
    if(i%5===0||i===29)print(JSON.stringify({frame:i+1,width:f.width,height:f.height,raw:hits.length,candidates:found.slice(0,12)}));
  }
  print(JSON.stringify({frames:30,nonempty,total,meanMs:ms/30}));
} finally {await cam.stop();}
