// SPDX-License-Identifier: Apache-2.0
// Read-only FDS live vision benchmark. No touch, file writes or network.
const mode = await input("Benchmark scale", ["1", "2", "4", "Cancel"]);
if (["1","2","4"].includes(mode)) {
  const stats = {next:[], age:[], find:[], pixels:[]};
  const cam = await watch({scale:Number(mode)});
  const started = Date.now();
  let still = 0, frames = 0;
  try {
    for (let i=0; i<30 && Date.now()-started<30000; i++) {
      let t=Date.now();
      const f=await cam.next();
      stats.next.push(Date.now()-t);
      if(Number.isFinite(f.age)) stats.age.push(f.age);
      if(f.still) still++;
      t=Date.now();
      await f.find("#ff3b30",{near:30,min:20,limit:10});
      stats.find.push(Date.now()-t);
      t=Date.now();
      const p=await f.pixels({width:160,height:90});
      stats.pixels.push(Date.now()-t);
      if(p.data.length!==p.width*p.height*4) throw Error("Invalid RGBA length");
      frames++;
    }
  } finally { await cam.stop(); }
  function summarize(a) {
    if(!a.length) return null;
    const s=a.slice().sort((x,y)=>x-y);
    return {n:s.length,mean:s.reduce((x,y)=>x+y,0)/s.length,p50:s[Math.ceil(s.length*.5)-1],p95:s[Math.ceil(s.length*.95)-1]};
  }
  const elapsed=Date.now()-started;
  const report={scale:Number(mode),frames,still,elapsedMs:elapsed,loopFps:frames*1000/Math.max(1,elapsed)};
  for(const k of Object.keys(stats)) report[k]=summarize(stats[k]);
  print(JSON.stringify(report));
}
