# 把「机器试推」那局还原成敌人在空间里的真实轨迹（手指位置已知，镜头朝向就能算出来）。
# 用法：python3 tools/tracks.py 采集文件夹 输出.json
import glob,sys,json,numpy as np
F=2124.;LAG,EASE,G=84.,41.,3.305  # 焦距和倍数由 tools/focal.py 拟合
L=[l.rstrip('\n') for f in sorted(glob.glob(sys.argv[1]+'/采集-推*.txt')) for l in open(f)]
push=[];fr=[];rest=0;card=None;t0=None
for l in L:
    p=l.split(' ')
    if p[0]=='始': t0=float(p[1])
    elif p[0]=='卡': card=float(p[1])
    elif p[0]=='续': rest+=float(p[1])-card
    elif p[0]=='推': push.append((float(p[1])+float(p[2])/2,*map(float,p[3].split(',')),[tuple(map(float,q.split(','))) for q in p[4:]]))
    elif p[0]=='帧':
        m=None
        if p[3]!='-': q=p[3].split(',');a,b=map(int,q[2].split('/'));m=(float(q[0]),float(q[1]),a/max(1,b),float(q[4]))
        fr.append((float(p[1]),m,[(*map(float,a.rstrip('BTX').split(',')),'B' in a) for a in p[5:] if a],rest))
T=np.arange(fr[0][0]-1000,fr[-1][0]+5,4.);X=np.zeros((len(T),2))
for k,(a,x0,y0,way) in enumerate(push):
    ts=[a]+[a+w[2] for w in way];m=T>=a
    if k==0:X[:]=[x0,y0]
    X[m,0]=np.interp(T[m],ts,[x0]+[w[0] for w in way]);X[m,1]=np.interp(T[m],ts,[y0]+[w[1] for w in way])
Y=X.copy();k=1-np.exp(-4/EASE)
for i in range(1,len(T)):Y[i]=Y[i-1]+(X[i]-Y[i-1])*k
pose=lambda t:(np.interp(t-LAG,T,Y[:,0])*G/F,-np.interp(t-LAG,T,Y[:,1])*G/F)
def world(x,y,yaw,pit):  # 屏幕偏移 -> 方位、仰角
    v=np.array([x/F,-y/F,1.]);c,s=np.cos(pit),np.sin(pit);Yy=v[1]*c+v[2]*s;z=v[2]*c-v[1]*s
    return yaw+np.arctan2(v[0],z),np.arctan2(Yy,np.hypot(v[0],z))
# 游戏自己卡住（整幅画面和敌人一点不动）的时间要扣掉
frozen=0;tr=[];done=[];cnt=[];prev=None;hold=0
for t,m,fo,r in fr:
    yaw,pit=pose(t);W=[(*world(x,y,yaw,pit),b) for x,y,b in fo]
    if prev and r==prev[1]:
        dt=t-prev[0]
        a=np.array([w[:2] for w in W]).reshape(-1,2);b=np.array([w[:2] for w in prev[2]]).reshape(-1,2)
        if len(a)>6 and len(b)>6:
            d=np.sqrt(((a[:,None]-b[None])**2).sum(2)).min(1)*F
            hold=hold+dt if np.percentile(d,80)<.75 else 0
            if hold>400 or dt>1000: frozen+=dt
    prev=(t,r,W);c=(t-t0-r-frozen)/1e3;cnt.append((c,len(fo)))
    used=set();pairs=[]
    for i,a in enumerate(tr):
        q=a[-1];dt=c-q[0];vx=vy=0
        if len(a)>3 and q[0]-a[-4][0]>.1: vx=(q[1]-a[-4][1])/(q[0]-a[-4][0]);vy=(q[2]-a[-4][2])/(q[0]-a[-4][0])
        for j,w in enumerate(W):
            e=np.hypot(w[0]-q[1]-vx*dt,w[1]-q[2]-vy*dt)*F
            if e<45: pairs.append((e,i,j))
    ui=set()
    for e,i,j in sorted(pairs):
        if i in ui or j in used: continue
        ui.add(i);used.add(j);tr[i].append((c,W[j][0],W[j][1],W[j][2]))
    keep=[]
    for a in tr:
        # 不在画面里的先留着，转回来还能接上
        sx=(a[-1][1]-yaw)*F;sy=-(a[-1][2]-pit)*F
        vis=abs(sx)<1200 and -420<sy<600
        a_m=getattr(a,'m',0)
        (keep if (c-a[-1][0]<(.6 if vis else 6)) else done).append(a)
    tr=keep+[[(c,w[0],w[1],w[2])] for j,w in enumerate(W) if j not in used]
done+=tr;good=[a for a in done if len(a)>=4 and a[-1][0]-a[0][0]>.4]
print('扣掉卡住 %.1f 秒，全长 %.1f 秒，轨迹 %d 条'%(frozen/1e3,cnt[-1][0],len(good)))
C=np.array(cnt)
for a in range(0,180,15):
    m=(C[:,0]>=a)&(C[:,0]<a+15);g=[x for x in good if a<=x[0][0]<a+15]
    sp=[np.hypot(x[-1][1]-x[0][1],x[-1][2]-x[0][2])*F/(x[-1][0]-x[0][0]) for x in g]
    print(a,'画面里敌人',np.percentile(C[m,1],[10,50,90]) if m.sum() else '-','新出现',len(g),'速度中位/90%',np.percentile(sp,[50,90]).round() if sp else '-','存在秒 中位/90%',np.percentile([x[-1][0]-x[0][0] for x in g],[50,90]).round(1) if g else '-','B%',round(np.mean([np.mean([p[3] for p in x])>.12 for x in g]),2) if g else '-')
out=[]
for a in good:
    A=np.array([[p[0],p[1],p[2]] for p in a]);n=max(2,min(14,int((A[-1,0]-A[0,0])/.8)+2));s=np.linspace(A[0,0],A[-1,0],n)
    # 轻微平滑再抽点
    out.append(dict(t=round(float(A[0,0]),2),big=bool(np.mean([p[3] for p in a])>.12),p=[[round(float(x-A[0,0]),2),round(float(np.interp(x,A[:,0],A[:,1])),4),round(float(np.interp(x,A[:,0],A[:,2])),4)] for x in s]))
out.sort(key=lambda o:o['t'])
json.dump(dict(count=[[a,*[int(v) for v in np.percentile(C[(C[:,0]>=a)&(C[:,0]<a+10),1],[25,50,75])]] for a in range(0,180,10) if ((C[:,0]>=a)&(C[:,0]<a+10)).any()],tracks=out),open(sys.argv[2],'w'),separators=(',',':'))
