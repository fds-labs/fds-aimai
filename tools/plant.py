# 读「采集-推」文件，算画面延迟、缓动和灵敏度。用法：python3 tools/plant.py 文件夹
import glob,sys,re,numpy as np
from scipy.optimize import minimize
D=sys.argv[1]
lines=[l.rstrip('\n') for f in sorted(glob.glob(D+'/采集-推*.txt')) for l in open(f)]
seg=[];cur=None;route=[]
for l in lines:
    p=l.split(' ')
    if p[0]=='按': cur=dict(fr=[],push=[]);seg.append(cur)
    elif p[0]=='松' or p[0]=='卡': cur=None
    elif cur is None: continue
    elif p[0]=='推':
        t0=float(p[1]);x0,y0=map(float,p[3].split(','));cur['push'].append((t0+float(p[2])/2,x0,y0,[tuple(map(float,q.split(','))) for q in p[4:]]))
    elif p[0]=='帧':
        m=None
        if p[3]!='-': q=p[3].split(',');m=(float(q[0]),float(q[1]),float(q[4]))
        cur['fr'].append((float(p[1]),m))
def finger(s,T):
    F=np.zeros((len(T),2));last=None
    for k,(t0,x0,y0,way) in enumerate(s['push']):
        ts=[t0]+[t0+w[2] for w in way];xs=[x0]+[w[0] for w in way];ys=[y0]+[w[1] for w in way];m=T>=t0
        if k==0: F[:]=[x0,y0]
        F[m,0]=np.interp(T[m],ts,xs);F[m,1]=np.interp(T[m],ts,ys)
    return F
def err(par,full=False):
    lag,ease,gx,gy=par;ease=max(ease,2);R=[]
    for s in seg:
        if len(s['fr'])<5 or not s['push']: continue
        T=np.arange(s['fr'][0][0]-900,s['fr'][-1][0]+5,5.);F=finger(s,T);k=1-np.exp(-5/ease);Y=F.copy()
        for i in range(1,len(T)): Y[i]=Y[i-1]+(F[i-1]-Y[i-1])*k
        t=np.array([a[0] for a in s['fr']])-lag;P=np.c_[np.interp(t,T,Y[:,0]),np.interp(t,T,Y[:,1])]
        ix={round(a[0]):i for i,a in enumerate(s['fr'])}
        for i in range(1,len(t)):
            if s['fr'][i][1] is not None and s['fr'][i][1][2] in ix: d=P[i]-P[ix[s['fr'][i][1][2]]];R.append((s['fr'][i][1][0]-gx*d[0],s['fr'][i][1][1]-gy*d[1]))
    R=np.array(R);return R if full else np.minimum(np.abs(R),60).mean()
best=min((err((l,e,-3.3,-3.3)),l,e) for l in range(60,320,30) for e in (10,40,80))
r=minimize(err,(best[1],best[2],-3.3,-3.3),method='Nelder-Mead',options=dict(xatol=.05,fatol=1e-3,initial_simplex=[[best[1],best[2],-3.3,-3.3],[best[1]+20,best[2],-3.3,-3.3],[best[1],best[2]+20,-3.3,-3.3],[best[1],best[2],-3.8,-3.3],[best[1],best[2],-3.3,-3.8]]))
R=err(r.x,True);print('延迟 %.0f 缓动 %.0f 横 %.2f 竖 %.2f'%tuple(r.x),'残差中位',np.round(np.median(np.abs(R),0),1),'段',len(seg),'推',sum(len(s['push']) for s in seg),'有效帧',len(R))
