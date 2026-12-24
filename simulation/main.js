// SPDX-License-Identifier: Apache-2.0
// Deterministic synthetic control benchmark; no device input.
function simulate(gain, seed=1) {
 let x=0, v=0, loss=0;
 for(let t=0;t<240;t++){
   const target=Math.sin(t/25+seed)*0.7;
   const error=target-x;
   const u=Math.max(-0.15,Math.min(0.15,gain*error-0.2*v));
   v=0.8*v+u; x+=v; loss+=error*error;
 }
 return loss/240;
}
function train(){
 let best={gain:0.1,loss:Infinity};
 for(const gain of [0.05,0.1,0.2,0.3,0.4]){
  const loss=[1,2,3].reduce((s,k)=>s+simulate(gain,k),0)/3;
  if(loss<best.loss)best={gain,loss};
 }
 return best;
}
const result=train();
print(JSON.stringify({training:result,validation:simulate(result.gain,4),baseline:simulate(0.05,4)}));
