# 从「机器试推」文件拟合真机的焦距、灵敏度。用法：python3 tools/focal.py 采集文件夹 x
import json,re,numpy as np,runpy,sys,io,contextlib
src=open(__file__.replace('focal.py','tracks.py')).read().split('# 游戏自己卡住')[0]
exec(src)
def proj(yaw,pit,F):
    v=np.array([np.cos(pit)*np.sin(yaw),np.sin(pit),np.cos(pit)*np.cos(yaw)]);return v
def pred(P,dyaw,p0,p1,F):
    x=P[:,0]/F;y=-P[:,1]/F;z=np.ones(len(P));c,s=np.cos(p0),np.sin(p0);Y=y*c+z*s;Z=z*c-y*s
    X=x*np.cos(dyaw)-Z*np.sin(dyaw);Z2=x*np.sin(dyaw)+Z*np.cos(dyaw)
    c,s=np.cos(p1),np.sin(p1);y2=Y*c-Z2*s;z2=Z2*c+Y*s
    return np.c_[X/z2*F,-y2/z2*F]
fin=lambda t:np.array([np.interp(t-LAG,T,Y[:,0]),np.interp(t-LAG,T,Y[:,1])])
sp=lambda t:np.hypot(*(fin(t+30)-fin(t-40)))
pairs=[]
q=[i for i,f in enumerate(fr) if sp(f[0])<1.2]
for i in q:
    for j in range(i+1,min(i+25,len(fr))):
        if j in q and 40<np.hypot(*(fin(fr[j][0])-fin(fr[i][0])))<400 and fr[j][0]-fr[i][0]<900 and fr[i][3]==fr[j][3]: pairs.append((i,j));break
print('帧对',len(pairs))
def err(F,g,curved=False):
    R=[]
    for i,j in pairs:
        a=fin(fr[i][0]);b=fin(fr[j][0]);A=np.array([w[:2] for w in fr[i][2]]).reshape(-1,2);B=np.array([w[:2] for w in fr[j][2]]).reshape(-1,2)
        if len(A)<2 or len(B)<2: continue
        if curved: P=A-(b-a)*g
        else: P=pred(A,(b[0]-a[0])*g/F,-a[1]*g/F,-b[1]*g/F,F)
        ok=(abs(P[:,0])<1150)&(P[:,1]>-400)&(P[:,1]<560)
        if ok.sum(): R+=list(np.minimum(np.sqrt(((P[ok][:,None]-B[None])**2).sum(2)).min(1),40))
    return np.mean(R),np.median(R)
print('---- 联合拟合')
import itertools
from scipy.optimize import minimize
def run(par,cap=25,full=False):
    F,gx,gy,p0,lag2=par;R=[];xs=[]
    for i,j in pairs:
        a=fin(fr[i][0]);b=fin(fr[j][0]);A=np.array([w[:2] for w in fr[i][2]]).reshape(-1,2);B=np.array([w[:2] for w in fr[j][2]]).reshape(-1,2)
        if len(A)<2 or len(B)<2: continue
        P=pred(A,(b[0]-a[0])*gx/F,p0-a[1]*gy/F,p0-b[1]*gy/F,F)
        ok=(abs(P[:,0])<1150)&(P[:,1]>-400)&(P[:,1]<560)
        if not ok.any(): continue
        D=P[ok][:,None]-B[None];d=np.sqrt((D**2).sum(2));k=d.argmin(1);R+=list(d.min(1));xs+=[(P[ok][n,0],P[ok][n,1],D[n,k[n],0],D[n,k[n],1],b[0]-a[0]) for n in range(ok.sum())]
    R=np.array(R)
    if full: return R,np.array(xs)
    return np.minimum(R,cap).mean()
best=None
for F in(1546,1800,2000,2200,2400,2700):
    for p0 in(-.3,-.15,0,.15,.3):
        r=minimize(run,(F,3.25,3.25,p0,0),method='Nelder-Mead',options=dict(maxiter=130,initial_simplex=[[F,3.25,3.25,p0,0],[F+150,3.25,3.25,p0,0],[F,3.4,3.25,p0,0],[F,3.25,3.4,p0,0],[F,3.25,3.25,p0+.1,0],[F,3.25,3.25,p0,1]]))
        if best is None or r.fun<best.fun: best=r;print(F,p0,r.x.round(3),round(r.fun,3))
R,xs=run(best.x,full=True);print('命中 5/10/20 内',[(R<k).mean().round(2) for k in(5,10,20)],len(R))
m=R<25
for lo,hi in((-1200,-700),(-700,-300),(-300,300),(300,700),(700,1200)):
    q=m&(xs[:,0]>=lo)&(xs[:,0]<hi);s=np.sign(xs[q,4]);print(lo,hi,q.sum(),'横残差中位(按推方向)',np.median(xs[q,2]*s).round(1),'竖',np.median(xs[q,3]).round(1))
R0,_=run((1546,3.02,3.02,0,0),full=True);print('旧参数命中',[(R0<k).mean().round(2) for k in(5,10,20)])
