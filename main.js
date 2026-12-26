// SPDX-License-Identifier: Apache-2.0
// FDS-AimAI：自动玩「射击演练」一局。
// 打法：看见红三角 → 算准方位，一下推到准心 → 打到血见底 → 推下一个。强化由玩家自己选。
// 位置都按 2576x1171 的截图量的，运行时按画面高度换算；左边的东西贴左，中间的居中。

// ---- 画面位置 ----
const BASE_H = 1171
const layout = (w, h) => {
  const u = h / BASE_H
  return {
    w, h, u,
    aim: { x: w / 2, y: 474 * u },
    ring: { x: 264 * u, y: 1034 * u, r: 70 * u },
    ringBox: [180 * u, 950 * u, 350 * u, 1090 * u].map(Math.round),
    hpBox: [w / 2 - 261 * u, 1101 * u, w / 2 + 261 * u, 1107 * u].map(Math.round),
    radar: { x: 303 * u, y: 343 * u, box: [161, 154, 447, 439].map(v => Math.round(v * u)) },
    cards: [w / 2 - 590 * u, w / 2, w / 2 + 582 * u],
    cardWords: [w / 2 - 680 * u, 340 * u, w / 2 + 680 * u, 400 * u].map(Math.round),
    cardTap: 600 * u,
    // 手指活动的地方，避开左下的霰弹、右上的退出和底部血条
    hand: { x: w * 0.58, y: h * 0.52, dx: w * 0.34, dy: h * 0.5 },
    // 焦距：把画面上的距离换成角度用。先估一个，玩的时候用星星量准
    focus: w * 0.6
  }
}

// ---- 认东西 ----
// 敌人是空心红三角，外框大小固定；弹道是细长的，靠外框就能分开
const isMarker = (L, a) => {
  const bw = (a.right - a.left) / L.u, bh = (a.bottom - a.top) / L.u
  const fill = a.size / ((a.right - a.left) * (a.bottom - a.top))
  if (bw < 27 || bw > 40 || bh < 25 || bh > 40 || fill < 0.16 || fill > 0.5) return false
  const x = a.x / L.u, y = a.y / L.u
  if (x < 460 && y < 450) return false
  if (x < 380 && y > 920) return false
  if (Math.abs(a.x - L.w / 2) / L.u < 390 && y > 1030) return false
  return true
}
// 每读一次画面都要跑一趟远路，但同时发出去的只算一趟。所以把这一帧要看的先一起发出去，后面用到时已经在手上了
function ahead(f) {
  const kept = new Map(), once = (k, go) => { if (!kept.has(k)) { const p = go(); p.catch(() => { }); kept.set(k, p) } return kept.get(k) }
  return Object.assign(Object.create(f), { find: (c, o = {}) => once("f" + c + JSON.stringify(o), () => f.find(c, o)), pixels: (o = {}) => once("p" + JSON.stringify(o), () => f.pixels(o)) })
}
const redOf = L => ["#ac4040", { near: 46, min: Math.round(14 * L.u * L.u), limit: 300 }], deepOf = L => ["#ac4040", { near: 30, min: Math.round(40 * L.u * L.u), limit: 300 }]
const eagleOf = L => ["#e8b923", { near: 60, min: Math.round(120 * L.u * L.u), limit: 60 }]
const goldOf = L => ["#e8d351", { near: 40, min: Math.round(24 * L.u * L.u), limit: 60, area: [100 * L.u, 40 * L.u, L.w, L.h * 0.9].map(Math.round) }]
const markOf = L => ({ area: [L.aim.x - 70 * L.u, L.aim.y - 95 * L.u, L.aim.x + 70 * L.u, L.aim.y + 24 * L.u].map(Math.round) })
// 闪击的两艘船可能共用一个红色连通域。只读候选的小块，须同时有两套尖顶、斜边和底边。
const pairCache = []
async function splitMarks(f, L, coarse, fine, out) {
  const u = L.u, todo = [], now = Date.now()
  if (!f.pixels) return
  for (const list of [coarse, fine]) for (const a of list) {
    if (todo.length === 4) break
    const w = (a.right-a.left)/u, h = (a.bottom-a.top)/u, n = a.size/(u*u)
    const x = (a.left+a.right)/2, y = (a.top+a.bottom)/2
    if (w < 28 || h < 25 || w > 69 || h > 72 || (w < 42 && h < 39) ||
        n < 135 || n > 1150 || n > 0.57*w*h || n < 0.115*w*h ||
        (x < 462*u && y < 450*u) || (x < 380*u && y > 916*u) || y > 1030*u ||
        Math.hypot(L.aim.x-x,L.aim.y-y) < 30*u ||
        todo.some(q => Math.hypot(q.x-x,q.y-y)<9*u)) continue
    todo.push({x,y,w,h,area:[a.left,a.top,a.right,a.bottom].map(Math.round)})
  }
  if (!todo.length) return
  const get = async q => {
    const {x,y,w,h,area} = q
    const key = area.join()
    const old = pairCache.find(o => o.key === key && now-o.t < 155)
    if (old) return old.two
    const p = await f.pixels({area}), W = p.width, H = p.height, red = new Uint8Array(W*H)
    for (let i=0,k=0; i<W*H; i++,k+=4) {
      const r=p.data[k], g=p.data[k+1], b=p.data[k+2]
      red[i] = r>114 && r-g>43 && r-b>41 && g<124 && b<125 ? 1 : 0
    }
    // 红色横条、过曝块上沿都很宽。三角的尖顶只占上沿的一小段。
    for(let j=0;j<H && (j+0.5)*h/H<9;j++) {
      let n=0
      for(let i=0;i<W;i++) n+=red[j*W+i]
      if(n>W*0.72) return null
    }
    const test = (px,py) => {
      const l=Math.max(0,Math.ceil((px-2.6)*W/w-0.5)), r=Math.min(W-1,Math.floor((px+2.6)*W/w-0.5))
      const t=Math.max(0,Math.ceil((py-2.6)*H/h-0.5)), b=Math.min(H-1,Math.floor((py+2.6)*H/h-0.5))
      for(let j=t;j<=b;j++) for(let i=l;i<=r;i++) if(red[j*W+i]) return 1
      return 0
    }
    // 坐标原点为局部块左上，中心取三角形的外框中心。
    const score = (a,b) => {
      if (!test(a,b-12)) return 0
      const base = test(a-11,b+12)+test(a-5,b+12)+test(a,b+12)+test(a+5,b+12)+test(a+11,b+12)
      const side = d => test(a+d*4,b-6)+test(a+d*8,b+1)+test(a+d*12,b+8)
      const l=side(-1), r=side(1)
      if (base<4 || l<2 || r<2) return 0
      return base+l+r
    }
    const dx=Math.max(0,w-32)/2, dy=Math.max(0,h-29)/2
    let best=0,two=null
    if (Math.hypot(dx,dy)>=5.25) for (const sign of [1,-1]) {
      const ax=w/2+sign*dx, ay=h/2+dy, bx=w-ax, by=h-ay
      const sa=score(ax,ay), sb=score(bx,by)
      if (sa && sb && sa+sb>=19 && sa+sb>best) {
        best=sa+sb
        two = [[x+sign*dx*u,y+dy*u],[x-sign*dx*u,y-dy*u]]
      }
      if (!dx || !dy) break
    }
    pairCache.push({key,t:now,two})
    if(pairCache.length>12) pairCache.shift()
    return two
  }
  const sets = await Promise.all(todo.map(q => get(q).catch(()=>null)))
  for (const two of sets) if (two) {
    // 宽、窄两种颜色可能分别给出合并框和单框，避免重复建轨。
    for(let i=out.length-1;i>=0;i--) if(two.some(([x,y])=>Math.hypot(out[i].x-x,out[i].y-y)<12*u)) out.splice(i,1)
    for(const [x,y] of two) out.push({x,y,pair:true})
  }
}
async function enemies(f, L, checkBars = false) {
  const hits = await f.find(...redOf(L))
  const out = hits.filter(a => a.size >= 60 * L.u * L.u && isMarker(L, a)).map(a => ({ x: a.x, y: a.y }))
  // 后期背景发红发雾，三角会和背景连成一片。再用严一点的颜色认一遍，两次合起来
  const fine = await f.find(...deepOf(L))
  for (const a of fine)
    if (a.size >= 60 * L.u * L.u && isMarker(L, a) && !out.some(b => Math.hypot(a.x - b.x, a.y - b.y) < 14 * L.u)) out.push({ x: a.x, y: a.y })
  if (TUNE.boss) await splitMarks(f,L,hits,fine,out)
  // 准心压住敌人时会变红，四条短线把三角切成几块。准心附近的碎块拼起来，够一个三角那么大就算
  if (!out.some(a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y) < 34 * L.u)) {
    let l = 1e9, t = 1e9, rr = 0, bb = 0, size = 0, n = 0
    for (const a of hits) {
      if (a.right - a.left > 44 * L.u || a.bottom - a.top > 44 * L.u || Math.hypot(a.x - L.aim.x, a.y - L.aim.y) > 36 * L.u) continue
      l = Math.min(l, a.left); t = Math.min(t, a.top); rr = Math.max(rr, a.right); bb = Math.max(bb, a.bottom); size += a.size; n++
    }
    const w = (rr - l) / L.u, h = (bb - t) / L.u
    if (n > 1 && size > 70 * L.u * L.u && w > 20 && w < 50 && h > 18 && h < 50) out.push({ x: (l + rr) / 2, y: (t + bb) / 2 })
  }
  if (checkBars) sideBars(hits, out, L.u)
  return out
}
// 看一个敌人头上的标记。后期背景又亮又雾，黄色会变淡，所以不认死颜色，只比：
// 够不够黄、是柠檬黄（×10、鹰徽）还是橙黄（B 级）、菱形里面是不是黑底
async function badge(f, L, x, y, half, tall) {
  const box = [x - half * L.u, y - tall * L.u, x + half * L.u, y + tall * L.u].map(Math.round)
  if (box[0] < 0 || box[1] < 0 || box[2] >= L.w || box[3] >= L.h) return null
  const p = await f.pixels({ area: box }), k = p.width / (box[2] - box[0]) * L.u, R = half * 0.62, inside = [], outside = [], hue = []
  let yellow = 0, edge = 0
  const low = [], high = []
  for (let j = 0; j < p.height; j++) for (let i = 0; i < p.width; i++) {
    const q = (j * p.width + i) * 4, r = p.data[q], g = p.data[q + 1], b = p.data[q + 2], dx = Math.abs((i + 0.5) / k - half), dy = Math.abs((j + 0.5) / k - tall), v = Math.max(r, g, b)
    const y = r - b > 88 && g - b > 45 && r > 150 && g > 110
    if (y && dx < 16) { if (low[j] === undefined) low[j] = i; high[j] = i }
    if (y) { if (dx + dy < half) { yellow++; hue.push([r - b, g / r]) } else if (i / k < half * 0.28) edge++ }
    if (dx + dy < R) inside.push(v); else if (dx + dy > half * 1.05) outside.push(v)
  }
  if (!inside.length || !outside.length) return null
  inside.sort((a, b) => a - b); outside.sort((a, b) => a - b)
  hue.sort((a, b) => b[0] - a[0])
  const top = hue.slice(0, Math.max(3, Math.ceil(hue.length * 0.4))).map(h => h[1]).sort((a, b) => a - b), back = outside[outside.length >> 1]
  let roof = 0
  for (let j = 0; j < p.height; j++) if (low[j] !== undefined) { roof = Math.max(high[j] - low[j] + 1, low[j + 1] === undefined ? 0 : high[j + 1] - low[j + 1] + 1) / k; break }
  return { roof, yellow: yellow / k / k, edge: edge / k / k, lemon: top.length ? top[top.length >> 1] : 0, dark: inside[Math.floor(inside.length * 0.12)], back }
}
// 盾形闪电（三倍充能）顶上是一条横边，菱形的 ×10 顶上是尖的
const isTen = b => b.lemon > 0.84 && b.yellow > 110 && b.yellow < 430 && b.edge < 12 && b.roof < 10
const isBolt = b => b.roof > 14 && b.yellow < 420
const black = b => b.dark < Math.max(b.back * 0.78, 60)
// 一次只看几个敌人，先看还没看清的，免得拖慢
// 中队的黄色鹰徽在三角左上方。整屏找一次就能认全，比一个个看快；三角被光盖住时，凭徽章也知道它在哪
// Boss 头上的鹰徽，只找不细看，快。被旁边的字挡住时会碎成几块，所以小块也要
const squadOf = L => ["#f4d818", { near: 40, min: Math.round(20 * L.u * L.u), limit: 90, area: [30 * L.u, 20 * L.u, L.w - 30 * L.u, L.h * 0.62].map(Math.round) }]
async function eagles(f, L) { return (await f.find(...squadOf(L))).map(a => ({ x: a.x, y: a.y, size: a.size, l: a.left, r: a.right, t: a.top, b: a.bottom })) }
async function markTops(f, L, seen) {
  const u = L.u, hits = await f.find(...eagleOf(L)), tags = []
  const look = hits.filter(a => { const w = (a.right - a.left) / u, h = (a.bottom - a.top) / u; return !(w < 33 || w > 63 || h < 16 || h > 37 || w < h * 1.25 || (a.x < 450 * u && a.y > 880 * u) || a.y > 1060 * u) }).slice(0, 10)
  const got = await Promise.all(look.map(a => badge(f, L, a.x, a.y, 34, 32)))
  look.forEach((a, i) => { const b = got[i]; if (b && b.yellow > 260 && b.lemon > 0.84) tags.push({ x: a.x + 110 * u, y: a.y + 137 * u }) })
  for (const a of seen) a.top = a.x < 150 * u || a.y < 175 * u ? undefined : false
  for (const g of tags) {
    let q = null, m = 34 * u
    for (const a of seen) { const d = Math.hypot(a.x - g.x, a.y - g.y); if (d < m) { m = d; q = a } }
    if (q) q.top = true; else if (g.x < L.w * 0.97 && g.y < L.h * 0.85) seen.push({ x: g.x, y: g.y, top: true, checked: true })
  }
}
async function markAll(f, L, seen, clock, first) {
  const some = seen.slice().sort((a, b) => first(a) - first(b)).slice(0, 8), got = await Promise.all(some.map(a => badge(f, L, a.x, a.y - 39 * L.u, 27, 24)))
  for (const a of some) {
    a.checked = true; a.big = false; a.ten = undefined; a.bolt = false
    const b = got[some.indexOf(a)]
    if (b && b.yellow > 60 && b.edge < 12) {
      if (b.lemon > 0.82 && b.yellow > 85 && black(b)) { if (isBolt(b)) { a.bolt = true; a.ten = false } else a.ten = isTen(b) && (clock > 20000 || !SCRIPT) }
      else if (b.lemon < 0.84) a.big = true
    }
  }
}
// 准心附近：准心变红的点数，敌人血条红的和白的（刚掉的血）各多长
async function readMark(f, L) {
  const box = markOf(L).area, p = await f.pixels(markOf(L))
  const k = p.width / (box[2] - box[0]) * L.u, cx = 70 * k, cy = 95 * k
  let hot = 0, bar = [0, 0]
  for (let y = 0; y < p.height; y++) {
    let red = 0, white = 0
    for (let x = 0; x < p.width; x++) {
      const i = (y * p.width + x) * 4, a = p.data[i], g = p.data[i + 1], b = p.data[i + 2], r = a > 130 && g < 90 && b < 90
      if (r && Math.hypot(x - cx, y - cy) < 23 * k) hot++
      if (y < cy - 26 * k) { if (r) red++; else if (red > 2 && Math.min(a, g, b) > 185) white++ }
    }
    if (red + white > bar[0] + bar[1]) bar = [red, white]
  }
  return [Math.round(hot / k / k), Math.round(bar[0] / k), Math.round(bar[1] / k)]
}
// ×10 目标：头上的亮黄星星菱形，里面是黑底。B 级的菱形是透明的，强光下也会变亮黄，靠里面黑不黑来分
// 它下面的三角常和尾焰连成一片认不出来，所以先认徽章，目标就在星星正下方 42 的地方
async function markTen(f, L, seen, skip = [], after = null) {
  const gold = (await f.find(...goldOf(L)))
    .filter(g => { const w = (g.right - g.left) / L.u, h = (g.bottom - g.top) / L.u; return w > 8 && w < 30 && h > 7 && h < 23 && !(g.x < 460 * L.u && g.y < 450 * L.u) && !(g.y < 150 * L.u && Math.abs(g.x - L.w / 2) < 380 * L.u) && !(g.x < 440 * L.u && g.y > 800 * L.u) && !skip.some(b => Math.abs(b.x - g.x) < 30 * L.u && Math.abs(b.y - 39 * L.u - g.y) < 30 * L.u) }).slice(0, 14)
  const boxOf = g => [g.x - 34 * L.u, g.y - 22 * L.u, g.x + 34 * L.u, g.y + 22 * L.u].map(Math.round), lowOf = g => [g.x - 18 * L.u, g.y + 24 * L.u, g.x + 18 * L.u, g.y + 60 * L.u].map(Math.round)
  const got = await Promise.all(gold.map(g => f.pixels({ area: boxOf(g) }))), lows = await Promise.all(gold.map(g => f.pixels({ area: lowOf(g) }).catch(() => null)))
  await after
  for (const g of gold) {
    const box = boxOf(g), p = got[gold.indexOf(g)]
    const k = p.width / (box[2] - box[0]) * L.u, inside = [], outside = []
    let yellow = 0
    for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) {
      const q = (y * p.width + x) * 4, r = p.data[q], e = p.data[q + 1], b = p.data[q + 2], v = Math.max(r, e, b), dx = Math.abs(x / k - 34), dy = Math.abs(y / k - 22)
      if (dx < 20 && r > 190 && e > 160 && b < 145 && r - b > 75) yellow++
      if (dx + dy < 14) inside.push(v); else if (dx > 25) outside.push(v)
    }
    inside.sort((a, b) => a - b); outside.sort((a, b) => a - b)
    const dark = inside[Math.floor(inside.length * 0.1)], back = outside[outside.length >> 1]
    if (yellow / k / k < 85 || dark > Math.max(back * 0.78, 100)) continue
    const x = g.x, y = g.y + 42 * L.u, low = lows[gold.indexOf(g)]
    if (!low) continue
    let red = 0
    for (let q = 0; q < low.data.length; q += 4) if (low.data[q] > 115 && low.data[q] - low.data[q + 1] > 50 && low.data[q] - low.data[q + 2] > 40) red++
    if (red < 0.13 * low.data.length / 4) continue
    let a = seen.find(a => Math.hypot(a.x - x, a.y - y) < 22 * L.u)
    if (!a) { a = { x, y, big: false, top: false }; seen.push(a) }
    const b = await badge(f, L, a.x, a.y - 39 * L.u, 27, 24)
    a.checked = true; a.bolt = !!b && b.yellow > 60 && b.edge < 12 && isBolt(b); a.ten = !a.bolt && !!b && isTen(b); if (a.bolt || a.ten) a.big = a.top = false
  }
}
// 技能真放出去时，准心外面有四个红色直角框。只认这个，别的都会骗人
// 准心左边的小金条。窄框上下两条边和从左开始的实心填充必须同时成立。
const gaugeOf=L=>{
  const x=L.w/2-L.h/2
  return {area:[x-L.h*0.05,L.h*0.38,x+L.h*0.05,L.h*244/600].map(Math.round),width:60,height:16}
}
function gaugeRatio(p) {
  if (p.width!==60 || p.height!==16) return null
  const gilt=(x,y)=>{
    const i=4*(y*60+x), r=p.data[i],g=p.data[i+1],b=p.data[i+2]
    return +(r>=187 && g>=150 && b>=60 && r-b>33 && g-b>12 && r-g<84)
  }
  const span=y=>{let n=0; for(let x=4;x<56;x++) n+=gilt(x,y); return n}
  const edge=y=>Math.max(span(y-1),span(y),span(y+1))
  if (edge(4)<34 || edge(13)<34) return null
  let fill=0,tail=0,miss=0
  for (let x=5;x<55;x++) {
    if(gilt(x,7)+gilt(x,8)+gilt(x,9)>=2) {
      if(miss>1) tail++
      else {fill=x-4; miss=0}
    } else miss++
  }
  return fill && tail<=2 ? fill/50 : null
}
// 用多次下降的斜率分辨短条和长条，阶段间用施放后的时间，避免强化暂停造成误差。
function fitGauge(v,ms,q) {
  if (q===null || ms<100 || q<0.03 || q>0.99) return
  const a=v.samples, last=a[a.length-1]
  if (last && (ms-last[0]<100 || q>last[1]+0.03 || last[1]-q>(ms-last[0])/7800+0.07)) return
  if (Math.abs(ms-(1-q)*10000)>1200 && Math.abs(ms-(1-q)*13000)>1300) return
  a.push([ms,q])
  const slopes=[]
  for(const [t0,q0] of a) if(ms-t0>=1350 && q0-q>=0.105) slopes.push((ms-t0)/(q0-q))
  if(!slopes.length) return
  const est=slopes.sort((a,b)=>a-b)[slopes.length>>1]
  if(est<8200 || est>15000) return
  const length=est<11450 ? 10000 : 13000
  v.count=length===v.length ? v.count+1 : 1; v.length=length
  if(v.count<3) return
  const end=ms+length*q
  if (Math.abs(end-length)>1200) return
  v.valid=length
  v.end=Math.max(9300,Math.min(13000,Math.round(v.end && Math.abs(v.end-end)<800 ? v.end*0.55+end*0.45 : end)))
}
// Boss 自己的血条在徽章右边：五层血，红橙两色轮着来，白的是刚打掉的。返回 40 格：R O W，. 是空的；读不准返回 null
const squadOfBar = (L, q) => ({ area: [q.x + 33 * L.u, q.y + 11 * L.u, q.x + 190 * L.u, q.y + 30 * L.u].map(Math.round), width: 40, height: 9 })
function readSquad(p) {
  if (p.width !== 40 || p.height !== 9) return null
  const at = (x, y) => { const i = 4 * (y * 40 + x); return [p.data[i], p.data[i + 1], p.data[i + 2]] }, far = (a, b) => Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])
  let s = ""
  for (let x = 0; x < 40; x++) {
    const c = at(x, 4), a = at(x, 0), b = at(x, 8), m = Math.min(...c)
    if (m > 185 && Math.min(far(c, a), far(c, b)) > 60) s += "W"
    else if (c[0] > 135 && c[0] - c[2] > 60 && c[0] - c[1] > 40 && Math.min(far(c, a), far(c, b)) > 45) s += c[1] - c[2] > 28 ? "O" : "R"
    else s += "."
  }
  return s
}
async function squadBar(f, L, q) {
  const o = squadOfBar(L, q), a = o.area
  if (a[0] < 0 || a[1] < 0 || a[2] > L.w || a[3] > L.h) return null
  return readSquad(await f.pixels(o))
}
// 拆成：最前面一层什么颜色、还剩几格、刚掉了几格、是不是最后一层
function layerOf(s) {
  if (!s) return null
  const c = s[0] === "W" ? (s.replace(/W/g, "")[0] || ".") : s[0]
  if (c === ".") return null
  let n = 0; while (n < 39 && (s[n] === c || s[n] !== "W" && s[n + 1] === c && s[n + 2] === c)) n++
  let w = 0, e = n; for (let x = n; x < 39; x++) if (s[x] === "W") { w++; e = x + 1 }
  const rest = s.slice(e, 39), lit = rest.replace(/[^RO]/g, "").length
  if (w < 4 && rest.length > 5 && lit > 0 && lit < rest.length * 0.6 && !(/^\.{4}/.test(rest))) return null
  return { c, n, w, last: rest.length >= 5 && /^\.{4}/.test(rest) && c === "R" }
}
const expOf = L => ({ area: [L.w / 2 - 261.5 * L.u, L.h - 103 * L.u, L.w / 2 + 261.5 * L.u, L.h - 95 * L.u].map(Math.round), width: 100, height: 2 })
// 底部经验条，满了就弹强化卡。返回 0 到 1，读不准返回 null
function readExp(p) {
  if (p.width !== 100 || p.height !== 2) return null
  let last = -1, hole = 0, tail = 0
  for (let x = 0; x < 100; x++) {
    let on = false
    for (let y = 0; y < 2; y++) { const i = 4 * (y * 100 + x), r = p.data[i], g = p.data[i + 1], b = p.data[i + 2]; if (r > 150 && g > 112 && r - b > 48 && r - g < 75 && g - b > 12) on = true }
    if (!on) hole++; else if (hole > 3) tail++; else { last = x; hole = 0 }
  }
  return tail > 3 ? null : (last + 1) / 100
}
const cornerOf = L => ({ area: [L.aim.x - 106 * L.u, L.aim.y - 106 * L.u, L.aim.x + 106 * L.u, L.aim.y + 106 * L.u].map(Math.round), width: 106, height: 106 })
function firingNow(p) {
  if (p.width !== 106) return false
  const red = (x, y) => { for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const q = ((y + j) * 106 + x + i) * 4; if (p.data[q] > 170 && p.data[q + 1] < 125 && p.data[q + 2] < 135 && p.data[q] - p.data[q + 1] > 80) return 1 } return 0 }
  // 框会随射击一缩一放
  for (let c = 42; c <= 51; c++) {
    let ok = 0
    for (const sx of [-1, 1]) for (const sy of [-1, 1]) { let n = 0; for (const k of [4, 8, 12, 16]) n += red(53 + sx * (c - k), 53 + sy * c) + red(53 + sx * c, 53 + sy * (c - k)); if (n >= 6) ok++ }
    if (ok >= 3) return true
  }
  return false
}
// 雷达上的敌人，给出偏离正前方的角度（弧度，右边为正）
async function radar(f, L) {
  const hits = await f.find("#a04545", { near: 50, area: L.radar.box, min: Math.max(4, Math.round(16 * L.u * L.u)), limit: 40 })
  // 雷达框上沿有个固定的红点（不是敌人），贴着边的都不算，不然没敌人时会一直朝它转
  return hits.filter(a => a.y - L.radar.box[1] > 9 * L.u).map(a => ({ a: Math.atan2(a.x - L.radar.x, L.radar.y - a.y), size: a.size }))
}
// 充能环从正下方开始顺时针涨，最下面一段被文字挡住。空的是灰色，满的是橙色
function readRing(p, L) {
  const kx = p.width / (L.ringBox[2] - L.ringBox[0]), ky = p.height / (L.ringBox[3] - L.ringBox[1])
  let grey = 0, gold = 0, all = 0, charge = 0
  for (let d = 225; d <= 495; d += 9) {
    const t = d * Math.PI / 180
    const x = Math.round((L.ring.x + L.ring.r * Math.sin(t) - L.ringBox[0]) * kx)
    const y = Math.round((L.ring.y - L.ring.r * Math.cos(t) - L.ringBox[1]) * ky)
    if (x < 0 || y < 0 || x >= p.width || y >= p.height) continue
    const i = (y * p.width + x) * 4, r = p.data[i], g = p.data[i + 1], b = p.data[i + 2]
    all++
    if (r > 150 && r - b > 70) { gold++; charge = (d - 180) / 360 }
    else if (Math.max(Math.abs(r - 46), Math.abs(g - 46), Math.abs(b - 46)) <= 14) grey++
  }
  // 充满以后数字没了，换成一个大炮图标，圆比平时高一点，还会一明一暗。图标不管明暗都是实心金黄，认它最稳
  const gilt = (dx, dy, wide) => {
    let best = 0
    for (let k = -wide; k <= wide; k++) {
      const s = 1 + k * 0.03, x = Math.round((L.ring.x + dx * s * L.u - L.ringBox[0]) * kx), y = Math.round((L.ring.y + (-19 + dy * s) * L.u - L.ringBox[1]) * ky)
      if (x < 0 || y < 0 || x >= p.width || y >= p.height) continue
      const i = (y * p.width + x) * 4
      if (p.data[i] > 185 && p.data[i] - p.data[i + 2] > 90) best = 1
    }
    return best
  }
  const icon = [[-24, 5], [-30, 12], [-26, 22], [-18, 30], [-12, 22], [-8, 32], [-20, 14], [-6, -2], [0, 14], [10, -16], [18, -24], [2, 5]]
  const gun = icon.reduce((n, q) => n + gilt(q[0], q[1], 0), 0) / icon.length >= 0.75
  // 放出去以后圆从上往下变空，所以看圆圈上半截还亮不亮
  let rim = 0, rims = 0
  for (const d of [42, 50, 58, 66, 74, 82]) for (const m of [-1, 1]) { const t = d * Math.PI / 180; rims++; rim += gilt(m * 74 * Math.sin(t), -74 * Math.cos(t), 2) }
  const full = gun && rim / rims >= 0.6
  return { on: gun || (all > 0 && (grey + gold) / all >= 0.6), charge: gun ? 1 : charge, full, gun }
}
function readHp(p) {
  let last = 0
  const y = p.height >> 1
  for (let x = 0; x < p.width; x++) {
    const i = (y * p.width + x) * 4
    if (Math.min(p.data[i], p.data[i + 1], p.data[i + 2]) > 150) last = x + 1
  }
  return last / p.width
}
// 三张卡上都有橙色的「增强」或「解锁」
async function choosing(f, L) {
  const hits = await f.find("#e6a032", { near: 50, area: L.cardWords, min: Math.round(20 * L.u * L.u), limit: 100 })
  const sum = [0, 0, 0]
  for (const a of hits) {
    const k = L.cards.findIndex(x => Math.abs(a.x - x) < 70 * L.u)
    if (k >= 0) sum[k] += a.size / (L.u * L.u)
  }
  return sum.every(v => v > 500)
}

// 雷达上哪个方向敌人最多。挤在一起的三角会连成一块，按面积折算个数
function densest(list, L) {
  const one = 55 * L.u * L.u
  let best = null
  for (const c of list) {
    let n = 0, sum = 0
    for (const a of list) if (Math.abs(a.a - c.a) < 0.4) { const k = Math.max(1, a.size / one); n += k; sum += a.a * k }
    if (!best || n > best.n) best = { a: sum / n, n }
  }
  return best
}

const clamp = (v, m) => Math.max(-m, Math.min(m, v))
const DIR = "/sdcard/Download/FDS-AimAI"

// ---- 手指和镜头 ----
// 下面几个数是真机采集量出来的：画面焦距 2124（按 1171 高算）；手指滑 1 像素，正中间的画面走 3.305；
// 一下推到位只差 0.4%；推完约 lag 毫秒开始动，再用约 ease 毫秒跟上
const FOCAL = 2124, TURN = 3.305 / FOCAL, LEVEL = 0.031
const TUNE = { boss: 0, bossGone: 1500, gone1: 3, gone2: 2, hop: 250, hopN: 0, late9: 700, dial9: 5, off9: 35, miss9: 5, miss8: 3, pale9: 0.8, fit9: 9, stray9: 5, see5: 1, corpse: 430, stayPut: 1, slowPark: 0, twin: 1, bar9: 1, off10: 620, soon9: 1, card9: 0.8, holdMax: 6000, cardTill: 150000, proof: 1, lookUp: 1, refit: 70, relook: 5000, lookQ: 4, lifts9: 1, reach: 1, freeBolt: 1, glowLate: 175, chase9: 1, row9: 1, air9: 1, tilt9: 1, quick9: 2, seen9: 1, local9: 1, lift9: 6, liftN: 1, sync9: 1, fly9: 0, stuck9: 2000, swimV: 0, wait9: 2600, swim: 1, swimA: 50, swimB: 60, quickGo: 1, dust9: 0, dots9: 0, tried9: 2500, whale9: 20, dustT: 1500, lit10: 1, grave: 1, graveT: 8000, on5: 450, eagle9: 1, views9: 1, look9: 450, back9: 2, back0: 2, sure9: 1, hot5: 1, miss5: 3, enough9: 0.83, bolt9: 136700, hot9: 215, cold9: 170, fake9: 450, wake: 9600, flight: 340, spare: 90, soonGo: 1, hold2: 450, move: 300, linger: 900, patrol: 1500, noB: 1, shy: 22, fetch: 143000, left: 1e9, thrift: 0, hunt: 1, each: 750, farm: 25000, lag: 108, ease: 41, still: 17, lead: 40, far: 0, learn: 4, cap: 600, capNew: 600, scene: 700, tilt1: 75, upper: 600, lost: 250, match: 22, ceil: -200, dying: 45, stay: 50, settle: 1.5, wide1: 60, quickly: 0.12, run: 1800, run10: 2600, hold1: 0.25, idle: 150, ahead: 1, old: 300, soon: 1000, low: 140, flank: 620, sure: 1.3, tilt: 40, wait10: 1, lead10: 400, bolt: 2500, camp: 1500, near: 28, trust: 110, blind: 1300, near10: 230, past: 1500, next: 1800, raw: 1, fade: 150, focus: 1, retry: 900, trim: 12, wait: 2, glow: 120, stuck: 2500, blur: 8, miss: 2, fresh: 300, hurt: 400, chase: 500, home: 0.3, mid: 5, patience: 160, fake: 900, out: 2, scans: 0, side: 900, squadAt: 138000, refill: 0.9, quick: 60000, crowd: 2.5, waitUp: 4000, after: 127000, startS: 0.85, late10: 136000, top: 430, high: 3, switchB: 2, ship: 400, burst: 60, wide: 90, early: 1, start: 0.6, floor: 100, away: 1500, less: 0.95, more: 1.35, bits: 130, sweep: 200, keep: 500 }
const finger = { h: null, x: 0, y: 0, at: 0, off: 0, ready: 0 }
// 镜头要去的地方，用手指总共滑了多少来记；松开重按不影响它
const cam = { x: 0, y: 0, steps: [], trail: [] }
const lagging = ms => ms < TUNE.lag ? 1 : Math.exp((TUNE.lag - ms) / TUNE.ease)
// t 这一刻画面实际转到哪，还有转得多快
function shown(t, late = 0) {
  t -= late
  let x = cam.x, y = cam.y, v = 0
  for (const s of cam.steps) { const k = lagging(t - s.t), far = Math.hypot(s.x, s.y); x -= s.x * k; y -= s.y * k; const e = lagging(t - s.t - 15) - lagging(t - s.t + 15); v += far * Math.abs(e) }
  return { x, y, blur: v / 2 * 3.305 }
}
// 屏幕上的点换成固定的方位：镜头怎么转，同一个敌人的方位都不变
function place(p, eye, L) {
  const x = (p.x - L.aim.x) / L.u / FOCAL, y = (L.aim.y - p.y) / L.u / FOCAL, up = LEVEL - eye.y * TURN, c = Math.cos(up), s = Math.sin(up)
  const z = c - y * s
  return { x: eye.x + Math.atan2(x, z) / TURN, y: -(Math.atan2(y * c + s, Math.hypot(x, z)) - LEVEL) / TURN }
}
// 画面晚多久会变：每次大推的路上，试不同的延迟，看哪个能让敌人待在原来的方位
const LATES = Array.from({ length: 23 }, (_, i) => -40 + i * 10)
let costs = LATES.map(() => 0), heard = 0
function listen(foes, seen, got, L) {
  const s = cam.steps[cam.steps.length - 1]
  if (!s || Math.hypot(s.x, s.y) < 45 || got - s.t < 30 || got - s.t > 420) return
  const known = foes.filter(a => a.n > 2 && a.t < s.t + 60 && got - a.t < 600)
  if (!known.length || !seen.length) return
  const e = LATES.map(d => { const eye = shown(got, d), now = seen.map(a => place(a, eye, L)); let total = 0
    for (const a of known) {
      let best = (45 / 3.305) ** 2
      for (const b of now) {
        const dx = a.x - b.x
        if (dx*dx >= best) continue
        const dy = a.y - b.y
        best = Math.min(best, dx*dx + dy*dy)
      }
      total += Math.sqrt(best) * 3.305
    }
    return total / known.length })
  const low = Math.min(...e)
  if (low > 25 || Math.max(...e) - low < 8) return
  costs = costs.map((c, i) => c * 0.94 + e[i] - low); heard++
  if (heard < 6) return
  let k = 0; costs.forEach((c, i) => { if (c + Math.abs(LATES[i]) * 0.02 < costs[k] + Math.abs(LATES[k]) * 0.02) k = i })
  TUNE.lag += Math.sign(LATES[k]) * Math.min(TUNE.learn, Math.abs(LATES[k]) * 0.4)
  TUNE.lag = Math.max(50, Math.min(280, TUNE.lag))
  // 延迟改了，记下的误差也跟着挪
  if (LATES[k]) costs = costs.map(c => c * (TUNE.learn > 4 ? 0.5 : 0.8))
}
async function press(L, axisX=null) {
  finger.x = Math.round(L.hand.x+(axisX===null ? 0 : clamp(axisX+69,L.hand.dx*0.75))); finger.y = Math.round(L.hand.y + clamp(cam.y, L.hand.dy))
  finger.h = await hold(finger.x, finger.y)
  finger.at = Date.now(); finger.ready = Date.now() + (axisX===null ? 230 : 140)
}
async function lift() {
  const h = finger.h; finger.h = null
  if (h) { try { await h.up() } finally { finger.off = Date.now() } }
}
// 一下推到 (x, y)。抬头低头有上限，永远不会仰到头顶；手指左右没地方了就返回 false，松开重按
async function turn(L, x, y) {
  y = Math.max(-TUNE.top, Math.min(TUNE.low, y))
  // 一次滑不了那么远就先滑一段，下次接着滑
  x = cam.x + clamp(x - cam.x, L.hand.dx * 0.95)
  const a = Math.round(finger.x + x - cam.x), b = Math.round(finger.y + y - cam.y)
  if (Math.abs(a - L.hand.x) > L.hand.dx || Math.abs(b - L.hand.y) > TUNE.top + 40) return false
  await finger.h.glide([[a, b, 12]])
  const t = Date.now()
  if (a !== finger.x || b !== finger.y) { const q = { t, x: a - finger.x, y: b - finger.y }; cam.steps.push(q); cam.trail.push(q); while (t - cam.trail[0].t > 7000) cam.trail.shift() }
  cam.x += a - finger.x; cam.y += b - finger.y
  finger.x = a; finger.y = b; finger.at = t
  while (cam.steps.length && t - cam.steps[0].t > 1500) cam.steps.shift()
  return true
}

// ---- 读屏幕顶上的罗盘 ----
// 推镜头是自己记账的：弹出强化卡片时游戏先停住，这时候推的不算数，账就错了，后面全歪。罗盘是真的朝向，拿它对账
const LABEL = {"0": "aaaaaaaaba9baaaaaaaaaaaaaaaadjcbjfaaaaaaaabaaaaaafpdcphaaaaaacdbaaaabbgqcbqhcefbaacfaaaafghlqdbpjipjbaabbaaabhmmordbrsoicaaaabaaaaaaagqdbqkdaaaaaabaaaaaaafpdcqhaaaaaaabaaaaaabhqdbpibbebaaabaaaaabelqdcphbbneaaabaaabhoqqrccphbdreaaabaaacjjdgpdbooknpdaaabaaaaaabelcaekmkfbaaabaaaaaaabdabbcddbaaaabcaaaaaaaaaaaaaaaaaacf", "30": "9999999999999a9999999a99a9bbbba9bbbbb99aaaba9adnrrrjcnrrrobaaadb9aadmgblkcngcgna9aadaaaadmgakkcngcfoaaaaaaaaabeccljdnfbeobaaaaaaa9aacmldbnfbfoaaaaaaaa9aadojcbnfbfnaaaaaa9aabcbdmidnfbfoaaaaaaaaabgcbkkdnfbfoaaaaaaaaadmfakkcnfcfoaaaaaaaaadmhckkdnhdgobaaaaaaaackopnhcjooojbaaaaaaaabefffcbdfffdaaaaacaaaaaaaaaaaaaaaaaaad", "60": "9aaa99aa9aa9999aa9999aaa9abbbb99bbbb99a999aa9afqqqqedqrqqia9aaaaa9afmddmeendclha9aaaaaaafmcdmeencbkiaa9aaaaaaflcaebenbbkiaa99aaaaafmfddadncbkiaa9aaaaaagqoppfencbkiaa9aaaaaafldenffncbkiaaaaaaaaafmcdnfencbkiaaaaaaaaagmccnfencbkiaaaaaaaaagmeenfendcliaaaaaaaaaemppmeemppnfaaaaaaaaabdeedbbdeeecaaaaaaaaaaaaaaaaaaaaaaaaaa", "90": "aaaa999bb9999999aaaaaaaaaaabhhbaaaaaaa9aaaaaabfikroihiiiigbaaaaaaabhmqrmmnmllmica9a9aaaadfplfgngeeecaaa99aaaaahoeadoeaa9a9aaaaaaaablnffipieeeca99aaaaaackoppquqppngaaa9aaaaaacggcfofffca9aaaaaaaa9emiceofhlga9aaaaaaabelmdaeofdknhaaaaaaaaclmdcfjpeabjneaaaaaaabcbbhoojcaabbaaaaaaaaababdffdbaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "120": "99999a9999aa99a999999aa9ab9bbbb99bbbba99999aaiheopqrffrqpqe99a99aaljcnfcmgfmccmfa9999aanjcndcmgfmbbmf99999aamibfabmfgmabmfaa9999ajib99hlcfmbbmf99aa9a9jib9bmhafmabmf99a9aaajibahlcagmabmfa9a99aajibbliaagmabmfaaa999ajibfncaafmbbmf9999aa9jjckkbabfnccnfaaa9a9bghdnooneenppmda99aaa9ccaddddbadddda99aa9a999a9aaaaaa999aaa99", "150": "9a999a9a99a99a9a9aa99aaaac9acbbb9abbbb9aaaa9aekcjrpohaiqpopba99aaagnbijaaa9jjbcnba9a9aainbji9a9aijbbnba9aa9ahmbjjcbb9jjaboca99aa9glbippojaiiabnba9aa99gmbaaahkbjjbbnca9aaa9fmaaa9hlbiiabnca9aaaafmbfdahlajjaboca99aaafmbkhbhkajjbboca99aaafmbkibilbjjbcoca99aaaejbiopohbgopolb9aaaaaac9bcccb9acbcc99a9aaa99aa99aaaaa999aaa9", "240": "99999989988999999899998abba9999a999baba89989lqppk99ekbaioppoe998amfdhi9bgi9ailbcme9899mfchj9bje9ahkbbne9999fbbih9flhebhjaane99998aele9ijjjaikbbne89999ajjbblgij9ikaane99999ekf9fmgjkbikaboe9999ahjd9hnlnndjkaboe9999bmea7deflmbhjbbmd9999hmbba99aiiaikccne999binnmga9bffbflmnid9999dfeeb99abcaceefca99999999999999999998999", "270": "9aa9999a9a99a99999999a99acccccccccccb99aa999adknootopsoomib99999a99bbbemfgndbbb9aaa99999chhjojkoighc9a99a999ahmilpjlqjjmfa99aa999aikbhkcgmacmgaa9aaaaaahkdlhaencclfaa99a9999imklcaemklpga99aa999ajmjga9cghioga99aa9a9ahkda9aaaaclgaaaaa999aiplllkklllpgaa9aaa99bgkhffffffhkfb9aaaa99acecbbbbbbcecaaaaaa999aa99999a99aa9aaaa", "300": "88888889888889888888889aaaa88aaaa88aaaa9888epoonbeooopdcooopf989fkbcmcekbalddlcajf989fkabmcekbakedlbaif989bc9dlcfka9kedlb9ig99899flfaekb9kedlbajg99889gme9eka9kedlb9ig9999bafkbfkb9ledlb9jg999ce9cmcfka9kedlb9jg999fjablcfkb9ledlbajg999fkbcmcfkcaledlcbjg999dlnnkcdlnnldcknnlea99acccc99cccc99cccca99889989999999998999999", "330": "98989999899899899899989baba89baba89baab9899ioookahooombfoonoc999iiaelahjaelbfjbbmc999jh9dlahi9cmagjaamc999cbagjacbaflbgjaamc9999aild999gle9gjaamd9999bkkb99ajlc9gjaamd999a9bijaaabhkbgjaamd999fc9elbde9embgjaamc99ajhadlbiiadlbgjabmc99ajhafmaiibembgkbbmd99agnooibfnookcenonlc999abbba8abbbb99bbbb999999999a99999aa9999999"}
const FACES = Object.keys(LABEL).map(k => { const v = Array.from(LABEL[k], c => parseInt(c, 36)), m = v.reduce((a, b) => a + b, 0) / v.length, d = v.map(q => q - m), e = Math.sqrt(d.reduce((a, b) => a + b * b, 0)); return [+k, d.map(q => q / e)] })
const dialOf = L => ({ area: [L.w / 2 - 429.3 * L.u, 117.1 * L.u, L.w / 2 + 429.3 * L.u, 146.4 * L.u].map(Math.round), width: 440, height: 15 })
// 返回朝向（度，正北 0，往右为正），看不清返回 null。至少四个标签说法一致才算数
function readDial(p) {
  if (p.width !== 440 || p.height !== 15) return null
  const W = 440, g = new Float32Array(W * 15), hits = []
  for (let i = 0; i < g.length; i++) g[i] = p.data[i * 4] * 0.3 + p.data[i * 4 + 1] * 0.59 + p.data[i * 4 + 2] * 0.11
  const one = new Float32Array(W), two = new Float32Array(W)
  for (let x = 0; x < W; x++) for (let y = 0; y < 15; y++) { const v = g[y * W + x]; one[x] += v; two[x] += v * v }
  const size = new Float32Array(W)
  for (let x = 10; x < W - 10; x++) { let a = 0, b = 0; for (let k = -10; k <= 10; k++) { a += one[x + k]; b += two[x + k] } size[x] = Math.max(60, Math.sqrt(Math.max(0, b - a * a / 315))) }
  for (const [deg, t] of FACES) {
    let a = -1, b = -1
    for (let x = 10; x < W - 9; x++) {
      let c = -1
      if (x < W - 10) { c = 0; for (let y = 0, n = 0; y < 15; y++) for (let k = y * W + x - 10, e = k + 21; k < e; k++) c += g[k] * t[n++]; c /= size[x] }
      if (b > 0.62 && b >= a && b > c) hits.push([((deg - (x - 1 - 220) / 1.453 + 540) % 360) - 180, b, deg])
      a = b; b = c
    }
  }
  let best = 0, out = null
  for (const h of hits) {
    const by = {}
    for (const q of hits) if (Math.abs(q[0] - h[0]) < 4 && (!by[q[2]] || by[q[2]][1] < q[1])) by[q[2]] = q
    const v = Object.values(by), w = v.reduce((n, q) => n + q[1] - 0.5, 0)
    if (v.length >= 4 && w > best) { best = w; out = v.map(q => q[0]).sort((m, n) => m - n)[v.length >> 1] }
  }
  return out
}

// ---- 读屏幕上的「剩余时间」----
// 出怪是固定的，时间对准了才能按剧本打。自己记的时间每选一次卡就会差一点，到后面能差三四秒
const GLYPH = {"4":[29,29.0,"0000000000000000000000000000000000000000000111000000000000000000000001357887543200000000000000012369ehigc96321000000000000002469ehiiga621000000000000001268cghggea62000000000000001237begigdb866665421000000000359chiiiea87afjkgb642100000036bfijifc8666chnnjd84100000246aeikjga64236ahmnjd842000026adfghfda621135binnkd84200007cgkkigda8534469djmnkgb8532007cgkkkjiigggggghjmoonljgc963246678888888888acfknomida753210111111111111246bimnke85310000000000000000024aimnjd741000000000000000001247befea631100000000000000000012445442101100"],"7":[31,31.0,"00000000000000000000000000010001011111111111111111111111000000246899999999999999999887542000059fjllkihgfeeeefgijklkieb84210059gkkigd853222246aeikjhda62000037ceedb8430000137cgkkge963100000122222110000246afjkjea52100000000000000001248beikigc62100000000001100000147cdhiigc83100000000000000000148cggihfc84200000000000000000026chkkigb84210000000000000010136aejkihd74210000000001000000236aehjjhea4200000000000000000036aegiihea6200000000000000000025aehiigea74200000000000000001259dgkkgc8521000000000000000012369cegfc8420000000000000000000001234443200000100000000000"],"2":[29,29.0,"000000000000000000000000000000000000111111111111111100000001246899a99999999999998642100359dhkllkhgffffffggiklkhe964236bfjlkid8422222458dhklifa74226bfkkjgc6200000146agkliea742258cegfc95210000236cgkliea743012233322100001246afikigc642000000000000000269dhiihea72000000000000001358chklid953100010000000001259eijiheb74100000000000001368bgikiea7410000000000000125aeghigeb73100000000000001248cgjkiea75200000000110000248cgjkihd84200111111000000237bgkmmjgeb96666777776542211258cfikkkiiihhhhhhhhhhgda864212344555444444555555555422111"],"3":[31,31.0,"00000000000000000000000000000000000011111111111111111111000000012358aaaaaaaaaaaaaaaaa98642100347aehikkihgedcccccegilkjgb6421348bfijjiea754444579cgllkic8421358cegihfc73110000138ejlkic75212469acedb862111001259eilkhc7421001122332222222346adfhiigd85211000001111123469cdfhhhfeb8632000000000012247cgjlkjifc85321000000000000000012479cgijkhfda74210001122222221100011247cfjljhb63222469bcccb853111000028ejllid8532357befhgea63111000027ejllid8532359cegihfb62111000248eilkic7422358behjjigca8877779adgklkhc742112469ceghgggfffffffggggeca852100012468999999999999988876431111"],"5":[31,31.0,"00000000011111100000100000000000001111111111111122111111110000013479abbaaaaaaaaaaaaa886432221237aeikkjiggfeeeeeeeedca8643220237aeikjhc965544444444443222110248aeikifa642210001111000000000248aeikifa642211111111111000000248bgikkhea87766677777665432100248agiklkkjjjjjjjiiijjifc964221012355566677666666acfjkjic8642100110001111111101258dikjida642111123343210001011237bikkid964103369bceca63221110247cikkid96410348beikic94221101247cijkid97410359cgjkje94212101248cikkida6421358cfikjhda9888889bdgkkihc864210257aehiiihhhhhhggghihgdb8643100123456666666666666666654322110"],"0":[34,34.0,"0000000000000000000000000000000000000000001111111111111111110000000000124678999999999999999987542100001247bfikljgfeeeffeeefhijkifc8521001358cfikkgb6322222257aeijigd9631001359dfikjfa42000000147cgihfd8620001359dfikjfa42100000147cgihfd9620001359dfikjf942100000147cgihge9630001359dfikjf942100000146cfihge9630001359cfikjfa42100000146cgihfd9630011359dfikjf942100000146cfihfd9631011359dgikjf942100000147cfihge9631001359dfikjf942100000137cgihfc9620001358dfikjf942000000137cfihfc9620001359dfikjfa53111001247cgihfd8630001358cfikkhea87666678adgikifc85210101257aehihhhhhhhhhhghhhhgeb84210020001234455555554555555554422100000"],":":[13,13.0,"00000000000000000000000000000000000000000000000000010000000000001000000000000000000000000000000000000000011222211100047acgfca85310368cedba753101112222211000000000000000100000000000011111211110000368acca964211479cgfca853101234444422100"],"6":[31,31.0,"010000000000000000011000111000010000001111111111111110000000000012468999999999999999987531000247adgikkigfeeeeeeeggjmmkga4210258begiigd8422222235aglomhb5211148ceghhfb62000001237djnmib5211148bdghhgc720000112359dgfc84211258bdfhhfb620000000012232210000258bdfhigd954333333333322210000248ceilnnnlkkkkkkkjkkkjifb63100248bdgjjieb865556679cglnmhb5211258beghhfb62000000236cjnmic6321148beghhfb72000011136cjnmic6321148ceghhfb72000011136cinmic6321258beghigc72000001247dknmic6321247acgikigc866666779cglnmha631112468cfiiihggghhhhhhiiihea631000112234455555555555444444210000"],"8":[31,31.0,"1100000000000000000000000000000100011111111111111111112100000012244689aaa9999999aaaaaa8652110146acfikkkigfeeeeeefgiklkgc7423247adfhihea6333444468dimmid8543148beghggd85200000236cillid8534248bdfgggc84100001246cimmic7433246acfhiigc7432334569dhklhc852323457aehiiigfdbaabegiiihfc8422210023579bfiklmmmmmlkiea8531000022468cgjkjhfdba88aeghiihgc84211258cdghhhd95211012358chllhc8533248cefggec74200000125bhllid8543248cefggfc74100001125bhllid8542359cefggfd84210011236bhklid8643247adfhihgda8767788acgjmlic744202468cefhiihggggghhhhhihgd963211123445666666666666666766421000"],"1":[16,16.0,"0000000000000000000000000000000000135677643211001248egigea753100147ahjmkgc85310026aejmmlhc85310047cejmmlhc852000147bgjkjfc8531001369fikjfc8531001359fikifb8521011359filjfc8521011359fikifb8531001359fikjfb8531001369fikjfb8531001359fikjfb8520001359eikjgc9631000247aegfc86421010112344443210001"],"9":[31,31.0,"00000000000000000000000101000000000000111111111111111111000000012346799a999999998888998631000248cfhjkkjhfeeeeeeffhilmlga521026bfiiihfc74222223358eknnib521126bfhiihfb62000001237djnnic521125aeghhgfb62000001247djnnib521126cgiihgfb62000001247dkooib521116aehiihfc73212222348ejnnib5211259cfikkkihfeeeeeeffhjmonib6311012468acdedddddddeeegjmonib5210000111222222211222358ekonib5211112445555421000011136dkoojb5210148ceghgfb62000011236dkoojc621126aegiiigc72000012347djonib5211258cfhijifc86666789acglnmib52111258adgijjihhhghhhhhhiihfc730000112234555555555555555554320000"]}
for (const c in GLYPH) GLYPH[c][2] = Array.from(GLYPH[c][2], v => parseInt(v, 36))
const timeOf = L => ({ area: [158 * L.u / 0.5124, 43 * L.u / 0.5124, 210 * L.u / 0.5124, 61 * L.u / 0.5124].map(Math.round), width: 52, height: 18 })
// 大概剩几秒是知道的，只在前后 8 秒里比哪个最像。返回剩余秒数，拿不准返回 null
function readTime(p, guess, span = 8) {
  if (p.width !== 52 || p.height !== 18) return null
  const g = new Float32Array(936); for (let i = 0; i < 936; i++) g[i] = p.data[i * 4] * 0.3 + p.data[i * 4 + 1] * 0.59 + p.data[i * 4 + 2] * 0.11
  const got = []
  for (let q = Math.max(0, guess - span); q <= Math.min(599, guess + span); q++) {
    const text = String(q / 60 | 0).padStart(2, "0") + ":" + String(q % 60).padStart(2, "0"), r = new Float32Array(936); let x = 34
    for (const c of text) { const [w, step, d] = GLYPH[c]; for (let y = 0; y < 18; y++) for (let i = 0; i < w; i++) { const X = (x + i) >> 2; if (X < 52) r[y * 52 + X] += d[y * w + i] / 4 } x += step }
    let n = 0, a = 0, b = 0, aa = 0, bb = 0, ab = 0
    for (let y = 0; y < 18; y++) for (let X = 8; X < 50; X++) { const u = g[y * 52 + X], v = r[y * 52 + X]; n++; a += u; b += v; aa += u * u; bb += v * v; ab += u * v }
    got.push([(ab - a * b / n) / Math.sqrt(Math.max(1, (aa - a * a / n) * (bb - b * b / n))), q])
  }
  got.sort((a, b) => b[0] - a[0])
  return got.length > 1 && got[0][0] > 0.8 && got[0][0] - got[1][0] > 0.02 ? got[0][1] : null
}

// ---- 记住每个敌人 ----
// 1 是 ×10，2 是先进战斗机中队（打多少血给多少分，不用打死，比打普通怪快好几倍），3 普通，4 B 级
let farm = false, thrift = false
// B 级血太厚，第四关只在清完中队、附近没有小怪时补打。徽章看见过一次就算，免得刚认出来之前先开了几炮
const heavy = a => a.bigs > 0 && !(a.tops >= 2) && !(a.tens >= 2) && !a.hunt
const rank = a => a.tens >= 2 || a.hunt ? 1 : a.tops >= 2 ? farm ? 4 : 2 : thrift && !(a.bigs >= 2) ? 5 : a.bigs >= 2 ? 4 : 3
const NEAR = 1 / 3.305
// 闪击的普通船都停着，靠“有没有动”分不清好不好打。先看血条与所在的排，再看真实掉血。
function sideBars(hits, out, u) {
  // 直接复用红色块。血条左端相对三角固定，即使只剩一小截也可以认。
  for (const h of hits) {
    const w = (h.right - h.left) / u, height = (h.bottom - h.top) / u
    if (w < 3 || w > 67 || height < 2 || height > 11 || h.size < w * height * u * u * 0.47) continue
    let best = null, cost = 9
    for (const a of out) {
      const dx = Math.abs((a.x - h.left) / u - 38), dy = Math.abs((a.y - h.y) / u - 77)
      if (dx <= 6 && dy <= 7 && dx + dy < cost) { cost = dx + dy; best = a }
    }
    if (best) best.shortBar = Math.max(best.shortBar || 0, Math.round(w))
  }
}
function noteBar(a, b, t, blur) {
  if (!b.shortBar || blur > 10) return
  a.weakReads = a.weakAt && t - a.weakAt < 360 && b.shortBar <= a.weakBar + 6 ? a.weakReads + 1 : 1
  a.weakAt = t; a.weakBar = b.shortBar
}
function remaining(a, got) {
  if (a.weakReads >= 2 && got - a.weakAt < 750 && (!a.barAt || a.weakAt >= a.barAt)) return a.weakBar
  if (a.bar > 0 && a.barAt && got - a.barAt < 2200) return a.bar
  return 76
}
function quickCost(a, got, base, dist, same, late) {
  const hp = remaining(a, got)
  // 位置只作开火前的估计。慢船常比橙标那一排低约 35 个滑动单位。
  const y = a.y - base
  const work = a.step > 0 ? Math.max(3, Math.min(10, 76 / a.step)) : y > 52 ? 3.6 : y > 48 ? 5 : 8
  const turn = Math.min(275, dist * 0.21) + (same ? 0 : 75)
  const fresh = a.n < 2 || a.gone ? 320 : a.n < 4 ? 65 : 0
  return work * hp / 76 * (late ? 220 : 185) + turn + fresh - (hp <= 26 ? 140 : 0) - (a.owed && got - a.owed < 2000 ? 150 : 0)
}
function easyPending(o, a, got) {
  return o.n >= 3 && !o.gone && got-o.t < 110 && !heavy(o) && Math.hypot(o.x-a.x,o.y-a.y) < 10
}
function rushRelease(a, bar, white, got, hot, lag, extra) {
  // 同一目标已实际掉血，确有后续炮弹在路上才走。不能把不同对象的伤害混在一起。
  if (!a.dropAt || !a.step || bar < 3 || hot < 230 || bar > 60 || !a.lockAt || got - a.lockAt < 320) return false
  const step = Math.min(26, a.step), need = Math.max(1, Math.ceil((bar - 2) / step))
  if (need > 3 || (need === 3 && (step < 17 || white < 3))) return false
  // 当前帧正好又掉了一格时，上一发的时间不能重复用。
  const fresh = a.bar && a.bar - bar > 6, since = got - a.dropAt
  const gap = Math.max(145, Math.min(280, fresh && since >= 125 && since <= 320 ? since : a.cadence || 220))
  return (fresh ? 0 : since) >= gap * need - 340 - Math.min(145, lag) + 32 + extra
}

// 一类一炮掉一大格，二类一炮只掉一小半。只看过一次掉血、又比一类明显少的，按二类算，血还多就别走
const bigDrops = []
function twin9(a, bar) {
  if (!TUNE.twin || bigDrops.length < 4) return false
  const s = bigDrops.slice().sort((p, q) => p - q)[bigDrops.length >> 1]
  return a.step < s * 0.86 && a.step > s * 0.55 && a.drops < 2 && bar > a.step / 2 * 2.4
}
function carry(old, now, t, blur) {
  const pairs = [], reach = (38 + Math.min(60, blur * 1.5)) * NEAR, wide = Math.max(0, Math.min(60, (t - Math.max(...old.map(a => a.t), 0) - 60) * 0.4)) * NEAR
  for (const a of old) { const dt = t - a.t, px = a.x + a.vx * dt, py = a.y + a.vy * dt; for (const b of now) { const d = Math.hypot(px - b.x, py - b.y); if (d < reach + (a.tops > 1 && b.top ? wide + 40 * NEAR : wide * 0.3)) pairs.push([d, a, b]) } }
  pairs.sort((p, q) => p[0] - q[0])
  const used = new Set(), out = [], vote = (v, on, up = 1) => Math.max(0, Math.min(4, (v || 0) + (on ? up : -1)))
  for (const [, a, b] of pairs) {
    if (used.has(a) || used.has(b)) continue
    used.add(a); used.add(b)
    // 画面正在转的时候位置会差一点：转得越快越不信
    const k = 1 / (1 + (blur / TUNE.blur) ** 2), dt = t - a.t, px = a.x + a.vx * dt, py = a.y + a.vy * dt
    a.x = px + (b.x - px) * k; a.y = py + (b.y - py) * k; a.t = t; a.n++; a.gone = 0; if (blur < 20) a.wild = false
    if (blur < 15) {
      a.path.push([t, b.x, b.y]); while (a.path.length > 12 || t - a.path[0][0] > 420) a.path.shift()
      const p = a.path, n = p.length
      if (n > 2 && p[n - 1][0] - p[0][0] > 130) {
        let mt = 0, mx = 0, my = 0, tt = 0, tx = 0, ty = 0
        const g = p.map(q => Math.exp((q[0] - t) / (a.tens > 1 || a.tops > 1 ? TUNE.fade : 1e6))), G = g.reduce((m, q) => m + q, 0)
        p.forEach((q, i) => { mt += (q[0] - t) * g[i] / G; mx += q[1] * g[i] / G; my += q[2] * g[i] / G })
        p.forEach((q, i) => { const e = q[0] - t - mt; tt += e * e * g[i]; tx += e * (q[1] - mx) * g[i]; ty += e * (q[2] - my) * g[i] })
        a.vx = tx / tt; a.vy = ty / tt
        // 几乎不动的就当不动，免得准心跟着抖
        if (Math.hypot(a.vx, a.vy) / NEAR < 0.012) a.vx = a.vy = 0
      }
    }
    if (b.big !== undefined) { a.bigs = vote(a.bigs, b.big); a.looked = (a.looked || 0) + 1; if (b.ten !== undefined) a.tens = vote(a.tens, b.ten); if (b.bolt !== undefined) a.bolts = vote(a.bolts, b.bolt) }
    if (b.pair) a.pairedAt=t
    if (b.shortBar) noteBar(a,b,t,blur)
    if (b.top !== undefined) a.tops = vote(a.tops, b.top, 2)
    out.push(a)
  }
  for (const a of old) if (!used.has(a)) { a.gone = (a.gone || 0) + 1; if (t - a.t < (a.tens > 1 ? 800 : a.tops > 1 ? 400 : TUNE.boss && a.n > 1 ? 390 : 260)) out.push(a) }
  for (const b of now) if (!used.has(b)) { const a = { x: b.x, y: b.y, t, n: 1, vx: 0, vy: 0, gone: 0, wild: blur > 20, looked: b.big !== undefined ? 1 : 0, path: blur < 6 ? [[t, b.x, b.y]] : [], bigs: b.big ? 1 : 0, tops: b.top ? 2 : 0, tens: b.ten ? 1 : 0, bolts: TUNE.boss && b.bolt ? 1 : 0 }
    if (b.pair) a.pairedAt=t
    if (b.shortBar) noteBar(a,b,t,blur)
    out.push(a)
  }
  return out
}

// 飞机一直在动，一两炮一个；停着不动的是中型舰船，要三炮左右，分数一样。看清楚是哪种要一点时间，先都当飞机
function sort(foes) { for (const a of foes) if (a.n > 4 && !a.gone && a.path.length > 2 && a.path[a.path.length - 1][0] - a.path[0][0] > 200) a.air = Math.max(-6, Math.min(6, (a.air || 0) + (Math.hypot(a.vx, a.vy) / NEAR > 0.02 ? 1 : -1))) }
const ship = a => rank(a) === 3 && (a.air || 0) <= -3
const plane = a => rank(a) === 3 && (a.air || 0) >= 3
const kind = a => rank(a) === 3 ? (a.air || 0) < 0 ? "舰" : "机" : rank(a) === 4 ? "大" : ""

// 炮弹锁上以后要飞一会儿才到。边打边学：每种敌人压多久再走，走了以后它照样会死
const learn = {}
// 炮弹在路上要飞一会儿：还差几炮，那几炮是不是都已经打出去了（或者转头生效前会打出去）
function enough(a, q, bar, now) {
  if (!a.dropAt || a.drops < 1) return false
  const step = Math.min(a.step, 26), need = Math.max(1, Math.ceil((bar - 2) / step)), gap = q.gap || 217
  if (TUNE.air9 && need > 2) return false
  return now >= a.dropAt + need * gap - TUNE.flight - TUNE.lag + TUNE.spare + (q.shy || 0)
}
const LEARN = k => learn[k] = learn[k] || { hold: 0, seen: 0, dur: 0, ok: 0, bad: 0 }

// 画面里大半敌人都朝同一边同一快慢「飞」，那是镜头估得差了一点，不是真的在飞，扣掉
function steady(foes) {
  for (const a of foes) { a.rx = a.vx; a.ry = a.vy }
  const m = foes.filter(a => a.n > 3 && !a.gone && (a.vx || a.vy || a.path.length > 2))
  if (m.length < 5) return
  const mid = k => m.map(a => a[k]).sort((p, q) => p - q)[m.length >> 1], vx = mid("vx"), vy = mid("vy"), v = Math.hypot(vx, vy)
  if (v / NEAR < 0.03 || m.filter(a => Math.hypot(a.vx - vx, a.vy - vy) < 0.3 * v).length < m.length * 0.6) return
  for (const a of foes) if (a.vx || a.vy) { a.vx -= vx; a.vy -= vy; if (Math.hypot(a.vx, a.vy) / NEAR < 0.03) a.vx = a.vy = 0 }
}
// 开局 50 秒哪边会来人（几局记录对出来的），画面里没人就先看那边：从、到（毫秒），位置
// 第 1 关的剧本。打别的关卡时全部清空，只靠眼睛看
let SCRIPT = true, LEN = 180000
let COMING = [[4500, 12600, -430, -60], [12600, 16500, 230, 0], [16500, 19400, 300, 40], [19400, 25300, -220, 30], [25300, 27200, 40, -100], [28300, 30500, -450, -180], [65300, 67200, -380, -125], [95300, 97200, 80, -90], [162000, 163800, -150, -130]]
// 用户记的刷新表（剩余 2:34、1:54、1:24、0:44、0:17）：上方来一排脆的，两个一组，不打就飞走，先打它们
let UPPER = [[25500, 35000], [65000, 74500], [95000, 104500], [135500, 144500], [162000, 171500]]
// 两局真机对出来的整局出怪：十分之一秒、方位、高低（手指像素），不含 B 级
let DUE = [[1,180,-58],[1,189,-87],[63,-401,-134],[63,-394,-117],[69,247,-140],[69,253,-161],[95,-311,-71],[106,340,73],[128,152,-46],[137,183,-67],[168,-18,89],[190,-313,-81],[198,237,101],[241,-576,104],[254,-482,-112],[254,-357,-140],[254,-123,-118],[254,-97,-119],[254,60,-90],[254,82,-90],[254,207,-63],[256,-332,-142],[256,159,-66],[256,322,-60],[276,181,-58],[286,-304,-42],[296,391,90],[305,-172,84],[382,-310,-71],[384,153,-46],[393,441,105],[407,497,-150],[419,-432,-264],[442,-70,97],[455,243,-139],[455,263,-133],[463,291,11],[477,-305,-51],[486,289,103],[490,-427,87],[509,156,-65],[540,33,11],[552,193,-98],[563,443,18],[574,-308,-61],[580,33,127],[618,-476,80],[623,-429,-4],[638,152,-46],[659,-482,-111],[659,-330,-141],[659,-279,-141],[659,-149,-118],[659,-71,-119],[659,54,-91],[659,59,-89],[659,267,-60],[660,295,-59],[666,343,20],[670,-314,-81],[691,183,-67],[719,-121,80],[721,-580,8],[741,-122,2],[744,-377,71],[764,-304,-42],[764,149,-36],[764,393,-5],[766,394,-41],[795,24,-297],[807,429,-170],[808,465,-160],[825,-480,24],[829,181,-58],[839,-123,-41],[856,240,2],[860,-311,-71],[863,445,-33],[892,150,-46],[921,-379,15],[922,-380,-46],[935,-173,24],[956,-356,-139],[956,-313,-81],[956,-304,-141],[956,-149,-118],[956,-71,-119],[956,2,-94],[956,86,-89],[958,321,-60],[958,348,-60],[965,292,-51],[967,183,-67],[1019,-531,0],[1020,154,-56],[1022,-581,-42],[1025,430,-87],[1040,-71,-37],[1051,-303,-42],[1061,240,-37],[1097,57,-287],[1104,181,-58],[1109,498,-150],[1109,547,-147],[1121,-435,-266],[1125,-482,-35],[1136,-71,-6],[1136,-19,3],[1148,-310,-61],[1148,157,-65],[1149,253,-97],[1168,344,-32],[1211,-404,-145],[1211,-283,-31],[1211,-188,-32],[1211,46,-32],[1211,141,-31],[1211,252,-153],[1215,292,-51],[1220,-431,-36],[1243,-312,-71],[1243,34,-33],[1243,190,-88],[1275,152,-46],[1280,-499,81],[1292,-392,-124],[1327,-532,-32],[1339,-303,-42],[1345,-472,-176],[1380,130,-30],[1383,-340,-90],[1383,195,-98],[1391,34,-47],[1404,148,-36],[1434,-174,-51],[1436,-306,-52],[1438,292,-183],[1484,432,-272],[1496,613,-59],[1522,180,-57],[1533,-311,-71],[1533,153,-56],[1570,257,-101],[1607,-330,-141],[1607,-304,-141],[1607,-149,-118],[1607,-71,-119],[1607,138,-87],[1607,242,-61],[1607,267,-60],[1628,-303,-42],[1637,-19,-32],[1646,74,-111],[1661,150,-45],[1661,192,-97],[1679,-489,-196],[1687,394,-98],[1692,373,-102],[1724,-309,-61],[1751,-20,-267],[1751,167,-257],[1756,427,-170]]

// ---- 打一局 ----
let SHOTS = [118, 126, 138, 150, 165, 178]
// ×10 每局都在这几个时候、这几个地方出来（毫秒、方位、高低），七局记录对过
// 不碰屏幕连录两局，×10 的路线几乎逐点重合：全局 6 架（21、86、137 秒是三倍充能，45、75、141 秒是 ×10），第 1 关和第 4 关一样，时间、位置都固定。每点是 [0.1 秒, x, y]
let PATHS = [[[212,-229,66],[225,-233,62],[237,-237,56],[250,-240,48],[258,-242,42],[264,-243,35],[271,-243,26],[278,-243,16],[284,-243,2],[291,-240,-17],[298,-235,-38],[305,-224,-71],[311,-206,-110],[317,-177,-162],[332,-37,-311],[337,19,-341],[345,62,-348],[352,81,-344],[359,93,-335],[365,98,-327],[371,102,-318],[378,103,-307],[386,104,-297],[393,103,-288],[407,99,-273],[420,95,-258],[433,92,-247]],[[455,-69,-7],[462,-69,-7],[469,-68,-9],[476,-67,-21],[483,-67,-43],[489,-66,-73],[500,-63,-152]],[[754,-64,7],[767,-62,11],[774,-61,11],[781,-60,1],[787,-57,-15],[794,-54,-52],[801,-42,-103]],[[861,-292,-90],[876,-298,-100],[890,-303,-111],[904,-308,-125],[917,-310,-140],[924,-309,-154],[931,-306,-166],[937,-303,-179],[943,-294,-196],[950,-275,-220],[956,-248,-241],[963,-190,-268],[970,-105,-284],[977,5,-277],[984,80,-257],[990,118,-235],[996,144,-212],[1003,158,-192],[1010,166,-175],[1017,170,-160],[1023,171,-149],[1035,169,-131],[1049,164,-117],[1062,160,-104],[1082,153,-93]],[[1373,-233,-246],[1387,-237,-258],[1400,-240,-271],[1416,-243,-289],[1428,-243,-306],[1442,-239,-325],[1454,-224,-341],[1461,-203,-346],[1468,-167,-342],[1474,-113,-319],[1480,-43,-264],[1486,17,-195],[1494,59,-125],[1500,80,-81],[1507,92,-46],[1514,99,-21],[1520,102,-3],[1527,104,14],[1541,103,34],[1555,99,47],[1569,96,56],[1588,90,65],[1595,88,67]],[[1388,-78,-19],[1394,-83,-23],[1396,-84,-46],[1397,-88,-58],[1400,-90,-82],[1402,-91,-96],[1404,-95,-122],[1406,-101,-150],[1407,-129,-165],[1409,-199,-195],[1412,-301,-228],[1414,-377,-247],[1415,-424,-258],[1418,-508,-273],[1424,-640,-280],[1432,-600,-200],[1445,-590,-180]]]
// 某架 ×10 这一刻该在哪；没出来就是它要出来的地方
function pathAt(p, clock) {
  const t = clock / 100
  if (t <= p[0][0]) return [p[0][1], p[0][2]]
  for (let i = 1; i < p.length; i++) if (t < p[i][0]) { const a = p[i - 1], b = p[i], k = (t - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k] }
  const z = p[p.length - 1]; return [z[1], z[2]]
}
const onPath = (p, clock, x, y) => { let m = 1e9; for (let d = -400; d <= 400; d += 100) { const q = pathAt(p, clock + d); m = Math.min(m, Math.hypot(q[0] - x, q[1] - y)) } return m }
// 第 1、4、5 架是三倍充能，另外三架是 ×10；最后一架第 139 秒从正中冒出来，慢慢往上飘 1 秒多，然后飞快冲到最左上方，所以要在它刚冒头时打
const BOLTS = [0, 3, 4]
let SURE10 = [1, 2]
let TENS = PATHS.map(p => [p[0][0] * 100, Math.min(p[p.length - 1][0] * 100, p[0][0] * 100 + (p[0][0] === 1390 ? 2300 : p[0][0] === 1373 ? 1000 : TUNE.camp)), p])
// 剧本里马上要出的下一拨：离得近、扎堆的优先
function upcoming(home, clock) {
  let best = null, top = 0
  for (const d of DUE) if (d[0] * 100 > clock - TUNE.old && d[0] * 100 < clock + TUNE.soon) {
    let v = 1 - Math.hypot(home + d[1] - cam.x, d[2] - cam.y) / 1500
    for (const q of DUE) if (q !== d && Math.abs(q[0] - d[0]) < 12 && Math.hypot(q[1] - d[1], q[2] - d[2]) < 200) v += 0.4
    if (v > top) { top = v; best = d }
  }
  return best
}
// 第 4 关「闪击」：敌人停在固定的格子里不动，分左中右三堆；特殊目标的路线和第 1 关一样。
// 第 121 秒出 15 艘「帝国近卫驱逐舰中队」，一艘 37.5 万分，顶 30 个小怪，所以充能都留给它们
function level4() {
  COMING = []; UPPER = []; SHOTS = [30, 60, 100, 120, 163, 175, 179]
  DUE = [] // 每局格子顺序不同，不按表等，靠巡视
  Object.assign(TUNE, { squadAt: 121000, after: 122000, boss: 1, hop: 285, hopN: 170, look9: 355, linger: 450, patrol: 1050, stuck9: 1550, low: 290, flank: 720, ahead: 0 })
}
function newLevel() {
  SCRIPT = false; COMING = []; UPPER = []; DUE = []; PATHS = []; SURE10 = []; TENS = []; SHOTS = [5, 30, 60, 90, 120, 150]
  Object.assign(TUNE, { low: 240, flank: 900, quick: 1e9, after: 0, ahead: 0 })
}
// 开局读一次倒计时，知道这一关有多长
async function lengthOf(f, L, clock) {
  const best = readTime(await f.pixels(timeOf(L)), 300, 300)
  return best !== null && best > 20 ? (best + Math.round(clock / 1000)) * 1000 : 0
}
// 第三架：速度按截图时刻测量，提前量算到下一次滑动生效。缺帧时逐渐改用路线的相对位移。
function predictTen(p, state, fc, age, lag, ease) {
  if (!state.seen) return [p[0][1], p[0][2]]
  const lead = Math.min(350, lag + ease + Math.max(0, age))
  const gap = Math.max(0, fc - state.fc)
  const span = Math.min(460, gap + lead)
  const a = pathAt(p, state.fc + state.shift), b = pathAt(p, state.fc + state.shift + span)
  const trust = state.samples ? Math.max(0, 1 - gap / 320) : 0
  const dx = state.vx * span, dy = state.vy * span
  // 刚出现时路线的起点有个体偏差，始终从最近一次看到的位置出发
  const offset = (v, d) => v * trust + clamp(d, 0.42 * span) * (1 - trust)
  return [state.x + offset(dx, b[0] - a[0]), state.y + offset(dy, b[1] - a[1])]
}
function sampleTen(s, x, y, got, fc) {
  const dt = got - s.seen
  if (s.seen && dt > 0 && dt < 400) {
    const k = s.samples ? 0.68 : 1
    const vel = (v, d, cap) => (1 - k) * v + k * clamp(d / dt, cap)
    s.vx = vel(s.vx, x - s.x, 0.42)
    s.vy = vel(s.vy, y - s.y, 0.32)
    s.samples++
  } else { s.vx = s.vy = s.samples = 0 }
  s.x = x; s.y = y; s.seen = got; s.fc = fc
}
async function play() {
  const notes = [], say = t => { print(t); notes.push(t) }
  const stamp = String(Math.floor(Date.now() / 60000) % 100000)
  let data = [], list = [], part = 0, canSave = true
  // 写文件要一秒多，写的时候什么都干不了，所以只在选强化和打完以后写；most 是这次最多写几份
  const save = async (most = 99) => {
    try {
      while (canSave && data.length && most-- > 0) {
        let n = 0, size = 0
        while (n < data.length && size < 12000) size += data[n++].length + 1
        await fds("file write " + quote(DIR + "/数据-" + stamp + "-" + String(part).padStart(2, "0") + ".txt") + " " + quote(data.slice(0, n).join("\n")))
        data.splice(0, n); part++
      }
      if (canSave && most > 50) await fds("file write " + quote(DIR + "/记录-" + stamp + ".txt") + " " + quote(notes.join("\n")))
    } catch (e) { canSave = false; print("记录没存成：" + e.message) }
  }
  say("AimAI 第 61 版")
  print("切到游戏，进入射击演练。想停就点通知栏里的「停止」。")
  const eyes = await watch({ scale: 2 })
  let began = 0, paused = 0, gone = 0, foes = [], goal = null, deaf = 0, turns = 0, big = null, heading = null, sawAt = 0, lookAt = 0, page = 0, picked = [], sprayed = false, sign = [0, 0], home = 0
  const viewed = [0, 0]
  // 15 艘 Boss 的固定位置。打的时候照名单一个个点，鹰徽没了才算死
  const roster = [-583, -532, -481, -430, -379, -174, -122, -70, -18, 34, 240, 292, 343, 394, 445].map((x,slot) => ({ slot, axis:x, x, y: -55, live: 1, miss: 0, seen: 0, back: 0 }))
  let relooks = 0, refitN = 0, refits = 0, lookQ = 0, saved9 = 0, back9 = 0, again9 = 0, farmed9 = false, exp9 = null, expAt = 0, hold9 = 0, held9 = 0, expNote = [], strip = null, wrong9 = 0, early9 = 0, stay9 = 0, calm9 = false, gotBolt = 0, tiltN = 0, pic5 = 0, rowB = -36, rosterOn = 0, rosterWait = 0, strayN = 0, prevNow = [], graves = [], whales = [], tried = [], boxFrom = 0, soon = 0; let lot = 0, shiftN = 0, okAt = 0, order = [-70, -481, 343], lookN = 0, lookT = 0, lifts = 0; const ults = [], burn = [], slowBurn = []
  let mark1 = null, rosterAt = 0, ten5 = { n: 0, shift: 0, rx: 0, ry: 0, miss: 0 }
  let goalAt = 0, topSeenAt = 0, ulted = false, noFarm = false
  let back = null, away = 0, aimed10 = 0, miss10 = 0
  const R1 = v => Math.round(v / NEAR)
  const marks = [], fill = { c: 0, c0: 0, k0: 0, per: 0.0075 }, clamp2 = (v, a, b) => Math.max(a, Math.min(b, v))
  farm = thrift = false
  let sized = 0
  let swept = 0, crowded = 0, check = false, giveups = 0, aimAt = 0, blind = 0, went = 0, hit10 = -1, late1 = null, timed = 0, tilt = null, tilts = 0, done10 = new Set(), tries = 0, firstTry = 0, boxAt = 0, north = null, norths = [], fix = null, snaps = [], wrong = null, fixes = 0, took = 0, from0 = 0, doubt = false, lastOn = 0, dim = 0, scans = 0, side = 1, looksAt = 0, sawTop = 0, peek = 0, topTime = 0, prevBeat = 0, beats = 0, spent = 0, sweep = null, held = null, blown = [], chosen = 0, memo = [], gone4 = [], ring = null, rounds = 0, readyAt = 0, spray = 0, shotAt = 0, told = 0, red = 0, looks = 0, pushes = 0, kills = 0, again = 0, lost = 0, bans = [], shots = []
  // 点名只排一次，顺序和当前瞄点独立于每帧刷新的鹰徽。用相对施放时刻计时，选卡暂停不耗预算。
  const roll = {active:false, queue:[], slot:null, sent:[], locks:0, popped:0, pending:0, fixes:0, firstEnd:0, size:0, floor:0, survivors:0, detail:[]}
  const gauge={samples:[],last:-200,length:0,count:0,valid:0,end:0}
  const skill4 = 13000
  const stopRoll = () => {
    if (!roll.active) return
    roll.active=false
    if (roll.slot && roll.slot.b.live) { roll.slot.b.left=0; roll.slot.b.again=1 }
    if (roll.slot) roll.detail.push((roll.slot.b.slot+1)+"/"+(roll.slot.hot ? roll.slot.arrive : "-")+"/-/结束")
    roll.slot=null; mark1=null
    for (const b of roster) {
      b.up=b.low=b.nudge=b.heat=b.sum=b.prev=b.cold=b.cool=0
      if (b.live && b.visited && !b.seen) b.skip=0
    }
    say("技能条有效采样 "+gauge.samples.length+" 次，"+(gauge.valid ? "估算时长 "+gauge.valid/1000+" 秒，预计结束 "+gauge.end+" 毫秒" : "未确定时长，按 13 秒排程"))
    say("大招首轮下令 "+roll.sent.length+"/"+roll.size+"，红准心锁定 "+roll.locks+"，当场确认 "+roll.popped+"，转走待查 "+roll.pending+"，补瞄 "+roll.fixes+"，转走后仍见徽章 "+roll.survivors+"，最低占用 "+roll.floor+" 毫秒，首轮耗时 "+(roll.firstEnd ? roll.firstEnd+" 毫秒" : "未走完"))
    say("点名顺序（编号/到红准心毫秒/占用毫秒/结果） "+roll.detail.join(" "))
    const review=roster.filter(b=>b.recheck).map(b=>(b.slot+1)+"号"+(b.live?b.recheck:"已离场"))
    if (review.length) say("转走复查 "+review.join(" "))
  }
  const trackingTen = (clock, t) => !(TUNE.boss && spray && roster.some(b=>b.live)) && SCRIPT && north !== null && clock > 138250 && clock < (TUNE.see5 && ten5.seen && t - ten5.seen < 500 ? 141900 : 140700) && !done10.has(5)
  // 固定关卡按时间表查全屏金标，局部徽章仍照常读。
  const pace4 = { fullAt: 0, next: 0, early: 0, retry: 0, defer: 0, weak: 0, saved: 0, extra: 0, last: 0, base: -35 }
  const lock4 = {first:0,trim:0,still:0,stuck:0,lost:0,pair:0,renew:0}
  const anchored = a => TUNE.boss && rank(a)===3 && !a.bolts && !a.tens && !a.tops && !heavy(a)
  const checkpoints4 = [60000,75000,90000,105000,115000,120000], boostSeen = new Set()
  const rushAt = clock => TUNE.boss && clock >= 9800 && clock < 136500 && !readyAt && !spray && !ulted && !noFarm
  const goldDue = ms => !TUNE.boss || PATHS.some((p,i) => ms >= p[0][0]*100-900 && ms < p[p.length-1][0]*100+1000 && !done10.has(i) && !(BOLTS.includes(i) && (readyAt || ulted || boostSeen.has(i))))
  const topsDue = ms => !TUNE.boss || ms > TUNE.squadAt - 1400
  let earlySquad = false, fallbackAt = 0, fallbackCount = 0, fastFrames = 0, bossWork = 0, bossFrames = 0, nextScore = 0
  const checkpoints = [121,130,137,140,145,150,155,160,165,170,175,179], scores = []
  const reset = () => { foes = []; goal = null; big = null; heading = null; bans = [] }
  try {
    while (true) {
      const f = ahead(await eyes.next()), got = Date.now() - f.age, t = Date.now()
      if (f.width < f.height) { await lift(); told = beats = spent = 0; await sleep(0.3); continue }
      const L = layout(f.width, f.height)
      TUNE.top = Math.min(TUNE.top, L.h * 0.42) // 屏幕矮的手机，手指上下没那么多地方
      rounds++
      const focus = TUNE.focus && !(SCRIPT && began && t - began - paused > 138300 && t - began - paused < 141300 && !done10.has(5)) && goal && rank(goal) < 3 && goal.n > 3 && !goal.gone && rounds % 3 > 0
      const inBoss = TUNE.boss && began && t - began - paused > TUNE.squadAt + 3200
      const ms = t - began - paused
      if (TUNE.boss && spray && t-spray>=skill4) {
        stopRoll(); spray=0; from0=ms; readyAt=0; say("技能打完")
      }
      const sampleGauge=TUNE.boss && spray && !roll.firstEnd && t-spray>=gauge.last+175 && t-spray<12500
      const rushFrame = began && rushAt(ms)
      const fastBoss = (inBoss || TUNE.boss && earlySquad && spray) && north !== null && !fix && !trackingTen(ms,t) && (spray || ulted || noFarm && !(TUNE.bolt9 - 200 < ms && !farmed9 && !readyAt) || (lot >= 4 && ms < TUNE.bolt9 - 200)) && roster.some(b => b.live)
      if (began && finger.h) {
        const late = Date.now() - began - paused, on = p => p.catch(() => { })
        if (fastBoss) { on(f.find(...squadOf(L))); fastFrames++ }
        else { on(f.find(...redOf(L))); on(f.find(...deepOf(L))) }
        on(f.pixels(markOf(L)))
        if (fastBoss || rounds % 5 === 0 || !ring || !ring.on || TUNE.boss && TUNE.freeBolt && (ms > 21000 && ms < 24000 && !boostSeen.has(0) || ms > 85900 && ms < 89000 && !boostSeen.has(3))) on(f.pixels({ area: L.ringBox }))
        if (sampleGauge) on(f.pixels(gaugeOf(L)))
        if (spray) on(f.pixels(cornerOf(L)))
        if (rounds % 9 === 0) on(f.pixels(timeOf(L)))
        const chasingTen = trackingTen(t - began - paused, t)
        if (!fastBoss && !chasingTen && topsDue(late) && (late > 100000 || !SCRIPT) && !focus) on(f.find(...eagleOf(L)))
        if (fix || check || wrong !== null || rounds % (inBoss ? TUNE.dial9 : 8) === 0) on(f.pixels(dialOf(L)))
        if (!fastBoss && !chasingTen && goldDue(late) && (late > 20000 || !SCRIPT) && (!spray || !SCRIPT || late < 116000 || late > 135000) && (rounds % 2 === 0 || late > TUNE.late10) && !focus) on(f.find(...goldOf(L)))
      }
      let seen = null
      if (!fastBoss && finger.h && ring && ring.on && !doubt && rounds % 5) { seen = await enemies(f, L, rushFrame); if (!seen.length) seen = null }
      if (!seen) {
        const was = ring; doubt = false
        ring = readRing(await f.pixels({ area: L.ringBox }), L)
        if (TUNE.boss && TUNE.card9) try { const e = readExp(await f.pixels(expOf(L))); if (e !== null) { exp9 = e; expAt = Date.now() } } catch (e) { }
        // 技能打的时候圆慢慢变空，看着像不在战斗，其实还在打
        const firing = spray && t - spray < (sprayed ? (TUNE.boss ? skill4 : 12000) : 2500) && (!began || t - began - paused < LEN - 500), cards = !ring.on && await choosing(f, L)
        if (ring.on) lastOn = t
        else if (!cards && finger.h && was && t - lastOn < (readyAt ? 1200 : 400) && began && t - began - paused < LEN - 1500) { ring = { ...was, on: true }; doubt = true }
        if (!ring.on && !(firing && !cards)) {
          await lift(); reset()
          if (cards) {
            gone = 0
            say("请选强化")
            // 选强化时游戏是停着的，趁这会儿存：先拍一张三张卡，选完前最后的样子留着打完再存
            let off = 0, since = Date.now(), cut = 0
            page++
            while (off < 2) {
              const g = await eyes.next()
              off = await choosing(g, L) ? 0 : off + 1
              if (off) continue
              if (!cut && Date.now() - since > 500) { cut = Date.now(); try { const p = await g.cut([0, 0, L.w, L.h]); try { await p.save(DIR + "/卡-" + stamp + "-" + String(page).padStart(2, "0") + "-先.png") } finally { await p.drop() } } catch (e) { say("卡没存成：" + e.message) } }
              else if (cut && Date.now() - cut > 1500) { cut = Date.now(); try { const p = await g.cut([0, 0, L.w, L.h]); if (picked[page]) await picked[page].drop(); picked[page] = p } catch (e) { } }
              else if (cut) await save(1)
            }
            if (began) paused += Date.now() - t
            if (ten5.seen) { ten5.seen += Date.now() - t; ten5.at = ten5.seen }
            told = beats = spent = 0
            fix = { steps: cam.steps.slice(), snaps, tries: 0, at: t }; snaps = []
            if (spray) {
              const delay = Date.now() - t
              spray += delay; shotAt += delay
              if (boxAt) boxAt += delay
              if (boxFrom) boxFrom += delay
              if (firstTry) firstTry += delay
            }
            if (TUNE.boss) {
              const delay = Date.now() - t
              for (const b of roster) {
                for (const k of ["hotAt","hot0","seen","left","cold","skip","prev"]) if (b[k]) b[k] += delay
              }
              if (lookT) lookT += delay
              if (rosterWait) rosterWait += delay
            }
            for (const a of memo) a.t += Date.now() - t
            if (goalAt) goalAt += Date.now() - t
            if (sawAt) sawAt += Date.now() - t
            expNote.push(Math.round((t - began - paused + Date.now() - t) / 100) / 10); exp9 = 0; expAt = Date.now(); strip = null
            sawTop += Date.now() - t; looksAt += Date.now() - t
            sawAt = Date.now()
            continue
          }
          if (began && !fix) { fix = { steps: cam.steps.slice(), snaps, tries: 0, at: t }; snaps = [] }
          if (began) { gone = gone || t; if (t - gone > (t - began - paused > LEN - 4000 ? 1000 : SCRIPT ? 5000 : 25000)) break }
          await sleep(0.2)
          continue
        }
        gone = 0
        if (ring.full) { if (!readyAt) { readyAt = t; if (!spray && began) { took = Math.max(8000, t - began - paused - from0); say('技能充满，用了 ' + Math.round(took / 1000) + ' 秒') } } dim = 0 } else if (readyAt && ++dim >= 4) readyAt = 0
        if (!TUNE.boss && spray && t - spray >= 11500) { stopRoll(); spray = 0; from0 = t - began - paused; readyAt = 0; say("技能打完") }
        seen = fastBoss ? [] : await enemies(f, L, rushFrame)
      }
      if (!began && SCRIPT) cam.y = -42 // 开局镜头其实比准心正中高这么多，以前要到 97 秒看见大船才改过来
      if (!began) { began = sawAt = t; say("开始，画面 " + f.width + "x" + f.height) }
      const left = (LEN - (t - began - paused)) / 1000, clock = Math.round(t - began - paused)
      const rushing = rushAt(clock)
      calm9 = TUNE.boss && (clock < 120000 || clock > 141900 && !spray && lookN >= 3 && !roster.some(b => b.live))
      if (TUNE.boss && !spray && !ulted && ring.on && !doubt) {
        if (ring.full && !pace4.fullAt) pace4.fullAt = clock
        if (clock <= 120300 && ring.charge > 0 && !ring.gun) {
          if (pace4.last && ring.charge - pace4.last >= 0.10 && clock > 85500 && clock < 108500) boostSeen.add(3)
          if (TUNE.freeBolt && ring.charge >= 0.15 && ring.charge - (pace4.last || 0) >= 0.10 && clock > 20900 && clock < 43500) boostSeen.add(0)
          pace4.last = ring.charge
        }
        while (pace4.next < checkpoints4.length && clock >= checkpoints4[pace4.next]) {
          const label = checkpoints4[pace4.next++] / 1000
          const c = pace4.fullAt && pace4.fullAt <= label*1000 ? "已满" : pace4.last >= 0.875 ? "约 88% 或更高" : pace4.last ? "约 " + Math.round(pace4.last*100) + "%" : "未读到"
          say("第 " + label + " 秒充能 " + c + "，本帧 " + (clock/1000).toFixed(1) + " 秒，估计击破 " + kills)
        }
      }
      if (!finger.h) {
        // 等够了再看一眼新画面才按，免得刚好弹出强化卡片时点到卡上
        if (got < finger.off + 160) continue
        try { await press(L,TUNE.boss && spray ? cam.x-home : null); lost = 0 } catch (e) { if (clock > LEN - 10000 && lost > 5) break; if (!/松开|按下去/.test(e.message) || ++lost > 8) throw e; finger.h = null; await sleep(0.15) }
        big = null; continue
      }
      // 刚按下时画面在放大，位置不准
      if (got < finger.ready) continue
      // 眼前只剩 B 级，等于没人可打，照样去别处找
      if (seen.length && !(TUNE.noB && foes.length && foes.every(heavy))) sawAt = got
      let eye = shown(got), quiet = eye.blur < 6
      if (!SCRIPT && sized < 6) { sized++; const n = await lengthOf(f, L, clock); if (n) { LEN = n; sized = 9; say("这一关 " + Math.round(n / 1000) + " 秒") } }
      const slide = (dx, dy) => { if (TUNE.boss && Math.abs(dy) > 25) pace4.base = -35; cam.x += dx; cam.y += dy; cam.steps = []; for (const q of [foes, bans, blown, gone4, memo, graves, whales]) for (const a of q) { a.x += dx; a.y += dy; if (a.path) for (const p of a.path) { p[1] += dx; p[2] += dy } } for (const q of fix ? [...snaps, ...fix.snaps] : snaps) for (const a of q.a) { a.x += dx; a.y += dy } big = null; eye = shown(got); quiet = eye.blur < 6 }
      if (quiet && !(TUNE.boss && clock > TUNE.squadAt - 700 && clock < TUNE.squadAt + 2700) && (fix || check || wrong !== null || rounds % (inBoss ? TUNE.dial9 : 8) === 0)) {
        check = false
        const h = readDial(await f.pixels(dialOf(L)))
        let e = null
        if (h !== null) {
          const x = h * Math.PI / 180 / TURN
          if (north === null) { if (!fix) { norths.push(x - eye.x); if (norths.length >= 3) { north = norths.sort((a, b) => a - b)[norths.length >> 1]; say("罗盘对好了，开局朝向 " + Math.round(north * TURN * 180 / Math.PI) + " 度") } } }
          else { const all = 2 * Math.PI / TURN; e = ((x - north - eye.x) % all + all * 1.5) % all - all / 2 }
        }
        if (fix && (e !== null || ++fix.tries > 4)) {
          // 弹卡前那几下推，最后几下可能没算数。一下一下往回退，看退几下和罗盘、和弹卡前的敌人位置都对得上
          const now = seen.map(a => place(a, eye, L)), n = fix.steps.length; let top = -1e9, dx = 0, dy = 0, ox = 0, oy = 0, cost = 0
          for (let k = 0; k <= n; k++) {
            if (k) { ox -= fix.steps[n - k].x; oy -= fix.steps[n - k].y }
            const since = k ? fix.steps[n - k].t + 60 : 1e18; let old = null
            for (const q of fix.snaps) if (q.t <= since) old = q
            const same = old ? now.filter(a => old.a.some(b => Math.hypot(a.x + ox - b.x, a.y + oy - b.y) < 14)).length : 0
            if (k) cost += fix.steps[n - k].t > fix.at - TUNE.lost ? -0.1 : 0.05
            const v = same / Math.max(1, Math.min(now.length, old ? old.a.length : 1)) * 2 - cost + (e === null ? 0 : Math.abs(e - ox) < 45 ? 2 : -Math.min(4, Math.abs(e - ox) / 60))
            if (v > top) { top = v; dx = ox; dy = oy }
          }
          if (e !== null && Math.abs(e - dx) > 45) dx = e
          fix = null; wrong = null
          if (dx || dy) { slide(dx, dy); redo(); cam.trail = []; fixes++; say("停顿时推空了，方向改回来 " + Math.round(dx) + "," + Math.round(dy)) }
        } else if (!fix && e !== null) {
          // 平时每隔几张对一次，连着两次都差得多才改
          if (Math.abs(e) < (inBoss ? TUNE.off9 : 45)) { wrong = null; okAt = got }
          else if (wrong !== null && Math.abs(wrong - e) < 25) {
            const tr = cam.trail; let dy = 0, top = TUNE.match
            for (let i = 0; i < tr.length; i++) for (let j = i, x = 0, y = 0; j < Math.min(tr.length, i + 3); j++) { x += tr[j].x; y += tr[j].y; const d = Math.abs(x + e) + (j - i) * 2; if (d < top) { top = d; dy = -y } }
            slide(e, dy); redo(); cam.trail = []; memo = []; wrong = null; fixes++; say("方向偏了，按罗盘改回来 " + Math.round(e) + "," + Math.round(dy))
          }
          else wrong = e
        }
      }
      // 镜头错过位：上次对准以后划掉的 Boss 都不算数，重新看
      function redo() { if (!inBoss) return; if (roll.active && spray) { okAt=got; return } for (const b of roster) if (!(b.visited && b.sure) && Math.max(b.dead || 0, b.left || 0) > okAt) { b.live = 1; b.sure = b.never = b.ghost = 0; b.left = got; b.again = b.back = b.dead = b.miss = b.heat = b.sum = b.cool = b.cold = 0 } mark1 = null; okAt = got }
      const push = async (x, y) => {
        const d = Math.hypot(x - cam.x, y - cam.y)
        if (d > 2.5) { try { if (!await turn(L, x, y)) await lift(); else pushes++ } catch (e) { if (!/松开|按下去/.test(e.message)) throw e; finger.h = null } } else if (t - finger.at > 1500) await still()
        return d
      }
      if (quiet && (rounds % 9 === 0 || TUNE.sync9 && late1 !== null) && began) {
        const q = readTime(await f.pixels(timeOf(L)), Math.round(left)), e = q === null ? null : left - q
        if (e === null || Math.abs(e) < 0.7) { if (e !== null) late1 = null }
        else if (late1 !== null && Math.abs(late1 - e) < 1.1) { const d = Math.abs(e) - 0.4; paused -= Math.round(Math.sign(e) * d * 1000); timed++; late1 = null }
        else late1 = e
      }
      // 只留分数条，避免在抢分阶段拷贝整张图。选择强化时不记录。
      if (TUNE.boss && nextScore < checkpoints.length && clock >= checkpoints[nextScore]*1000) {
        while (nextScore < checkpoints.length && clock >= checkpoints[nextScore]*1000) nextScore++
        try { scores.push([Math.round(clock/100)/10, await f.cut([L.w/2 - 200*L.u, 18*L.u, L.w/2 + 210*L.u, 82*L.u].map(Math.round))]) } catch(e) {}
      }
      // 第三架 ×10：第 138.8 秒在正中冒头，停半秒就往上冲。提前把准心放在冒头的地方，冲起来以后照路线跟
      if (trackingTen(clock, t)) {
        const p = PATHS[5], fc = clock - (t - got)
        // 只认头上真有「x10」的那架，旁边的大船和 Boss 离得很近，光看位置会认错
        const w0 = pathAt(p, fc + ten5.shift), far5 = o => Math.min(Math.hypot(o.q.x - home - w0[0], o.q.y - w0[1]), ten5.x !== undefined ? Math.hypot(o.q.x - home - ten5.x, o.q.y - ten5.y) : 1e9), near5 = eye.blur < 25 ? seen.map(a => ({ a, q: place(a, eye, L) })).filter(o => Math.hypot(o.q.x - home - w0[0], o.q.y - w0[1]) < 70 || TUNE.see5 && (Math.hypot(o.q.x - home - p[0][1], o.q.y - p[0][2]) < 90 || ten5.x !== undefined && Math.hypot(o.q.x - home - ten5.x, o.q.y - ten5.y) < 110)).sort((a, b) => far5(a) - far5(b)).slice(0, 7) : []
        if (near5.length) await markAll(f, L, near5.map(o => o.a), clock, () => 0)
        const hit5 = near5.find(o => o.a.ten)
        if (hit5) {
          const dist = Math.hypot(hit5.q.x - eye.x, hit5.q.y - eye.y) / NEAR
          ten5.best = Math.min(ten5.best === undefined ? Infinity : ten5.best, dist)
          ten5.close = (ten5.close || 0) + (dist < 30 ? 1 : 0)
          const x = hit5.q.x - home, y = hit5.q.y
          if (!ten5.n) { ten5.rx = x - w0[0]; ten5.ry = y - w0[1]; say("第三架 ×10 冒头，第 " + (clock / 1000).toFixed(1) + " 秒，位置 " + Math.round(x) + "," + Math.round(y)) }
          else {
            // 冲起来以后，看它现在该在路线的哪一刻
            let m = 1e9, at = fc + ten5.shift; for (let k = 138800; k <= 140900; k += 40) { const v = pathAt(p, k), d = Math.hypot(v[0] + ten5.rx - x, v[1] + ten5.ry - y) + Math.abs(k - fc - ten5.shift) * 0.004; if (d < m) { m = d; at = k } }
            ten5.shift = clamp(ten5.shift + (at - fc - ten5.shift) * 0.6, 900)
          }
          if (quiet && Math.hypot(hit5.q.x - eye.x, hit5.q.y - eye.y) < 26 * NEAR) ten5.on = (ten5.on || 0) + Math.min(150, got - (ten5.at || got)); ten5.at = got
          sampleTen(ten5, x, y, got, fc)
          ten5.n++; ten5.miss = 0
        } else if (ten5.n && quiet && ++ten5.miss >= (ten5.hot >= TUNE.hot5 || ten5.on > TUNE.on5 ? TUNE.miss5 : 14)) { done10.add(5); say("第三架 ×10 没了，第 " + (clock / 1000).toFixed(1) + " 秒") }
        const m5 = await readMark(f, L)
        if (hit5 && quiet && m5[0] > 230 && Math.hypot(hit5.q.x - eye.x, hit5.q.y - eye.y) < 30 * NEAR) ten5.hot = (ten5.hot || 0) + 1
        { data.push([clock, Math.round(t - got), finger.x, finger.y, Math.round(cam.x), Math.round(cam.y), Math.round(TUNE.lag), eye.blur.toFixed(0), "|", hit5 ? Math.round((hit5.q.x - eye.x) / NEAR) + "," + Math.round((hit5.q.y - eye.y) / NEAR) + "," + ten5.n + ",级5" : "等" + near5.length, "|", m5.join(" ") + " " + Math.round(ring.charge * 1000), "|", near5.map(o => Math.round((o.q.x - eye.x) / NEAR) + "," + Math.round((o.q.y - eye.y) / NEAR) + (o.a.ten ? "X" : "")).join(" ")].join(" ")) }
        if (clock > 139300 && !pic5 && !hit5 && quiet && (done10.has(5) || clock > 141300)) { pic5 = 1; try { ults.push([Math.round(clock / 100) / 10, await f.cut([0, 0, L.w, L.h])]) } catch (e) { } }
        goal = null
        if (!done10.has(5) && (!ten5.seen || got - ten5.seen < 500)) {
          const w = predictTen(p, ten5, fc, Date.now() - got, TUNE.lag, TUNE.ease)
          await push(home + w[0], w[1])
        }
        sawAt = goalAt = got; continue
      }
      // 充能够了：第 137 秒那架充能机一打就满，这之前再打小船技能也不会更早好，先啃 Boss；到点去打充能机
      if (TUNE.boss && !ulted && !readyAt && !spray && ring.on && !doubt && ring.charge >= TUNE.enough9 && clock < TUNE.bolt9 - 1500 && clock > TUNE.squadAt) { if (++lot === 4) say("充能够了，先打 Boss，第 " + (clock / 1000).toFixed(1) + " 秒") }
      const cardSoon = () => {
        if (!TUNE.card9 || !readyAt || ulted || spray || tries || exp9 === null || got - expAt > 2500 || exp9 < TUNE.card9 || clock > TUNE.cardTill || hold9 && clock - hold9 > TUNE.holdMax) return false
        if (!hold9) { hold9 = clock; say("经验 " + Math.round(exp9 * 100) + "%，先打出强化卡再放技能，第 " + (clock / 1000).toFixed(1) + " 秒") }
        held9 = clock - hold9
        return true
      }
      const spare9 = lot >= 4 && !ulted && !readyAt && !spray && clock < TUNE.bolt9
      if (lot >= 4 && !spare9 && !readyAt && !ulted && !spray) mark1 = null
      // Boss 阶段：照名单点名
      if (TUNE.boss && north !== null && (clock > TUNE.squadAt + 3200 || earlySquad || (clock > TUNE.squadAt + 500 && topSeenAt && got - topSeenAt < 400)) && (readyAt || spray || ulted || noFarm && !(clock > TUNE.bolt9 - 200 && !farmed9) || spare9) && (roster.some(b => b.live) || lookN < 3)) {
        if (!earlySquad) { earlySquad = true; say("开始点名，第 " + (clock / 1000).toFixed(1) + " 秒") }
        if (roster.some(b => b.live)) rosterAt = t
        if (spray) {
          if (firingNow(await f.pixels(cornerOf(L)))) { if (!sprayed) say("技能放出去了，第 " + tries + " 下"); if (!sprayed) boxFrom = t; sprayed = true; boxAt = t; tries = 0 }
          else if (!sprayed && t - shotAt > TUNE.retry) { say("没放出去，马上再按"); spray = 0 }
          else if (sprayed && t - boxAt > (TUNE.boss ? (gauge.end && t-spray>=gauge.end-150 ? 90 : 520) : 1200) && t - spray > (TUNE.boss ? 2500 : 5000)) { stopRoll(); spray = 0; from0 = t - began - paused; readyAt = 0; say("技能打完，还剩 " + roster.filter(b => b.live).length + " 个 Boss") }
        }
        if (sprayed && spray) ulted = true
        const burst4 = !!(sprayed && spray && t-spray<skill4 && !roll.firstEnd)
        if (burst4 && sampleGauge) {
          gauge.last=t-spray
          try { fitGauge(gauge,got-spray,gaugeRatio(await f.pixels(gaugeOf(L)))) } catch(e) {}
        }
        const u2 = L.u * L.u, blobs = []
        for (const a of await eagles(f, L)) { // 碎块拼回一个徽章
          const q = blobs.find(b => Math.abs(b.x - a.x) < 36 * L.u && Math.abs(b.y - a.y) < 26 * L.u)
          if (q) { q.x = (q.x * q.n + a.x * a.size) / (q.n + a.size); q.y = (q.y * q.n + a.y * a.size) / (q.n + a.size); q.n += a.size; q.l = Math.min(q.l, a.l); q.r = Math.max(q.r, a.r); q.t = Math.min(q.t, a.t); q.b = Math.max(q.b, a.b) } else blobs.push({ x: a.x, y: a.y, n: a.size, l: a.l, r: a.r, t: a.t, b: a.b })
        }
        // 正中上方那条金色得分横幅不算；别处一大片黄才是满屏闪光，那张不作数
        const banner = b => Math.abs(b.x - L.w / 2) < 260 * L.u && b.y < 310 * L.u, wash = !TUNE.local9 && blobs.some(b => b.n > 1500 * u2 && !banner(b))
        const glare = TUNE.local9 ? blobs.filter(b => b.n > 600 * u2).map(b => { const h = Math.sqrt(b.n) * 0.7; return { l: b.l === undefined ? b.x - h : b.l, r: b.r === undefined ? b.x + h : b.r, t: b.t === undefined ? b.y - h : b.t, b: b.b === undefined ? b.y + h : b.b } }) : []
        const covered = b => { const px = L.aim.x + Math.tan((b.x + home - eye.x) * TURN) * FOCAL * L.u - 110 * L.u, py = L.aim.y + (b.y - eye.y) / NEAR * L.u - 137 * L.u, e = 26 * L.u; return glare.some(g => px > g.l - e && px < g.r + e && py > g.t - e && py < g.b + e) }
        // 准心红度最快也最准：压着 Boss 是 300～700，打爆那一刻马上掉到 150 以下，闪光也挡不住
        const heat = await readMark(f, L); bossFrames++; bossWork += Date.now() - t
        const settled = mark1 && eye.blur < 12 && Math.hypot(home + mark1.x - eye.x, mark1.y - (TUNE.shy + (mark1.up2 || 0) + (mark1.up || 0) * TUNE.lift9) * NEAR - eye.y) < 24 * NEAR
        const pale = b => b.avg < TUNE.pale9 * (b.top || 1) || b.avg < 290
        const die = (b, how) => { if (TUNE.proof && b.aliveAt && got - b.aliveAt < 170) { b.heat = b.cool = b.cold = 0; saved9++; return } b.live = 0; b.dead = got; b.back = 0; b.sure = how ? 1 : b.sure; if (how) { kills++; say("Boss " + how + "，还剩 " + roster.filter(q => q.live).length + "，第 " + (clock / 1000).toFixed(1) + " 秒") } mark1 = null }
        if (!burst4 && (!spray || sprayed) && settled && (rosterOn || !TUNE.seen9)) {
          const b = mark1
          if (heat[0] >= TUNE.hot9) { if (!b.heat) b.hot0 = got; b.heat++; b.cool = 0; b.hotAt = got; b.avg = b.avg ? b.avg * 0.6 + heat[0] * 0.4 : heat[0]; b.top = Math.max(b.top || 0, b.avg); b.cold = 0; b.sum = (b.sum || 0) + Math.min(200, got - (b.prev || got)) }
          else if (b.up2 && got - (b.up2At || 0) < 700) { b.up2 = Math.max(0, b.up2 - (TUNE.lifts9 ? 6 : 99)); b.heat = b.cool = 0 }
          else if (b.heat >= 2) {
            b.cool++
            if (b.cool >= 2 || spray && b.heat > 3 && got - b.hot0 > 450 && heat[0] < TUNE.cold9) { (spray ? burn : slowBurn).push(b.sum); die(b, "打爆") }
          } else {
            b.cold = b.cold || got
            // 压上去一直不红：早就死了，或者位置记歪了。看不见徽章就划掉，看得见就上下挪一点再试
            if (TUNE.quick9 && b.miss >= TUNE.quick9 && got - b.cold > 60) die(b, "")
            else if (got - b.cold > TUNE.fake9) { if (b.dead || got - b.seen > 900) { b.never = b.ghost; b.ghost = 1; die(b, "") } else { b.cold = got; b.nudge = ((b.nudge || 0) + 1) % 3; if (!b.nudge) { b.skip = got + 2500; mark1 = null } } }
          }
          if (TUNE.lift9 && !(TUNE.bar9 && got - (b.barAt9 || 0) < 600) && heat[0] >= TUNE.hot9 && heat[1] > 6) {
            b.barTop = Math.max(b.barTop || 0, heat[1]); b.low = heat[1] < b.barTop - 6 ? (b.low || 0) + 1 : 0
            if (b.low >= 2 && (b.up || 0) < TUNE.liftN) { b.up = (b.up || 0) + 1; b.low = b.barTop = 0; b.heat = b.sum = 0; lifts++ }
          }
          b.prev = got
          // 照刚才几艘打多久算，路上的炮弹够打爆它了就先走，回头再看徽章还在不在
          const B = spray ? burn : slowBurn, H = spray ? TUNE.hop : TUNE.hopN
          if (mark1 === b && H && B.length >= (spray ? 1 : 2) && b.heat >= 3 && got - b.hotAt < 160 && b.sum > B.slice(-3).reduce((n, v) => Math.max(n, v), 0) - H && b.sum > 250 && !b.again) { b.left = got; b.miss = 0; b.back = 0; mark1 = null }
          // 保险：徽章好久没看见了还在红，那是后面的 B 级，别守了
          if (mark1 === b && b.live && b.heat && b.seen && got - Math.max(b.seen, b.hot0 || 0) > TUNE.stuck9) die(b, "没影了")
        } else if (mark1) mark1.prev = 0
        if (0 && quiet && wash && spray && mark1 && mark1.miss > 0 && Math.hypot(home + mark1.x - eye.x, mark1.y - eye.y) < 30 * NEAR * 3) {
          // 打爆时满屏闪光：刚才徽章已经不见了，现在又炸，就是它炸了，别等闪光过去
          if (++mark1.miss >= TUNE.gone2) { mark1.live = 0; mark1.back = 0; kills++; say("Boss 炸了，还剩 " + roster.filter(b => b.live).length + "，第 " + (clock / 1000).toFixed(1) + " 秒") }
        }
        const plaus = p => p.y > -150 && p.y < 25 && p.x - home > -660 && p.x - home < 520
        const alive0 = roster.some(b => b.live)
        if (quiet && !wash) {
          if (TUNE.refit) {
            const raw = blobs.filter(b => b.n > 130 * u2 && b.n < 1300 * u2 && !banner(b)).map(b => place({ x: b.x + 110 * L.u, y: b.y + 137 * L.u }, eye, L))
            const fits = raw.filter(p => roster.some(b => Math.abs(p.x - home - b.axis) < 24 && (b.y0 !== undefined ? Math.abs(p.y - b.y0) < 20 : p.y > -112 && p.y < 2))).length
            refitN = clock > 129000 && raw.length >= 2 && fits * 2 < raw.length ? refitN + 1 : 0
            if (refitN >= 3) {
              let dy = 0
              let best = null
              for (const p of raw) for (const b of roster) {
                const dx = p.x - home - b.axis; if (Math.abs(dx) > TUNE.refit) continue
                const n = raw.filter(q => roster.some(o => Math.abs(q.x - home - o.axis - dx) < 11)).length
                if (!best || n > best[1] || n === best[1] && Math.abs(dx) < Math.abs(best[0])) best = [dx, n]
              }
              if (best) { const ys = []; for (const p of raw) for (const b of roster) if (Math.abs(p.x - home - best[0] - b.axis) < 12) ys.push(p.y - (b.y0 === undefined ? -55 : b.y0)); ys.sort((a, b) => a - b); dy = ys[ys.length >> 1] || 0 }
              if (best && best[1] >= 2 && best[1] >= raw.length * 0.6) {
                slide(-best[0], -dy); refits++; refitN = 0; strip = null; mark1 = null
                for (const p of raw) for (const b of roster) if (Math.abs(p.x - home - best[0] - b.axis) < 12) { b.live = 1; b.sure = b.never = b.miss = b.back = b.heat = b.cold = b.cool = b.sum = b.left = 0; b.x = b.axis; b.y = Math.max(-125, Math.min(-10, p.y - dy)); b.seen = got; b.fit = 1 }
                say("镜头账歪了，照徽章队形改回来 " + Math.round(best[0]) + "," + Math.round(dy) + "，第 " + (clock / 1000).toFixed(1) + " 秒")
              }
            }
          }
          const spots = blobs.filter(b => b.n > 130 * u2 && b.n < 1300 * u2).map(b => ({ ...place({ x: b.x + 110 * L.u, y: b.y + 137 * L.u }, eye, L), n: b.n, px: b.x, py: b.y })).filter(p => !TUNE.seen9 || plaus(p))
          if (spots.length > 1) rosterOn = rosterOn || got
          const onScreen = b => { const px = L.aim.x + Math.tan((b.x + home - eye.x) * TURN) * FOCAL * L.u - 110 * L.u, py = L.aim.y + (b.y - eye.y) / NEAR * L.u - 137 * L.u; return px > 70 * L.u && px < L.w - 70 * L.u && py > 50 * L.u && py < L.h * 0.55 }
          // 先看整体偏了多少（准心高度的账会有误差），再一个个对号
          const off = []
          for (const b of roster) if (b.live) { let m = 90, v = null; for (const p of spots) { const dx = p.x - home - b.x, dy = p.y - b.y; if (Math.abs(dx) < 24 && Math.abs(dy) < 100 && Math.hypot(dx, dy * 0.6) < m) { m = Math.hypot(dx, dy * 0.6); v = [dx, dy] } } if (v) off.push(v) }
          const mid = k => { const v = off.map(o => o[k]).sort((a, b) => a - b); return v.length > 1 ? v[v.length >> 1] : 0 }, ox0 = mid(0), oy0 = mid(1)
          // 同时看见三个以上徽章都往一边偏：是镜头的账错了，照徽章改回来
          const many = !(burst4 && roll.slot && roll.slot.hot) && TUNE.fit9 && off.length >= 3 && roster.filter(b => b.fit).length >= 3 && Math.hypot(ox0, oy0) > TUNE.fit9 && (shiftN = shiftN + 1) >= 2, ox = many ? 0 : ox0, oy = many ? 0 : oy0
          if (Math.hypot(ox0, oy0) <= TUNE.fit9) shiftN = 0
          if (many) { shiftN = 0; slide(-ox0, -oy0); for (const p of spots) { p.x -= ox0; p.y -= oy0 } }
          // 有徽章对不上任何一格：多半是镜头的账歪了，这张不许判死
          const stray0 = TUNE.stray9 && spots.some(p => !roster.some(b => Math.hypot(p.x - home - b.x - ox, (p.y - b.y - oy) * 0.7) < 21))
          strayN = stray0 ? strayN + 1 : 0
          const stray = stray0 && strayN <= TUNE.stray9
          for (const b of roster) {
            let m = 21, v = null; for (const p of spots) { const d = Math.hypot(p.x - home - b.x - ox, (p.y - b.y - oy) * 0.7); if (d < m) { m = d; v = p } }
            // 判死了却又看见徽章：没死，重新点名
            if (TUNE.proof && !b.live && v && b.x > -900 && !stray && got - (b.dead || 0) > 500 && got - (b.proofAt || 0) > 60) {
              b.proofAt = got
              let q = null; try { q = layerOf(await squadBar(f, L, { x: v.px, y: v.py })) } catch (e) { }
              b.proofN = q && (q.n >= 4 || q.w >= 4) ? (b.proofN || 0) + 1 : 0
              if (b.proofN >= 2) { b.live = 1; b.sure = 0; b.never = 0; b.miss = b.back = b.proofN = 0; b.heat = b.sum = b.cold = b.cool = 0; b.left = 0; b.aliveAt = got; back9++; continue }
            }
            if (!b.live) { if (v && b.x > -900 && got - (b.dead || 0) > (alive0 ? 1500 : 700) && v.n > 150 * u2) { if (++b.back >= (alive0 && b.dead ? TUNE.back9 : TUNE.back0) && !(TUNE.eagle9 && (b.never || b.sure && alive0))) { b.live = 1; b.miss = 0; b.back = 0; b.heat = b.sum = b.cold = b.cool = 0; b.left = 0 } } else b.back = 0; continue }
            if (burst4 && b.review && b.visited) {
              const r=b.review, age=t-spray-r.elapsed
              if (age>1150) b.review=null
              else if (age>330 && !stray && !covered(b)) {
                if (v && v.n>150*u2 && Math.abs(v.x-home-b.axis)<18) {
                  if (++r.n>=3) {
                    roll.survivors++; b.recheck="仍在"
                    roll.floor=Math.max(roll.floor,Math.min(1010,r.dt+100))
                    b.review=null
                  }
                } else r.n=0
              }
            }
            if (v) { b.icon = { x: v.px, y: v.py, t: got }; b.now9 = { x: v.x - home, y: v.y, t: got }; if (b.left && got - b.left > TUNE.late9 && ++b.back >= 2) { b.left = 0; b.again = 1; b.sum = 0; b.back = 0 } b.miss = 0; b.seen = got; if (v.n > 150 * u2 && !(b === mark1 && b.heat)) { v.y = Math.max(-125, Math.min(-10, v.y)); const k = b.fit ? 0.4 : 1; b.x += (v.x - home - b.x) * k; if (burst4) b.x=b.axis+clamp(b.x-b.axis,15); b.y += (v.y - b.y) * k; b.fit = 1; if (!refits && clock < 158000) b.y0 = b.y0 === undefined ? v.y : b.y0 * 0.8 + v.y * 0.2 } else if (!(b === mark1 && b.heat)) { b.x += ox * 0.4; b.y += oy * 0.4 } }
            else if (!stray && onScreen({ x: b.x + ox, y: b.y + oy }) && !covered({ x: b.x + ox, y: b.y + oy })) { b.miss++
              if (burst4 && (!b.visited || b===mark1 || !b.seen || !b.heat || b.miss<8 || got-b.seen<410 || got-(b.left||0)<300)) continue
              if (b.miss >= (TUNE.proof && b.seen && got - b.seen < 420 ? 99 : b === mark1 ? got - (b.hotAt || 0) < 200 && !pale(b) ? TUNE.miss9 : TUNE.miss8 : b.left ? 3 : 7)) { b.live = 0; b.dead = got; if (b.seen) { kills++; say("Boss 打掉，还剩 " + roster.filter(b => b.live).length + "，第 " + (clock / 1000).toFixed(1) + " 秒") } } }
          }
        }
        if (TUNE.bar9 && mark1 && mark1.live && mark1.icon && mark1.icon.t === got) {
          const b = mark1, inBurst = burst4 && roll.slot && roll.slot.b === b
          const on = inBurst ? eye.blur < 14 && Math.hypot(home + roll.slot.x - eye.x, roll.slot.y - eye.y) < 27 * NEAR : !burst4 && settled
          let q = null; try { q = layerOf(await squadBar(f, L, b.icon)) } catch (e) { }
          if (!strip || strip.b !== b || strip.burst !== inBurst || got - strip.t > 900) strip = { b, burst: inBurst, t: got, from: 0, moved: 0, done: 0, first: 0, tries: strip && strip.b === b ? strip.tries : 0, q: null }
          if (q && on) {
            const o = strip.q
            strip.t = got
            if (heat[0] >= TUNE.hot9 && !strip.from) strip.from = got
            if (o) {
              const d = o.c === q.c ? o.n - q.n : o.n + 39 - q.n
              if (d >= 2 && d < 60) { strip.done += d; strip.moved = got; strip.first = strip.first || got } else if (q.w >= 3) strip.moved = got
              strip.same = strip.moved === got ? 0 : (strip.same || 0) + 1
            }
            strip.q = q; b.barAt9 = got; b.aliveAt = got
            const under = strip.sub && heat[1] > 5 && heat[1] < 80 && strip.sub - heat[1] >= 3 && strip.sub - heat[1] < 40
            if (strip.moved === got) { strip.dent = 0; if (b.up2) b.upOk = b.up2 } else if (under) strip.dent = (strip.dent || 0) + 1
            if (heat[1] > 5 && heat[1] < 80) strip.sub = heat[1]
            const rate = strip.first && got - strip.first > 280 && strip.done > 18 ? strip.done / (got - strip.first + 150) : 0
            const more = roster.some(o => o !== b && o.live), fly = TUNE.flight + TUNE.lag + TUNE.ease - 110
            if (TUNE.soon9 && more && q.last && rate && got - strip.moved < 330 && heat[0] >= TUNE.hot9 && q.n <= rate * fly && !b.again) {
              early9++
              if (inBurst) { roll.slot.until = 0; roll.slot.soon = 1 } else { b.left = got; b.miss = 0; b.back = 0; mark1 = null }
            } else if (heat[0] >= TUNE.hot9 && strip.from && strip.same >= 5 && ((strip.moved ? got - strip.moved > TUNE.off10 : got - strip.from > TUNE.off10 + 180) || TUNE.lifts9 && strip.dent >= 2 && got - Math.max(strip.from, strip.moved) > 330)) {
              // 红了这么久 Boss 一点血没掉：打在 B 级身上，往上抬一点；抬了还不行先换一个
              wrong9++; strip.tries++; strip.from = got; strip.moved = strip.same = strip.dent = 0
              // 打着打着位置可能记歪了，先照眼前的徽章摆正
              if (TUNE.lifts9 && b.now9 && got - b.now9.t < 120 && !inBurst) { b.x += (b.now9.x - b.x) * 0.7; b.y += (Math.max(-125, Math.min(-10, b.now9.y)) - b.y) * 0.7 }
              if (strip.tries < (TUNE.lifts9 ? 4 : 3)) { b.up2 = strip.tries * (TUNE.lifts9 ? 12 : 10); b.up2At = got; if (inBurst) roll.slot.y -= 11 * NEAR }
              else if (!inBurst && more) { b.up2 = 0; b.skip = got + 2500; mark1 = null; strip = null }
            }
          }
        }
        if (TUNE.seen9 && !rosterOn) {
          // 还没亮徽章：停在最近一堆前面等；技能已经满了、或等太久就照格子直接打
          rosterWait = rosterWait || got
          if (got - rosterWait < TUNE.wait9 && !spray) { const C = [-481, -70, 343], x = C.reduce((m, x) => Math.abs(x + home - cam.x) < Math.abs(m + home - cam.x) ? x : m); sawTop = sawAt = goalAt = got; goal = null; await push(home + x, -55); continue }
          rosterOn = got
        }
        if (burst4) {
          const elapsed=Date.now()-spray
          if (!roll.active) {
            // 从已对准的一端出发，中间开大也先扫离它较近的一侧。只排除技能前有击破依据的格子。
            for (const b of roster) {
              if (!b.live && !b.sure && !(b.seen && b.heat>=2)) b.live=1
              b.visited=0; b.left=b.up=b.nudge=b.sum=b.heat=b.cold=b.cool=b.miss=b.prev=0
            }
            const list=roster.filter(b=>b.live)
            if (list.length) {
              const first=mark1 && mark1.live ? mark1 : list.reduce((l,r)=>Math.abs(l.x+home-cam.x)<Math.abs(r.x+home-cam.x)?l:r)
              const k=list.indexOf(first)
              // 保留三个分组内部的相邻顺序。中途施放时减少跨组来回。
              roll.queue=k*2<list.length ? list.slice(0,k+1).reverse().concat(list.slice(k+1)) : list.slice(k).concat(list.slice(0,k).reverse())
              roll.active=true; roll.size=list.length
              mark1=null; lookN=0; lookT=0
              say("开始定轴点名，首轮 "+list.length+" 艘，可用 "+Math.max(0,skill4-elapsed)+" 毫秒")
            }
          }
          let s=roll.slot
          if (s) {
            const b=s.b, dt=elapsed-s.start
            const centered=eye.blur<14 && Math.hypot(home+s.x-eye.x,s.y-eye.y)<27*NEAR && (!s.sentAt || got>=s.sentAt)
            if (centered && t-boxAt<165) {
              if (heat[0]>=TUNE.hot9) {
                if (!s.hot) s.arrive=dt
                if (++s.hot===2) roll.locks++
                s.cold=0; b.hotAt=got; b.heat=s.hot
              } else if (heat[0]<TUNE.cold9) s.cold++
              else s.cold=0
            }
            // 红准心由强转弱，或有过锁定且徽章连续消失。到时只转火，不把超时记为击破。
            const cold=centered && s.hot>=2 && s.cold>=2 && dt-s.arrive>=135
            const gone=centered && s.hot>=2 && s.cold>=1 && b.seen && b.miss>=3 && got-b.seen>110 && dt-s.arrive>=235
            const noLock=!s.hot && s.cold>=3 && b.miss>=4 && dt>Math.max(385,TUNE.lag+240)
            const alive9 = TUNE.proof && b.aliveAt && got - b.aliveAt < 170 && (cold || gone || noLock)
            if (alive9) { s.cold = 0; if (elapsed < s.until) saved9++ }
            if (!alive9 && (cold || gone || noLock) || elapsed>=s.until && (t-boxAt<165 || t-boxAt>340) && !(t-boxAt>50 && gauge.end && elapsed>=gauge.end-150)) {
              if (!alive9 && (cold || gone)) {
                b.live=0; b.dead=got; b.back=0; b.sure=1; kills++; roll.popped++
              } else {
                b.left=got; b.miss=b.back=0; b.again=1; roll.pending++
                if (s.hot>=2 && s.arrive<370 && dt>=440) b.review={elapsed,dt,n:0}
              }
              b.visited=1; if (b.live) b.recheck="待查"
              roll.detail.push((b.slot+1)+"/"+(s.hot?s.arrive:"-")+"/"+dt+"/"+(cold?"冷":gone?"消":noLock?"空":"查"))
              roll.slot=s=mark1=null
            } else if (!s.fixed && !s.hot && dt>Math.max(240,TUNE.lag+135) && quiet && b.fit && got-b.seen<110 &&
                       Math.hypot(b.x-s.x,b.y-TUNE.shy*NEAR-s.y)>8*NEAR) {
              // 仅在未锁上且看得清徽章时允许一次校正。避免因闪光或血条变化上下摇。
              s.x=b.axis+clamp(b.x-b.axis,15); s.y=b.y-TUNE.shy*NEAR
              s.fixed=true; roll.fixes++
            }
          }
          if (!s && roll.queue.length) {
            const leftN=roll.queue.length, b=roll.queue.shift()
            const remain=Math.max(0,(gauge.end || skill4)-100-elapsed)
            // 把转场、采样以及重新落指都算进每个槽。提前击破节省的时间平分给剩余目标。
            const slice=Math.min(1050,Math.max(350,roll.floor,remain/leftN-20))
            const row=roster.filter(q=>q.fit && got-q.seen<1200).map(q=>q.y).sort((a,b)=>a-b)
            const y=b.fit && got-b.seen<2200 ? b.y : row.length ? row[row.length>>1] : b.y
            s=roll.slot={b,x:b.axis+clamp(b.x-b.axis,15),y:y-TUNE.shy*NEAR,start:elapsed,until:elapsed+slice,hot:0,cold:0,arrive:0}
            b.miss=b.heat=0; roll.sent.push(b.slot+1)
          }
          if (s) {
            mark1=s.b; goal=null; lookT=0; topSeenAt=sawTop=sawAt=goalAt=got
            const dist=Math.hypot(home+s.x-cam.x,s.y-cam.y)
            if (dist>2.5) {
              await push(home+s.x,s.y)
              if (finger.h) s.sentAt=Date.now()
            } else if (t-finger.at>1500) await still()
            if (ults.length<4 && elapsed>[300,1500,4000,7500][ults.length] && elapsed-s.start<140) {
              try { ults.push([Math.round(clock/100)/10,await f.cut([0,0,L.w,L.h])]) } catch(e) { ults.push(null) }
            }
            data.push([clock,Math.round(t-got),finger.x,finger.y,Math.round(cam.x),Math.round(cam.y),Math.round(TUNE.lag),eye.blur.toFixed(0),"|",R1(s.x+home-eye.x)+","+R1(s.y-eye.y)+",9,级2","|",1,mark1.miss,roster.filter(b=>b.live).length,"|","准"+heat.join(","),"轴"+(mark1.slot+1),elapsed,Math.round(s.until-elapsed),"血"+(strip&&strip.q&&got-strip.t<80?strip.q.c+strip.q.n+(strip.q.w?"w"+strip.q.w:"")+(strip.q.last?"末":""):"-"),"经"+Math.round((exp9||0)*100)].join(" "))
            continue
          }
          roll.firstEnd=elapsed
          // 第一轮完成后，按最新的鹰徽和剩余时间复查。未复核的格子保留在名单中。
          for (const b of roster) if (b.live) {
            b.left=b.miss=b.heat=b.avg=b.sum=b.cold=b.cool=b.prev=b.up=b.nudge=0
            b.skip=got-b.seen<950 ? 0 : got+380
          }
          mark1=null
        }
        if (mark1 && !mark1.live) mark1 = null
        // 放技能前先对准离镜头较近的一端，保证开火后能沿横轴单向扫过。
        if (readyAt && !spray && !ulted && rosterOn && roster.some(b=>b.live)) {
          const alive=roster.filter(b=>b.live), lo=alive[0], hi=alive[alive.length-1]
          if (!mark1 || !mark1.startEdge) {
            mark1=Math.abs(lo.x+home-cam.x)<Math.abs(hi.x+home-cam.x) ? lo : hi
            mark1.startEdge=got; mark1.up=mark1.nudge=mark1.heat=mark1.cold=mark1.cool=mark1.prev=mark1.sum=0
          } else if (got-mark1.startEdge>650 && (!mark1.seen || got-mark1.seen>250)) {
            const known=alive.filter(b=>b.seen && got-b.seen<200).sort((a,b)=>Math.abs(a.x+home-cam.x)-Math.abs(b.x+home-cam.x))
            if (known.length) { mark1=known[0]; mark1.startEdge=got }
          }
        }
        if (!mark1) { const pile = x => x < -276 ? 0 : x < 214 ? 1 : 2; let m = 1e9; for (const b of roster) if (b.live) { const d = Math.hypot(b.x + home - cam.x, b.y - cam.y) + (pile(b.x) !== pile(cam.x - home) ? 300 : 0) + (b.skip > got ? 2000 : 0) + (b.left ? 5000 : 0); if (d < m) { m = d; mark1 = b } } if (mark1) { mark1.heat = mark1.cool = mark1.cold = mark1.prev = mark1.avg = mark1.top = mark1.barTop = mark1.low = 0; if (mark1.left) { mark1.left = 0; mark1.sum = 0 } } }
        // 名单划完了：三堆各看一眼，徽章还在的捡回来接着打
        if (!mark1 && !roster.some(b => b.live) && lookN < 3) {
          if (lookT && quiet) lookQ++
          if (!lookT || (got - lookT > TUNE.look9 && lookQ >= (TUNE.lookQ || 0)) || got - lookT > 1100) { lookQ = 0; const C = [-481, -70, 343], near = C.slice().sort((a, b) => Math.abs(a + home - cam.x) - Math.abs(b + home - cam.x)); if (!lookN) order = near[0] === -70 ? [-70, -481, 343] : [near[0], -70, -near[0] < 0 ? -481 : 343]; if (TUNE.sure9 && lookN % 3 === 0) { const n = c => roster.filter(b => !b.sure && Math.abs(b.x - c) < 140).length; order = C.slice().sort((a, b) => n(b) - n(a) || Math.abs(a + home - cam.x) - Math.abs(b + home - cam.x)) }
            const x = order[lookN % 3]; lookN++; lookT = t; await push(home + x, TUNE.lookUp ? again9 && relooks % 2 ? -190 : -90 : -55) }
          sawTop = sawAt = goalAt = got; goal = null; continue
        }
        if (mark1) {
          lookT = 0
          sawTop = sawAt = goalAt = topSeenAt = got; goal = null
          const d = await push(home + mark1.x, mark1.y - (TUNE.shy + (mark1.up2 || 0)) * NEAR + ([0, 14, -14][mark1.nudge || 0] - (mark1.up || 0) * TUNE.lift9) * NEAR)
          data.push([clock, Math.round(t - got), finger.x, finger.y, Math.round(cam.x), Math.round(cam.y), Math.round(TUNE.lag), eye.blur.toFixed(0), "|", R1(mark1.x + home - eye.x) + "," + R1(mark1.y - eye.y) + ",9,级2", "|", spray ? 1 : 0, mark1.miss, roster.filter(b => b.live).length, "|", "准" + heat.join(","), wash ? "闪" : "", "血" + (strip && strip.q && got - strip.t < 80 ? strip.q.c + strip.q.n + (strip.q.w ? "w" + strip.q.w : "") + (strip.q.last ? "末" : "") : "-"), "抬" + (mark1.up2 || 0), "经" + Math.round((exp9 || 0) * 100)].join(" "))
          if (sprayed && spray && ults.length < 4 && t - boxFrom > [300, 1500, 4000, 7500][ults.length]) try { ults.push([Math.round(clock / 100) / 10, await f.cut([0, 0, L.w, L.h])]) } catch (e) { ults.push(null) }
          if (readyAt && !ulted && !spray && !cardSoon() && quiet && settled && (clock < 136500 || done10.has(5) || clock >= 140700) && d < 12 && mark1.seen && got - mark1.seen < 200 && t - shotAt > (tries ? 0 : 900)) {
            await lift(); if (!tries) firstTry = Date.now(); tries++
            try { const h = await hold(Math.round(L.ring.x), Math.round(L.ring.y - 19 * L.u)); try { if (h.stay) await h.stay(130); else await sleep(0.13) } finally { await h.up() } } catch (e) { if (!/松开|按下去/.test(e.message)) throw e }
            shotAt = spray = Date.now(); sprayed = false; say("放技能打 Boss，第 " + Math.round(clock / 1000) + " 秒")
          }
          continue
        }
      }
      if (TUNE.proof && TUNE.boss && north !== null && spray && !roll.active && !roster.some(b => b.live)) {
        // 放技能时名单已经空了：多半是误判，全部重新点名
        for (const b of roster) { b.live = 1; b.sure = b.never = b.miss = b.back = b.heat = b.cold = b.cool = b.sum = b.left = 0 }
        lookN = 0; goal = null; rosterOn = rosterOn || got; say("名单空了又放了技能，重新点名")
      }
      if (TUNE.proof && (ulted || readyAt) && TUNE.boss && north !== null && !roster.some(b => b.live) && lookN >= 3 && got - again9 > 700) {
        const e = foes.filter(a => a.tops > 1 && !a.gone && got - a.t < 280 && a.n > 2)
        for (const a of e) { let b = null, m = 30; for (const o of roster) { const d = Math.abs(o.x - (a.x - home)); if (d < m) { m = d; b = o } } if (b) { b.live = 1; b.sure = b.never = b.miss = b.back = b.heat = b.cold = b.cool = b.sum = b.left = 0; b.x = a.x - home; b.y = Math.max(-125, Math.min(-10, a.y)); b.seen = got; back9++ } }
        if (e.length) { again9 = got; goal = null }
        else if (clock < LEN - 5000 && got - again9 > (TUNE.relook || 5000)) { again9 = got; relooks++; lookN = 0; lookT = 0 }
      }
      const bigOnes = eye => foes.filter(a => a.bigs > 2).map(a => ({ x: L.aim.x + (a.x - eye.x) / NEAR * L.u, y: L.aim.y + (a.y - eye.y) / NEAR * L.u }))
      if (fastBoss) seen = await enemies(f, L)
      const tops = topsDue(clock) && (clock > 100000 || !SCRIPT) && !focus ? markTops(f, L, seen) : null, tenNow = goldDue(clock) && !focus && (clock > 20000 || !SCRIPT) && (!spray || !SCRIPT || clock < 116000 || clock > 135000) && (rounds % 2 === 0 || clock > TUNE.late10)
      if (quiet) {
        // 看过几次的就少看，省时间留给刚出来的
        const known = new Map(seen.map(a => { const w = place(a, eye, L); let q = null, m = 25 * NEAR; for (const o of foes) { const d = Math.hypot(o.x - w.x, o.y - w.y); if (d < m) { m = d; q = o } } return [a, q ? (q.looked || 0) - (q === goal ? 1 : 0) : -2] }))
        const cycle = rushing && !goldDue(clock) && clock < 119000 ? 16 : 8
        const rest = Promise.all([tops, markAll(f, L, focus ? [] : seen.filter(a => known.get(a) < (cycle === 16 ? 2 : 4) || rounds % cycle === 0), clock, a => known.get(a))])
        if (tenNow) await markTen(f, L, seen, bigOnes(eye), rest)
        await rest
      } else {
        if (tenNow && eye.blur < 45 && foes.some(a => a.tens)) await markTen(f, L, seen, bigOnes(eye), tops)
        await tops
      }
      // 大转向还没转完：这张里新冒出来的敌人位置都不准，只认原来就记得的
      const leap = TUNE.swim && cam.steps.some(s => Math.hypot(s.x, s.y) > 120 && got - s.t > -20 && got - s.t < TUNE.lag + (TUNE.swimV ? 15 : TUNE.ease + TUNE.swimB)) || TUNE.swimV > 0 && eye.blur > TUNE.swimV && cam.steps.some(s => Math.hypot(s.x, s.y) > 120)
      let now = seen.map(a => ({ ...place(a, eye, L), big: a.big, top: a.top, ten: a.ten, bolt: a.bolt, shortBar: a.shortBar, pair: a.pair }))
      // 第 4 关敌人只在固定范围里。更左边那些「敌人」是自己船身的纹理，认都不要认，不然会记住它们来回甩
      if (TUNE.boss && north !== null) now = now.filter(a => a.x - home > -640 && a.x - home < 720 && a.y < (a.x < home ? 135 : 320) || a.ten || a.bolt)
      const paired = a => a.pairedAt && got-a.pairedAt < 1350
      const raw9 = now.map(a => ({ x: a.x, y: a.y }))
      if (leap) now = now.filter(a => TUNE.fly9 && prevNow.some(b => Math.hypot(a.x - b.x, a.y - b.y) < TUNE.fly9) || foes.some(b => b.n > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 45) || memo.some(b => Math.hypot(a.x - b.x, a.y - b.y) < 30))
      prevNow = raw9
      const R = v => Math.round(v / NEAR)
      if (SCRIPT && north !== null) for (const a of now) if (a.ten || a.bolt) {
        const ok = PATHS.some((p, i) => clock > p[0][0] * 100 - 600 && clock < p[p.length - 1][0] * 100 + 2500 && onPath(p, clock, a.x - home, a.y) < (i === 5 ? 130 : TUNE.trust))
        if (!ok) a.ten = a.bolt = false
      }
      // 到点了又正好在 ×10 的路线上，那就是它，不用等认出标志
      if (quiet && north !== null && !(TUNE.boss && now.some(a=>a.ten))) for (const i of SURE10) if (!done10.has(i) && clock > PATHS[i][0][0] * 100 - 300 && clock < PATHS[i][PATHS[i].length - 1][0] * 100 + 300) {
        let b = null, m = i === 5 ? 60 : TUNE.near; for (const a of now) { const d = a.big ? 1e9 : onPath(PATHS[i], clock, a.x - home, a.y); if (d < m) { m = d; b = a } }
        if (b) { b.ten = true; if (b.big === undefined) b.big = false }
      }
      if (quiet && now.length) { snaps.push({ t: got, a: now.map(a => ({ x: a.x, y: a.y })) }); while (got - snaps[0].t > 2500) snaps.shift() }

      // 开场手势有时被开场动画吞掉。首个大推之后若同一红标仍在原像素处，先核实方向。
      if (TUNE.boss && clock<16000 && big && quiet && got-big.t>TUNE.lag+TUNE.ease*2.8 && got-big.t<550 && !fix) {
        const hits=(dx,dy)=>big.seen.filter(a=>raw9.some(b=>Math.hypot(a.x+dx-b.x,a.y+dy-b.y)<34*NEAR)).length
        if (Math.abs(big.x)>48 && hits(big.x,big.y)>hits(0,0)*2) {
          if (!big.probe) {big.probe=got; check=true; continue}
          if (got-big.probe<230 && !big.checked) {
            if (wrong===null || Math.abs(wrong+big.x)>25) { check=true; continue }
            big.checked=true
          }
          if (wrong!==null && Math.abs(wrong+big.x)<25 && Math.abs(big.x)>48) {
            const bx=big.x, by=big.y
            slide(-bx,-by); wrong=null; check=false; cam.trail=[]; fixes++
            reset(); memo=[]; prevNow=[]; lock4.stuck++
            if (lock4.stuck===1) { await lift(); again++ }
            say("开局滑动未生效，回到罗盘位置重瞄")
            continue
          }
        }
      }
      // 大推以后画面该到位了，敌人却还在原来的地方：这次按下游戏没认
      if (big && got - big.t > 280) {
        const hits = (dx, dy) => big.seen.filter(a => now.some(b => Math.hypot(a.x + dx - b.x, a.y + dy - b.y) < 30 * NEAR)).length
        const moved = hits(0, 0), stuck = hits(big.x, big.y)
        if (stuck > 0 && stuck > moved * 2) {
          check = true
        }
        big = null
      }
      listen(foes, seen, got, L)
      const before = foes
      foes = carry(foes, now, got, eye.blur)
      steady(foes); sort(foes)
      if (SCRIPT && clock > 138300 && clock < 141300) for (const a of foes) if (a.tens === 1) a.tens = 2
      // 转走以后看不见的敌人先记着，回头没人打了再去找它们；镜头对着那边却没有，就忘掉
      const sees = (x, y) => Math.abs(x - eye.x) < 330 && y - eye.y > -120 && y - eye.y < 150
      for (const a of before) if (a.n > 2 && !a.wild && !foes.includes(a) && !sees(a.x, a.y) && !(TUNE.grave && graves.some(g => got - g.t < TUNE.graveT && Math.hypot(g.x - a.x, g.y - a.y) < 45 * NEAR * 2))) memo.push({ x: a.x, y: a.y, vx: a.vx, vy: a.vy, t: a.t, top: a.tops > 1, big: a.bigs > 1 })
      const where = a => { const w = Math.min(got - a.t, 2500); return { x: a.x + clamp(a.vx * w, 150), y: a.y + clamp(a.vy * w, 120) } }
      memo = memo.filter(a => { const p = where(a); return got - a.t < (TUNE.boss && !a.big ? 60000 : a.top ? 12000 : 9000) && !foes.some(b => Math.hypot(b.x - p.x, b.y - p.y) < 40) && !(quiet && sees(p.x, p.y)) })
      // 出怪时间表：谁在第几毫秒、哪个位置出现，什么级别，什么时候没了，准心压了它多久
      for (const a of foes) if (!a.born) a.born = [clock, Math.round(a.x), Math.round(a.y)]
      for (const a of before) if (a.n > 5 && !foes.includes(a)) list.push([...a.born, rank(a), clock - Math.round(t - a.t), Math.round(a.x), Math.round(a.y), Math.round(a.vx * 1e4), Math.round(a.vy * 1e4), Math.round(a.hit || 0)].join(" "))
      // 第一次看清的特殊标志留一张小图，打完存，用来核对每条路线到底是哪种
      for (const a of foes) if (quiet && !a.kept && (a.tens > 1 || a.bolts > 1) && got - a.t < 40 && marks.length < 14) { a.kept = 1; const x = L.aim.x + (a.x - eye.x) / NEAR * L.u, y = L.aim.y + (a.y - eye.y) / NEAR * L.u - 40 * L.u, h = 60 * L.u; say((a.tens > 1 ? "十倍" : "充能") + " 第 " + (clock / 1000).toFixed(1) + " 秒，位置 " + Math.round(a.x - home) + "," + Math.round(a.y)); if (x > h && y > h && x < L.w - h && y < L.h - h) try { marks.push([a.tens > 1 ? "十倍" : "充能", Math.round(clock / 1000), await f.cut([x - h, y - h, x + h, y + h].map(Math.round))]) } catch (e) { } }
      for (const a of foes) if (!a.told && a.tens > 1) { a.told = 1; say("×10 出来了，第 " + (clock / 1000).toFixed(1) + " 秒，位置 " + Math.round(a.x) + "," + Math.round(a.y)) }
      // ×10 该出来的时候留几张整图，打完再存，漏了能查原因
      if (shots.length < SHOTS.length && clock > SHOTS[shots.length] * 1000) try { shots.push([Math.round(clock / 1000), await f.cut([0, 0, L.w, L.h])]) } catch (e) { shots.push(null) }
      bans = bans.filter(b => t < b.till)
      // 提前走掉的那些，过一会儿回头看：不见了就是死了，下次再早一点；还在就是走早了，下次多压一会儿
      gone4 = gone4.filter(a => {
        const w = got - a.t
        if (a.sprint) {
          if (w < 680) return true
          if (w > 1850) return false
          if (!quiet || !sees(a.x,a.y) || !now.length) return true
          const live = foes.find(o => easyPending(o, a, got))
          if (live) {
            live.owed = got; live.lockAt = 0; live.dropAt = 0; pace4.retry++; pace4.extra = Math.min(165, pace4.extra + 48)
            bans = bans.filter(o => Math.hypot(o.x-a.x,o.y-a.y) > 10)
          } else if (w < 860) return true
          else { kills++; pace4.saved++; pace4.extra = Math.max(0, pace4.extra - 5) }
          return false
        }
        if (w < 1450) return true
        const x = a.x + a.vx * w, y = a.y + a.vy * w
        if (w < 2600 && (!quiet || !sees(x, y))) return true
        if (w >= 2600) return false
        const q = LEARN(a.k), alive = foes.some(b => b.n > 3 && got - b.t < 120 && Math.hypot(b.x - x, b.y - y) < 40 * NEAR)
        if (alive) {
          q.bad++; q.shy = Math.min(250, (q.shy || 0) + 45); if (a.hold) q.hold = Math.min(Math.max(q.hold, a.hold) * TUNE.more, q.dur || 1e9); kills--
          const b = foes.find(b => b.n > 3 && Math.hypot(b.x - x, b.y - y) < 40 * NEAR); b.bar = 20; b.owed = got; bans = bans.filter(c => Math.hypot(c.x - b.x, c.y - b.y) > 45 * NEAR)
        } else { q.ok++; q.shy = Math.max(0, (q.shy || 0) - 6); if (a.hold && q.hold >= a.hold * 0.9) q.hold = Math.max(TUNE.floor, q.hold * TUNE.less) }
        return false
      })
      // 准心现在离它多远；要让准心压住它，镜头该去哪
      const from = a => Math.hypot(a.x - eye.x, a.y - eye.y) / NEAR
      const flying = a => Math.hypot(a.vx, a.vy) / NEAR > 0.05
      if (blind && quiet) {
        const ys = foes.filter(a => a.n > 1 && got - a.t < 60).map(a => a.y).sort((a, b) => a - b)
        if (ys.length) { { const y = ys[ys.length >> 1], old = y - swept; slide(0, old > (clock < 47000 ? -400 : TUNE.ceil) && old < 130 ? -swept : -y) } swept = 0; say("上下找回来了，扫了 " + blind + " 下"); blind = 0; tilts++ }
      }
      // B 级大船总在同一个高度排队，拿它们校正上下
      if (SCRIPT && quiet && rounds % (TUNE.boss && clock > TUNE.squadAt ? 2 : 4) === 0) {
        const row = foes.filter(a => (a.bigs > 2 || TUNE.boss && a.tops > 1) && a.n > 3 && got - a.t < 60 && Math.hypot(a.vx, a.vy) / NEAR < 0.03).map(a => a.y).sort((a, b) => a - b)
        const many = row.length >= 3
        if (rushing && clock < TUNE.squadAt && row.length >= 2 && row[row.length-1] - row[0] < 28) {
          const median = row[row.length >> 1]
          if (Math.abs(median + 35) <= 55) pace4.base = pace4.base * 0.72 + (median + 5) * 0.28
        }
        if (row.length && (many || clock > 44000) && row[row.length - 1] - row[0] < 45) {
          const e = (TUNE.boss ? clock < TUNE.squadAt ? -35 : -50 : clock < 100000 ? -30 : clock < 128000 ? -38 : -62) - row[row.length >> 1]
          if (Math.abs(e) < (many ? TUNE.tilt : TUNE.tilt1)) tilt = null
          else if (tilt !== null && Math.abs(tilt - e) < 20 && !(TUNE.tilt9 && Math.abs(e) > 60 && ++tiltN < 3)) { tiltN = 0; slide(0, e); tilt = null; tilts++; say("上下歪了，按大船改回来 " + Math.round(e)) }
          else { if (tilt === null || Math.abs(tilt - e) >= 20) tiltN = 0; tilt = e }
        }
      }
      if (goal && !anchored(goal) && got - goal.t < 40 && flying(goal) && eye.blur < 30 && from(goal) < 90) {
        const dt = Math.min(150, got - (goal.at || got)), c = 45 * NEAR
        goal.ix = clamp((goal.ix || 0) * Math.exp(-dt / 1500) + (goal.x - eye.x) * dt / TUNE.chase, c); goal.iy = clamp((goal.iy || 0) * Math.exp(-dt / 1500) + (goal.y - eye.y) * dt / TUNE.chase, c)
      }
      if (goal) goal.at = got
      const want = a => {
        if (anchored(a)) {
          // 只对同一固定目标的近邻样本求均值。新目标无历史时直接用本帧；相邻两标不取平均。
          if (!paired(a) && a.path.length>=3) {
            let x=0,y=0,n=0
            for (const [at,px,py] of a.path) if (got-at<420 && Math.hypot(a.x-px,a.y-py)<38*NEAR) { x+=px; y+=py; n++ }
            if (n>=3) return {x:x/n,y:y/n}
          }
          return {x:a.x,y:a.y}
        }
        const w = Math.min(t - a.t, 220) + TUNE.lag + TUNE.ease + TUNE.lead + (from(a) > 80 ? TUNE.far : 0); const go = flying(a); let x = (go && TUNE.raw ? a.rx : a.vx) * w, y = (go && TUNE.raw ? a.ry : a.vy) * w; const cap = (a.n < 7 ? TUNE.capNew : TUNE.cap) * NEAR, k = Math.min(1, cap / Math.max(1e-6, Math.hypot(x, y))); let lift = 0; if (TUNE.boss && a.tops > 1 && !go) for (const b of foes) if (b !== a && b.tops < 2 && Math.abs(b.x - a.x) < 25 * NEAR && Math.abs(b.y - a.y) < 50 * NEAR) lift = b.y >= a.y ? -TUNE.shy * NEAR : TUNE.shy * NEAR; return { x: a.x + x * k + (go ? a.ix || 0 : 0), y: a.y + y * k + (go ? a.iy || 0 : 0) + lift } }

      // 准心下面的血条
      const mark = await readMark(f, L)
      // 追中队和 ×10：一直追却老是压不住，就先打别的，过几秒再说
      if (goal && rank(goal) < 3 && !(TUNE.boss && goal.tops > 1) && !(spray && t - spray < (TUNE.boss ? skill4 : 11300)) && goal.n > 3) {
        const dt = Math.min(200, got - (goal.runAt || got)); goal.runAt = got; goal.run = (goal.run || 0) + dt; goal.on = (goal.on === undefined ? 0.5 : goal.on) * Math.exp(-dt / 700) + (mark[0] > 230 ? 1 - Math.exp(-dt / 700) : 0)
        if (goal.run > (goal.tens > 1 ? TUNE.run10 : TUNE.run) && goal.on < TUNE.hold1) { goal.tired = got + 4000; goal.run = 0; goal.on = 0.5; giveups++; goal = null }
      }
      if (goal && mark[0] > 230 && (!rushing || from(goal) < 40)) goal.hit = (goal.hit || 0) + Math.min(200, got - (goal.seenAt || got))
      if (goal) goal.seenAt = got
      if (!told || t - prevBeat > 1000) { told = t; beats = spent = 0 }
      prevBeat = t
      looks++; beats++; spent += Date.now() - t; if (mark[0] > 150) red++
      if (spray) {
        if (firingNow(await f.pixels(cornerOf(L)))) { if (!sprayed) say("技能放出去了，第 " + tries + " 下"); if (!sprayed) boxFrom = t; sprayed = true; boxAt = t; tries = 0 }
        // 中队出场有动画，点第一下常常只是把动画点掉。没看到红角框就马上再按
        else if (!sprayed && t - shotAt > TUNE.retry) { say("没放出去，马上再按"); spray = 0 }
        else if (sprayed && t - boxAt > (TUNE.boss ? (gauge.end && t-spray>=gauge.end-150 ? 90 : 520) : 1200) && t - spray > (TUNE.boss ? 2500 : 5000)) { stopRoll(); spray = 0; from0 = t - began - paused; readyAt = 0; say("技能打完") }
      }
      for (const a of foes) if (heavy(a) && a.n > 5 && got - a.t < 60 && !whales.some(w => Math.hypot(w.x - a.x, w.y - a.y) < 25)) whales.push({ x: a.x, y: a.y })
      const dust = a => banned(a) || graves.some(g => { const w = got - g.t, d = Math.hypot(a.x - g.x, a.y - g.y); return w < TUNE.dustT && (d < 12 || d < TUNE.bits * NEAR && a.born && a.born[0] > clock - w - 60) })
      const banned = a => bans.some(b => Math.hypot(a.x - b.x, a.y - b.y) < (paired(a) ? 8 : b.wide || 32) * NEAR)
      // ×10 每局差不多在这几段时间出来，这时候优先打中间的，两边都看得见
      if (goal && goal.tens > 1 && (goal.hit || 0) > 250) { const i = PATHS.findIndex((p, i) => !done10.has(i) && clock > p[0][0] * 100 - 1500 && clock < p[p.length - 1][0] * 100 + 1500); if (i >= 0) hit10 = i }
      else if (hit10 >= 0 && !(goal && goal.tens > 1)) { done10.add(hit10); hit10 = -1 }
      if (TUNE.boss && goal && goal.bolts > 1 && goal.lit && clock > 136500) gotBolt = 1
      const chase = TUNE.chase9 && TUNE.boss && !gotBolt && !readyAt && !ulted && !spray && clock > 138300 && (done10.has(5) || clock > 140700) && clock < (foes.some(a => a.bolts > 1 && got - a.t < 400) ? 158500 : 145500)
      const due10 = TUNE.wait10 ? TENS.find(([a, b], i) => (!(spray && t - spray < (TUNE.boss ? skill4 : 11300)) || TUNE.boss && !BOLTS.includes(i)) && clock > a - (i === 5 ? 1300 : TUNE.lead10) && (clock < b || chase && i === 4) && !done10.has(i) && !(BOLTS.includes(i) && (readyAt || TUNE.freeBolt && boostSeen.has(i)))) : null, wait10 = due10 ? [due10[0], due10[1], ...pathAt(due10[2], clock + 150)] : null, mid = home + (wait10 ? wait10[2] : 0)
      if (TUNE.boss) {
        if (foes.some(a => a.tops > 1 && got - a.t < 150)) topSeenAt = got
        if (sprayed && spray && clock > TUNE.squadAt) ulted = true
        if (clock > TUNE.squadAt && !ulted && !readyAt && (clock > LEN - 13000 || clock > TUNE.squadAt + 7000 && goalAt && got - goalAt > 3500)) noFarm = noFarm || !farmed9 || clock > 146000
        // 没小船可打先去磨 Boss，可充能机快来了、技能又没满，就回来接着充能，不然整局放不出技能
        if (noFarm && !farmed9 && clock > TUNE.bolt9 - 200 && !ulted && !readyAt && !spray) { noFarm = false; farmed9 = true; goalAt = got; mark1 = null }
        farm = clock > TUNE.squadAt && !ulted && !readyAt && !spray && !noFarm
      }
      const bossOn = TUNE.boss && (ulted || noFarm) && topSeenAt && got - topSeenAt < TUNE.bossGone
      const allowed = a => !TUNE.boss || clock < TUNE.squadAt && clock > 9800 || a.tens > 1 || a.hunt || clock > TUNE.squadAt && (a.tops > 1 ? !farm : !bossOn)
      const pile = x => x - home < -276 ? 0 : x - home < 214 ? 1 : 2
      if (TUNE.row9 && TUNE.boss && clock > TUNE.squadAt) { const v = foes.filter(a => heavy(a) && a.n > 3 && got - a.t < 60).map(a => a.y).sort((a, b) => a - b); if (v.length > 1) rowB = v[v.length >> 1] }
      const bossRow = a => TUNE.row9 && TUNE.boss && clock > TUNE.squadAt && a.tens < 2 && !(a.bolts > 1) && !(a.tops > 1) && a.y < rowB + 18 && a.y > rowB - 60 && roster.some(b => Math.abs(b.x + home - a.x) < 16)
      const fit = a => !bossRow(a) && !(TUNE.noB && (heavy(a) || TUNE.boss && !a.looked && a.y < -14 && a.y > -80 && a.tens < 2 && !(a.tops > 1))) && !(a.tired > got && !(spray && t - spray < (TUNE.boss ? skill4 : 11300))) && got - a.t < (a.tens > 1 && !(TUNE.lit10 && a.lit) ? 800 : 200) && !(TUNE.dust9 && a.tens < 2 && !(a.tops > 1) ? dust(a) : banned(a)) && a.y >= -TUNE.top - 5 && a.y < TUNE.low && Math.abs(a.x - home) < (rank(a) < 3 ? TUNE.side : TUNE.flank) && (!wait10 || a.tens > 1 || a.tops > 1 && !TUNE.boss || Math.abs(a.x - mid) < TUNE.near10 && Math.abs(a.y - wait10[3]) < 130) && !(a.n < 2 && a.y > 90 && !TUNE.boss) && allowed(a)
      const drop = (ms, wide) => {
        if (anchored(goal) && (paired(goal) || foes.some(b=>b!==goal && !b.gone && b.n>1 && Math.hypot(b.x-goal.x,b.y-goal.y)<40*NEAR))) {
          wide=8; ms=Math.min(ms,420)
        }
        graves.push({ x: goal.x, y: goal.y, t: got }); if (graves.length > 24) graves.shift(); blown.push({ x: goal.x, y: goal.y, t: got }); if (blown.length > 6) blown.shift(); bans.push({ x: goal.x, y: goal.y, till: t + ms, wide }); goal = null }
      const shaky = a => !(paired(a) && !a.gone) && a.n < 4 && blown.some(b => got - b.t < 1100 && Math.hypot(a.x - b.x, a.y - b.y) < TUNE.bits * NEAR)
      const crowd = a => foes.reduce((n, b) => n + (got - b.t < 300 ? Math.max(0, 1 - Math.hypot(a.x - b.x, a.y - b.y) / NEAR / 260) : 0), 0)
      const storm = spray && (sprayed || t - shotAt < 500) && t - spray < (TUNE.boss ? skill4 : 11300)
      const sliding4 = goal && anchored(goal) && goal.sent && got-goal.sent < TUNE.lag+3*TUNE.ease+32
      if (goal && !sliding4 && (!foes.includes(goal) || (goal.gone > TUNE.miss && quiet))) {
        if (anchored(goal)) {
          // 红准心会挡住正中的三角，仍在掉血时保持锁定。未命中丢失不计击破，也不封旁边的位置。
          if (quiet && from(goal)<35 && (goal.lit || goal.drops) && mark[0]<100) { kills++; drop(1000) }
          else if (!(mark[0]>210 && from(goal)<30 && got-goal.t<(TUNE.corpse && calm9 && !paired(goal) && foes.some(a => a!==goal && !a.gone && got-a.t<90 && !heavy(a)) ? TUNE.corpse : 1050))) { lock4.lost++; goal=null }
        } else if (foes.includes(goal) && (from(goal) < 45 || goal.lit) && mark[0] < 100) { kills++; drop(1500) }
        else if (!(foes.includes(goal) && goal.tens > 1 && !storm)) { graves.push({ x: goal.x, y: goal.y, t: got }); goal = null; kills++ }
      }
      // 每打掉一个涨多少充能，边打边量（三倍充能那种一下跳很多的不算进去）
      if (began && !spray && ring.on && !readyAt && ring.charge < 0.87) {
        if (ring.charge < fill.c - 0.2) { fill.c = fill.c0 = ring.charge; fill.k0 = kills }
        if (ring.charge - fill.c > 0.09) fill.c0 += ring.charge - fill.c
        fill.c = ring.charge
        if (kills - fill.k0 > 9) fill.per = clamp2((fill.c - fill.c0) / (kills - fill.k0), 0.004, 0.04)
      }
      // Boss 在场而技能没好：剩下的时间够再充满一次并打完，就先扫小怪充能，不够就直接打 Boss
      if (TUNE.boss) {
        // 技能已经满了，再打小怪充能就浪费了：先啃 B 级，小怪留到第一次技能放完再打
        thrift = TUNE.thrift && !!readyAt && !spray && clock > TUNE.thrift && clock < TUNE.squadAt + 3000
        const need = (1 - ring.charge) / fill.per * TUNE.each, small = foes.filter(a => got - a.t < 300 && a.tops < 2 && a.bigs < 2).length
      }
      for (const a of foes) a.hunt = TUNE.hunt && a.bolts > 1 && !readyAt && !spray
      const mopUp = TUNE.boss && !storm && !wait10 && !bossOn && lookN >= 3 && !roster.some(b => b.live) && clock > 141900
      if (goal && TUNE.noB && heavy(goal) && !(mopUp && goal.reserve)) goal = null
      if (goal && goal.reserve && !heavy(goal)) goal.reserve = false
      if (goal && goal.reserve && (!mopUp || got - goal.t > 140 || foes.some(a => a !== goal && !a.wild && !shaky(a) && fit(a)))) goal = null
      const easy = a => rank(a) === 3 && !heavy(a) && !a.wild && !a.gone && a.n >= 2 && !shaky(a) && got - a.t < 125
      const rushCost = a => quickCost(a,got,pace4.base,from(a),pile(a.x) === pile(eye.x), clock >= 95000)
      if (rushing && goal && rank(goal) === 3 && foes.some(a => a !== goal && rank(a) === 1 && !a.gone && !a.wild && !shaky(a) && fit(a))) goal = null
      const others = goal ? foes.filter(a => a !== goal && a.n > 1 && fit(a)) : []
      if (goal && from(goal) < 45 && !storm && (!anchored(goal) || (eye.blur<15 && (!goal.sent || got-goal.sent>TUNE.lag || from(goal)<12)))) {
        if (anchored(goal) && goal.lit && quiet && from(goal)<18 && goal.dropAt && goal.bar>0 && goal.bar<=32 && mark[0]>230 && mark[1]>=goal.bar+30) {
          // 同一个点连续两帧恢复高血量，清掉上一艘的预判，继续压住。单帧跳数不算击杀。
          if (++goal.rebound<2) continue
          goal.drops=goal.dropAt=goal.step=goal.out=goal.weakReads=goal.hit=goal.rebound=0
          goal.lockAt=goal.since=got; goal.bar=mark[1]; lock4.renew++
        } else goal.rebound=0
        const had = goal.bar || 0, hot = mark[0], close = from(goal) < 18
        const bar = rushing && rank(goal) === 3 && goal.weakReads >= 2 && got === goal.weakAt && close && mark[1] > goal.weakBar + 12 ? goal.weakBar : mark[1]
        const k = kind(goal)
        const sprint = rushing && rank(goal) === 3 && !heavy(goal) && !wait10
        if (sprint && hot > 230 && !goal.lockAt) goal.lockAt = got
        const canSwitch = sprint && others.some(a => easy(a) || rank(a) === 1)
        const leaveFast = canSwitch && !paired(goal) && quiet && (from(goal)<23 || anchored(goal) && from(goal)<32 && from(want(goal))<21) && rushRelease(goal, bar, mark[2], got, hot, TUNE.lag, pace4.extra) && !twin9(goal, bar)
        if (hot > 230 && !goal.full) goal.full = bar + mark[2] > 60 && bar > 68 ? 1 : -1
        // 刚才还压得红红的，准心没挪却连着两次不红：死了，不管血条位置上还剩什么
        if (hot > 230) { goal.lit = 1; goal.out = 0; goal.peak = Math.max(goal.peak || 0, hot) } else if (goal.lit && hot < Math.min(TUNE.boss && clock > 124000 ? TUNE.glowLate : TUNE.glow, goal.peak * 0.45) && close && quiet) goal.out = (goal.out || 0) + 1
        // 刚才还在掉血，现在准心不红、血条也没了：打死了，三角只是残影，马上换人
        if (rank(goal) === 2) { if (hot > 100) { goal.blank = 0; topTime += Math.min(200, got - (goal.last || got)) } else if (close && quiet) { goal.blank = goal.blank || got; if (got - goal.blank > 600) drop(400) } if (goal) goal.last = got }
        else if (goal.out >= (had && had < 25 ? 1 : TUNE.out)) {
          // 亲眼看着它死的：记下从锁上到死一共多久
          if (k && goal.full === 1 && goal.hit) { const q = LEARN(k); q.dur = q.seen ? q.dur * 0.6 + goal.hit * 0.4 : goal.hit; q.seen++; if (q.hold > q.dur || !q.hold && q.seen > 1) q.hold = q.dur * (k === '机' ? TUNE.start : TUNE.startS) }
          kills++; drop(1200)
        }
        else if (leaveFast) {
          // 缩短复查等待。若目标仍在，解除封锁，保留其真实剩余血量。
          gone4.push({ x: goal.x, y: goal.y, vx: 0, vy: 0, t: got, k, hold: 0, sprint: true })
          pace4.early++; soon++; drop(1000)
        }
        else if (!sprint && TUNE.early && k && learn[k] && learn[k].hold && goal.full === 1 && hot > 230 && (TUNE.sure ? bar > 3 && learn[k].step && (bar <= learn[k].step * TUNE.sure) : goal.hit >= Math.max(TUNE.floor, learn[k].hold)) && !(goal.hit > (learn[k].first || 600) + 130 && bar > 45) && others.some(a => !a.wild && !ship(a) || k !== "机")) {
          gone4.push({ x: goal.x, y: goal.y, vx: goal.vx, vy: goal.vy, t: got, k, hold: goal.hit }); kills++; drop(TUNE.away)
        }
        else if (!sprint && TUNE.soonGo && k && hot > 230 && bar > 0 && bar + mark[2] > 20 && others.length && enough(goal, LEARN(k), bar, got)) {
          // 被溅伤过的、中型的也一样：路上的炮弹够打死它了就走
          gone4.push({ x: goal.x, y: goal.y, vx: goal.vx, vy: goal.vy, t: got, k, hold: 0 }); kills++; soon++; drop(TUNE.away)
        }
        else if (had && hot < 60 && bar + mark[2] < 4 && quiet && (close || ++goal.cold > 1)) { kills++; drop(1200) }
        else {
          if (hot >= 60 || bar > 3) goal.cold = 0
          if (hot > 150) { if (had && bar > 3 && bar < had - 6) { const g = got - (goal.dropAt || 0); if (goal.dropAt && g > 120 && g < 330) { if (sprint) goal.cadence = (goal.cadence || 220) * 0.65 + g * 0.35; const q = LEARN(k); q.gap = (q.gap || 217) * 0.85 + g * 0.15 } goal.step = goal.step ? Math.min(goal.step, had - bar) : had - bar; goal.dropAt = got; goal.drops = (goal.drops || 0) + 1; if (sprint && had - bar >= 20 && had - bar < 36) { bigDrops.push(had - bar); if (bigDrops.length > 15) bigDrops.shift() } }
          if (!goal.since || had - bar > 1) goal.since = got; if (k && had && bar < had - 6 && had - bar < 72 && got - (goal.barAt || 0) < 260) { const q = LEARN(k); q.step = q.step ? q.step * 0.7 + (had - bar) * 0.3 : had - bar }; goal.barAt = got; if (k && had > 68 && bar < had - 6 && bar > 3 && goal.hit) { const q = LEARN(k); q.first = q.first ? q.first * 0.7 + goal.hit * 0.3 : goal.hit } if (bar > 3) goal.bar = bar }
          // 一直压着却不变红：残影或者被挡住了。变红却一直不掉血也别死磕，鹰徽和 ×10 看不到血条，多给点时间
          else if (close && quiet) { goal.blank = goal.blank || got; goal.dull = (goal.dull || 0) + 1; if (hot < 60 && !goal.lit ? goal.dull >= 3 && got - goal.blank > 90 : got - goal.blank > 180) drop(1500) }
          // 准心红着却从来没有血条的，不是敌人
          if (goal && rank(goal) > 2 && quiet && from(goal) < 25) { if (hot > 60 && bar + mark[2] < 9 && (goal.bar || 0) < 9) { goal.fake = goal.fake || got; if (got - goal.fake > TUNE.fake) drop(4000) } else goal.fake = 0 }
          if (goal && hot > 150) { goal.blank = 0; goal.dull = 0; if (others.length && got - goal.since > (rank(goal) === 2 ? 1e9 : rank(goal) < 3 ? 6000 : TUNE.stuck)) drop(1500) }
        }
      }
      // 普通目标连续掉血很慢，旁边有明显更快的，暂存而不计击破。
      if (rushing && goal && rank(goal) === 3 && !paired(goal) && !wait10 && !goal.parked && quiet && !goal.gone && goal.lockAt && got - goal.lockAt >= 500) {
        const slow = TUNE.slowPark && goal.step && goal.step <= 13 && goal.drops >= 1 && goal.bar >= 45
        const stuck = got - Math.max(goal.lockAt,goal.dropAt || 0) > 930 && !(goal.bar && goal.bar <= 20)
        const alternate = others.some(a => easy(a) && (stuck || (slow && rushCost(a) + 240 < rushCost(goal))))
        if (alternate) {
          goal.tired = got + 1500; goal.parked = 1; goal.lockAt = 0; pace4.defer++; goal = null
        }
      }
      // B 级血太厚，只有没别人可打才打它；×10 和鹰徽出来马上换过去
      if (goal && !storm && (t - chosen > TUNE.keep || rank(goal) > 3) && others.some(a => rank(a) < rank(goal) && !shaky(a) && (rank(a) < 3 || a.looked >= TUNE.switchB)) && !(rank(goal) === 4 && goal.bar && goal.bar < 12)) goal = null
      if (!rushing && goal && !storm && t - chosen > TUNE.keep && (!TUNE.boss || !goal.lit) && ship(goal) && !(goal.bar && goal.bar < TUNE.stay)) {
        let q = null; for (const a of others) if (plane(a) && !a.wild && !shaky(a) && (!q || from(a) < from(q))) q = a
        if (q && from(q) < 900) { goal = q; goal.since = goal.blank = goal.cold = 0 }
      }
      if (storm) {
        // 技能准心是个大方框，准心数值平时在 150 左右，压住人会到 240 以上。压上去却没到，就是残影
if (goal && goal.tops < 2 && quiet && from(goal) < 22) {
          if (mark[0] > 230) { goal.blank = 0; goal.lit = 1 }
          else { goal.blank = goal.blank || got; if (got - goal.blank > (TUNE.boss && goal.tops > 1 ? TUNE.hold2 : goal.lit ? TUNE.burst : 120)) { kills++; drop(TUNE.boss ? 400 : 900, goal.lit && !TUNE.boss ? TUNE.wide : 32) } }
        }
        const worth = a => TUNE.boss && a.tens > 1 ? 4000 : a.tops > 1 ? 400 : rank(a) === 1 ? 60 : rank(a) === 4 ? 4 : 12.5
        const value = a => {
          let v = worth(a)
          for (const b of foes) if (b !== a && ok(b)) { const d = Math.hypot(a.x - b.x, a.y - b.y) / NEAR; if (d < 85) v += worth(b) * (rank(b) === 4 ? 0.4 : 0.8) }
          return v / ((rank(a) === 4 ? 1 : 0.4) + 0.2 + (TUNE.boss && pile(a.x) !== pile(eye.x) ? 0.6 : 0) + from(a) / 4000 + (a.n < 2 ? 0.15 : 0))
        }
        const ok = a => !(TUNE.noB && heavy(a)) && got - a.t < 200 && !a.wild && !shaky(a) && !(a.gone && a.n < 2) && !banned(a) && Math.abs(a.y) <= TUNE.top + 5 && Math.abs(a.x - home) < TUNE.side
        let top = null, m = 0
        for (const a of foes) if (ok(a)) { const v = value(a); if (v > m) { m = v; top = a } }
        if (top && top !== goal && (!goal || (goal.tops > 1 ? value(goal) * 4 < m : value(goal) * 2.2 < m || top.tops > 1))) { goal = top; goal.since = goal.blank = goal.cold = 0 }
      }
      if (!goal) {
        const upper = UPPER.some(([a, b]) => clock > a && clock < b)
        let best = Infinity
        for (const a of foes) if (fit(a) && !a.wild && !(a.gone && (a.n < 2 || anchored(a))) && !shaky(a)) { const c = rushing && rank(a) === 3 && !wait10 ? 3e5 + rushCost(a) : rank(a) * 1e5 + from(a) + (TUNE.boss && pile(a.x) !== pile(eye.x) ? TUNE.move : 0) + (TUNE.boss ? 0 : TUNE.home) * Math.max(0, Math.abs(a.x - mid) - (wait10 ? 200 : 120)) / NEAR + TUNE.high * Math.max(0, Math.abs(a.y) - 300) / NEAR + (a.n < 2 || a.looked < 2 ? TUNE.fresh : 0) - (a.owed && got - a.owed < 8000 ? 600 : a.bar && a.bar < 60 ? TUNE.hurt : 0) + (ship(a) ? TUNE.ship : 0) + (a.bolts > 1 ? (!readyAt && !spray ? -TUNE.bolt : 3000) : 0) - (upper && a.y < -75 && a.y > -300 && !ship(a) ? TUNE.upper : 0) + (sweep && t - sweep.t < 1500 && (a.x - eye.x) * sweep.x + (a.y - eye.y) * sweep.y < -0.3 * from(a) * NEAR ? Math.min(TUNE.sweep, from(a) * 0.5) : 0); if (c < best) { best = c; goal = a } }
        if (goal) {
          if (rushing && rank(goal) === 3 && remaining(goal,got) < 40) pace4.weak++
          if (rushing && goal !== held && rank(goal) === 3) {
            goal.lockAt = goal.dropAt = goal.drops = 0; goal.out = 0
          }
          goal.since = 0; goal.blank = 0; goal.cold = 0
        }
      }
      // 只填补空档。视野外还有普通目标就先转场，B 级无掉血反馈时暂时跳过。
      if (!goal && mopUp && quiet && !memo.some(a => !a.big && got - a.t < 2200)) {
        fallbackAt = fallbackAt || got
        if (got - fallbackAt >= 180) {
          let best = Infinity
          for (const a of foes) if (heavy(a) && a.bigs >= 2 && !a.wild && !banned(a) && got - a.t < 100 && a.n >= 4 && Math.abs(a.x-home) < TUNE.flank && Math.abs(a.y) < 150) {
            const d = from(a) - (a.bar && a.bar < 35 ? 300 : 0)
            if (d < best) { best = d; goal = a }
          }
          if (goal) { goal.reserve = true; goal.since = goal.blank = goal.cold = 0; goal.startB = got; fallbackCount++ }
        }
      } else if (goal || !mopUp) fallbackAt = 0
      if (goal && goal.reserve && (got - Math.max(goal.dropAt || 0, goal.startB) > 1150 || got - goal.startB > 3400)) drop(1600)
      if (goal) goalAt = got
      if (goal !== held) {
        held = goal; chosen = t
        if (goal && anchored(goal)) {
          goal.sent=0; goal.skew=null; goal.lit=0; goal.peak=0; goal.out=0; goal.rebound=0
          if (paired(goal)) lock4.pair++
        }
      }
      data.push([clock, Math.round(t - got), finger.x, finger.y, Math.round(cam.x), Math.round(cam.y), Math.round(TUNE.lag), eye.blur.toFixed(0), "|", goal ? R(goal.x - eye.x) + "," + R(goal.y - eye.y) + "," + goal.n + ",级" + rank(goal) : "-", "|", mark.join(" ") + " " + Math.round(ring.charge * 1000), "|", foes.slice(0, 14).map(a => R(a.x - eye.x) + "," + R(a.y - eye.y) + (a.bigs > 1 ? "B" : "") + (a.tops > 1 ? "T" : "") + (a.tens > 1 ? "X" : "")).join(" ")].join(" "))
      if (t - told > 3000) { const pace = Math.round((t - told) / Math.max(1, beats - 1)), work = Math.round(spent / Math.max(1, beats)); beats = spent = told = 0; say(Math.round(clock / 1000) + "秒 敌人" + foes.length + " 准心红 " + Math.round(100 * red / looks) + "% 推 " + pushes + " 打掉约 " + kills + " 充能 " + Math.round(ring.charge * 100) + "% 抬头 " + Math.round(cam.y) + " 延迟 " + Math.round(TUNE.lag) + " 每张 " + pace + "/看 " + work + " 抬高 " + lifts + " 早走 " + soon + " 压中队 " + (topTime / 1000).toFixed(1) + Object.keys(learn).map(k => " " + k + Math.round(learn[k].dur) + "→" + Math.round(learn[k].hold) + "(" + learn[k].ok + "/" + learn[k].bad + ")").join("")) }

      // 技能：黄色鹰徽中队压在准心上就放；快结束还没等到就直接放
      if (readyAt && !spray && (!TUNE.boss || clock >= TUNE.squadAt) && !(TUNE.boss && !tries && clock > 137600 && clock < 141300 && !done10.has(5)) && t - shotAt > (tries ? 0 : 2000) && (goal || tries) && !cardSoon()) {
        const eagle = tries > 0 && tries < 8 && t - firstTry < 9000 || goal && goal.tops > 1 && from(goal) < 90, seenEagle = foes.some(a => a.tops > 1), wait = t - readyAt
        // 鹰徽中队出来就放。满了好几秒还没等到，后半场就对着人堆放，别留到最后浪费
        // 充得快：放完还来得及在第二波中队（约 138 秒，四架）前再充满，就对着人堆放掉；来不及就留着打中队。中队过后满了就放
        const spare = TUNE.squadAt - clock - 10000 - took * TUNE.refill, quickUp = took < TUNE.quick
        const early = quickUp && spare > 0 && ((goal ? crowd(goal) : 0) > TUNE.crowd || wait > TUNE.waitUp || spare < 1500)
        const later = quickUp && clock > TUNE.after && ((goal ? crowd(goal) : 0) > TUNE.crowd || wait > 2500)
        if (eagle || (!seenEagle && (early || later || (clock > 148000 && wait > 1500 && (goal ? crowd(goal) : 0) > 2.5) || left < 16))) {
          await lift()
          // 手机发烫掉帧时，30 毫秒的轻点游戏会收不到，按住 130 毫秒
          if (!tries) firstTry = Date.now()
          tries++
          try { const h = await hold(Math.round(L.ring.x), Math.round(L.ring.y - 19 * L.u)); try { if (h.stay) await h.stay(130); else await sleep(0.13) } finally { await h.up() } } catch (e) { if (!/松开|按下去/.test(e.message)) throw e }
          shotAt = spray = Date.now(); sprayed = false; sign = [0, 0]; scans = 0; side = cam.x > home ? 1 : -1
          say((eagle ? "放技能打鹰徽中队" : "放技能打人堆") + "，第 " + Math.round(clock / 1000) + " 秒")
          big = null; continue
        }
      }

      const go = async (x, y) => {
        x = home + clamp(x - home, TUNE.side)
        const far = Math.hypot(x - cam.x, y - cam.y), was = { x: cam.x, y: cam.y }
        try {
          if (!await turn(L, x, y)) { await lift(); return }
          pushes++
          if (far > 25) sweep = { x: (cam.x - was.x) / far, y: (cam.y - was.y) / far, t: Date.now() }
          // 记下大推之前看到的敌人，等会儿核对画面真的转了没有
          if (far * 3.305 > 110) big = { t: Date.now(), x: cam.x - was.x, y: cam.y - was.y, seen: foes.filter(a => got - a.t < 150).map(a => ({ x: a.x, y: a.y })) }
        } catch (e) { caught(e) }
      }
      if (goal && goal.tops > 1 || foes.some(a => a.tops > 1 && got - a.t < 300 && fit(a))) { sawTop = t; scans = Math.max(0, scans - 0.05) }
      if ((clock > 118000 || !SCRIPT && sawTop) && !(TUNE.boss && (wait10 || farm || goal)) && quiet && !(goal && rank(goal) < 3) && t - sawTop > 350) {
        let near = null; for (const a of memo) if (a.top && got - a.t < 12000 && Math.abs(where(a).x - home) < 650 && (!near || a.t > near.t)) near = a
        if (near) { const p = where(near); memo.splice(memo.indexOf(near), 1); goal = null; peek = t + 380; looksAt = t; await go(p.x, clamp(p.y, 250)); continue }
        if (storm && t - looksAt > 420 && scans < TUNE.scans) { scans++; looksAt = t; goal = null; peek = t + 380; side = -side; await go(home + side * 330, 0); continue }
      }
      if (seen.length) crowded = Math.max(crowded * 0.9, seen.length); else if (crowded > 6 && got - sawAt < TUNE.scene) continue; else crowded = 0
      if (t < peek && !(goal && rank(goal) < 3)) { goal = null; continue }
      if (TUNE.leaveB && goal && rank(goal) === 4 && !storm && quiet && !(goal.bar && goal.bar < 25)) {
        let near = null; for (const a of memo) if (!a.big && got - a.t < 6000 && Math.abs(where(a).x - home) < 650 && (!near || a.t > near.t)) near = a
        if (near) { const p = where(near); memo.splice(memo.indexOf(near), 1); goal = null; peek = t + 300; await go(p.x, clamp(p.y, 250)); continue }
      }
      // 到点了：×10 要出的地方不在画面里，马上转过去
      const dying = goal && goal.bar && goal.bar < TUNE.dying && mark[0] > 200
      if (TUNE.boss && clock > TUNE.left && clock < 145500 && !storm && !(goal && (goal.tops > 1 && !farm || goal.tens > 1 || goal.hunt)) && Math.abs(cam.x - home + 480) > 190 && t - went > 500) { went = t; goal = null; await go(home - 480, -40); continue }
      // 去打第三架 ×10 之前记住正在打的 Boss，打完马上回来接着打
      // 这架一炮就没：压住过又不见了，就是打掉了，不再等
      if (wait10 && wait10[0] === 139000) {
        if (goal && goal.tens > 1) { if (from(goal) < 30 && mark[0] > 200) aimed10 = got; miss10 = 0 } else if (aimed10 && ++miss10 >= 2) { done10.add(5); aimed10 = 0 }
      }
      if (TUNE.boss && !wait10 && goal && goal.tops > 1) back = { x: goal.x, y: goal.y }
      if (wait10 && back && !done10.has(5)) away = 1
      else if (away && back && !(goal && goal.tens > 1)) { away = 0; const p = back; back = null; for (const a of memo.slice()) if (a.top) memo.splice(memo.indexOf(a), 1); sawTop = t; goal = null; peek = t + 250; await go(p.x, clamp(p.y, 250)); continue }
      if (wait10 && !(goal && goal.tens > 1) && goal && !fit(goal)) goal = null
      if (wait10 && !dying && !(goal && (rank(goal) < 2 || rank(goal) === 2 && !TUNE.boss)) && (Math.abs(cam.x - mid) > 260 || Math.abs(cam.y - wait10[3]) > 110) && t - went > 500) { went = t; goal = null; await go(mid, wait10[3]); continue }
      // 只在特殊机出现前后的短窗口预瞄。见到徽章就交还给正常跟踪。
      if (rushing && north !== null && wait10 && (!goal || rank(goal) === 3) && (wait10[0] === 75400 || wait10[0] === 86100)
        && clock >= wait10[0] - 235 && clock < wait10[0] + 230 && !foes.some(a => (a.tens || a.bolts) && got-a.t < 160)) {
        goal = null
        await push(mid, wait10[3]); continue
      }
      if (goal || !aimAt) aimAt = got
      const idle = !goal && quiet && seen.length && got - aimAt > TUNE.idle
      // 只剩 B 级可打，而剧本里别处马上有新的一拨：先去那边
      const next = TUNE.ahead && (idle || TUNE.ahead > 1 && goal && rank(goal) === 4 && !storm && quiet && !(goal.bar && goal.bar < 25)) && !wait10 && t - went > 700 ? upcoming(home, clock) : null
      if (next && Math.hypot(home + next[1] - cam.x, next[2] - cam.y) > 200) { went = t; goal = null; aimAt = got; await go(home + next[1], next[2]); continue }
      if (goal) {
        heading = null
        const w = want(goal)
        if (storm && !flying(goal)) { let sx = 0, sy = 0, n = 0; for (const b of foes) if (b !== goal && got - b.t < 150 && !banned(b)) { const d = Math.hypot(b.x - goal.x, b.y - goal.y) / NEAR; if (d < 100) { sx += b.x - goal.x; sy += b.y - goal.y; n++ } } if (n) { w.x += clamp(sx / (n + 1), 20 * NEAR); w.y += clamp(sy / (n + 1), 20 * NEAR) } }
        const off = Math.hypot(w.x - cam.x, Math.max(-TUNE.top, Math.min(TUNE.low, w.y)) - cam.y) / NEAR
        if (anchored(goal) && !storm) {
          // 这一关普通船停在格子上。换目标当帧发一次绝对位移，锁上后不用速度、积分追画面抖动。
          const rest = cam.steps.length ? got-cam.steps[cam.steps.length-1].t : 1e9
          const closePair = paired(goal)
          const fresh = !goal.sent
          const stable = !goal.gone && quiet && rest > TUNE.lag+TUNE.ease*2.2
          const locked = mark[0]>210 && (closePair ? from(goal)<14 : from(goal)<34 || from(w)<23)
          const ex = w.x-cam.x, ey = w.y-cam.y
          const drift = stable && !locked && off>(closePair ? 8 : 13)
          const twice = drift && goal.skew && ex*goal.skew[0]+ey*goal.skew[1]>0.8*off*NEAR*Math.hypot(...goal.skew)
          goal.skew = drift ? [ex,ey] : null
          if (fresh && (goal.gone || eye.blur>15)) continue
          // 没转过去时，先用罗盘核对，避免把同一条船当新目标再推一遍。
          if (!fresh && (check || wrong!==null) && big && got-big.t<510) continue
          if ((fresh && off>(closePair ? 5 : 8)) || (!fresh && twice)) {
            goal.skew=null
            await go(w.x,w.y)
            if (finger.h) { if (fresh) lock4.first++; else lock4.trim++; goal.sent=Date.now() }
          } else {
            if (fresh) goal.sent=t
            if (locked && stable && off>5) lock4.still++
            if (t-finger.at>1500) await still()
          }
          continue
        }
        // 画面还在转时量得不准，差得不多就先别修
        const calm = !flying(goal) && mark[0] > 230 ? 20 : TUNE.still
        // 停稳了连着两张都偏同一边，就一次补准；只偏一张多半是量歪了，不动，免得来回晃
        const rest = cam.steps.length ? got - cam.steps[cam.steps.length - 1].t : 1e9, ex = w.x - cam.x, ey = Math.max(-TUNE.top, Math.min(TUNE.low, w.y)) - cam.y
        const skew = quiet && off > TUNE.trim && rest > TUNE.lag + TUNE.ease * TUNE.wait, twice = skew && goal.skew && ex * goal.skew[0] + ey * goal.skew[1] > 0.7 * off * NEAR * Math.hypot(...goal.skew)
        goal.skew = skew ? [ex, ey] : null
        const early = rest < TUNE.lag + TUNE.ease * TUNE.settle && off < TUNE.wide1 && !(flying(goal) && Math.hypot(goal.vx, goal.vy) / NEAR > TUNE.quickly)
        if (!early && off > calm + eye.blur * 0.7 || twice) { goal.skew = null; await go(w.x, w.y) }
        else if (t - finger.at > 1500) await still()
        continue
      }
      // 没红三角：停一下，再看雷达往哪边转，顺便把头放平
      // 第 4 关敌人不动，两个视角就能看全：没有能打的，先回头打记得的，再左右轮着看，不盯着 B 级发呆
      if (TUNE.boss && !wait10 && !storm) {
        if (leap || !quiet || foes.some(a => !a.looked && got - a.t < 100 && a.n < 4 && !(TUNE.quickGo && dust(a)))) continue
        if (goalAt && got - goalAt < TUNE.linger && foes.some(a => got - a.t < 120 && a.n > 1 && !heavy(a) && a.tops < 2 && Math.abs(a.x - cam.x) < 200 && !(TUNE.quickGo && dust(a)))) continue
        if (north === null && clock < 15000 || clock < Math.max(TUNE.wake,10650)) { if (t - finger.at > 1500) await still(); continue }
        if (TUNE.stayPut && calm9 && north !== null && clock > 9800) {
          const near9 = foes.filter(a => rank(a) === 3 && !heavy(a) && !a.wild && !a.gone && a.n >= 4 && got - a.t < 90 && !(a.tops > 1) && !bossRow(a) && (a.looked || a.y > -14 || a.y < -80) && a.y < TUNE.low && Math.abs(a.x - home) < TUNE.flank && from(a) < 900 && !(a.tired > got))
          const alive9 = near9.filter(a => !graves.some(g => got - g.t < 520 && Math.hypot(g.x - a.x, g.y - a.y) < 12))
          if (alive9.length) { const a = alive9.reduce((m, a) => from(a) < from(m) ? a : m); bans = bans.filter(b => Math.hypot(b.x - a.x, b.y - a.y) > 34 * NEAR); stay9++; a.owed = got; continue }
          if (near9.length) continue
        }
        const views = [[home + 135, 40], [home - 480, 40]], far = views.map(v => Math.hypot(v[0] - cam.x, v[1] - cam.y)), cur = far[0] < far[1] ? 0 : 1
        if (far[cur] < 120) viewed[cur] = got
        let near = null, m = Infinity
        for (const a of memo) if (!a.big && (bossOn ? a.top : !(a.top && farm))) { const d = Math.hypot(a.x - cam.x, a.y - cam.y) + (pile(a.x) !== pile(cam.x) ? 300 : 0); if (d < m) { m = d; near = a } }
        if (near && m > 60 && t - went > 250) { went = t; await go(near.x, clamp(near.y, 200)); continue }
        const dots = (await radar(f, L)).map(d => cam.x - home + d.a / TURN).filter(x => x > -640 && x < 720 && Math.abs(x + home - cam.x) > 300)
        if (TUNE.dots9) {
          tried = tried.filter(d => got - d.t < TUNE.tried9)
          const open = dots.filter(x => !whales.some(w => Math.abs(w.x - home - x) < TUNE.whale9) && !tried.some(d => Math.abs(d.x - x) < 110) && !graves.some(g => got - g.t < 2500 && Math.abs(g.x - home - x) < 40))
          if (open.length && t - went > 250) { const x = open.reduce((m, x) => Math.abs(x + home - cam.x) < Math.abs(m + home - cam.x) ? x : m); tried.push({ x, t: got }); went = t; await go(home + x, 40); continue }
        }
        const side = dots.length ? dots.reduce((m, x) => Math.abs(x + home - cam.x) < Math.abs(m + home - cam.x) ? x : m) : null, v = side === null ? cur : side < -255 ? 1 : 0
        const x = v === 0 && side > 500 ? home + side - 150 : views[v][0]
        if (Math.hypot(x - cam.x, views[v][1] - cam.y) > 60 && t - went > 250 && (v === cur || got - viewed[v] > TUNE.patrol || TUNE.views9 && v === cur && got - viewed[1 - v] < TUNE.patrol && far[cur] > 60)) { went = t; await go(x, views[v][1]) } else if (t - finger.at > 1500) await still()
        continue
      }
      if (got - sawAt < TUNE.patience) continue
      // 等 ×10 的时候没人可打，就转回正中间
      // 守点的时候别被别处没打完的勾走，免得来回转
      if (wait10) { } else if (quiet) {
        // 先找刚才看见过、还没打的，再看这时候该来人的方向
        let near = null, m = Infinity
        for (const a of memo) { const p = where(a), d = Math.hypot(p.x - cam.x, p.y - cam.y); if (d < m) { m = d; near = p } }
        let soon = COMING.find(([a, b]) => clock >= a && clock < b)
        if (!soon) { let top = 0; for (const d of DUE) if (d[0] * 100 > clock - TUNE.past && d[0] * 100 < clock + TUNE.next) { let v = 1 - Math.hypot(home + d[1] - cam.x, d[2] - cam.y) / 2500; for (const q of DUE) if (q !== d && Math.abs(q[0] - d[0]) < 12 && Math.hypot(q[1] - d[1], q[2] - d[2]) < 200) v += 0.4; if (v > top) { top = v; soon = [0, 0, d[1], d[2]] } } }
        const spot = near || (soon && got - sawAt < 6000 && { x: home + soon[2], y: soon[3] })
        if (spot && Math.hypot(spot.x - cam.x, clamp(spot.y, TUNE.top) - cam.y) > 60) { await go(spot.x, clamp(spot.y, 250)); continue }
        if (spot && got - sawAt < 2500) { if (t - finger.at > 1500) await still(); continue }
      } else if (memo.length) continue
      if (wait10 && got - sawAt < TUNE.blind) {
        if (!quiet) continue
        if (Math.hypot(cam.x - mid, cam.y - wait10[3]) > 60) { await go(mid, wait10[3]); continue }
        // 守在中间却一直没人，雷达上敌人又全在别处：多半是有人碰了屏幕，镜头被转走了。敌人最多的地方就是真正的中间
        const spots = await radar(f, L), far = densest(spots, L)
        if (north === null && far && got - sawAt > 700 && Math.abs(far.a) > 0.45 && !spots.some(a => Math.abs(a.a) < 0.35)) { home = cam.x + far.a / TURN; say("镜头被碰偏了，找回中间"); await go(home, 0) }
        else if (t - finger.at > 1500) await still()
        continue
      }
      const all = await radar(f, L), d = densest(all, L)
      if (quiet && got - sawAt > (TUNE.boss ? 5000 : TUNE.blind) && all.filter(a => Math.abs(a.a) < 0.4).length && t - lookAt > 550) {
        lookAt = t; const turn = [-190, 380, -570, 760, -380][blind++ % 5]
        swept += -cam.y - turn / 2; slide(0, -cam.y - turn / 2); await go(cam.x, turn / 2)
        continue
      }
      if (!d) {
        // 雷达也没读到人：先回正中间，还没有就左右各扫一眼
        heading = null
        if (quiet && got - sawAt > 1500 && Math.hypot(cam.x - home, cam.y) > 25 && got - sawAt < 5000) await go(home, 0)
        else if (quiet && got - sawAt > 5000 && t - lookAt > 1300) { lookAt = t; await go(home + [330, 0, -330, 0][turns++ % 4], 0) } else if (t - finger.at > 1500) await still()
        continue
      }
      const same = heading !== null && Math.abs(heading - d.a) < 0.25
      heading = d.a
      if (!same || !quiet) continue
      if (Math.abs(d.a) <= 0.2 && t - lookAt < 1000) continue
      lookAt = t
      heading = null; turns++
      // 正前方却看不到，就上下各看一眼
      const up = Math.abs(d.a) > 0.2 ? 0 : [0, 120, -120][turns % 3]
      await go(cam.x + clamp(d.a, 0.7) / TURN, up)

      async function still() { try { await finger.h.glide([[finger.x, finger.y, 12]]); finger.at = Date.now() } catch (e) { caught(e) } }
      function caught(e) { if (!/松开/.test(e.message) || ++lost > 8) throw e; finger.h = null; finger.off = Date.now() }
    }
  } finally { try { await lift() } catch (e) { } await eyes.stop() }
  if (!began) return
  stopRoll()
  if (TUNE.boss) say("弹卡 " + expNote.join("、") + " 秒，放技能前攒卡 " + (held9 / 1000).toFixed(1) + " 秒，Boss 没掉血改准心 " + wrong9 + " 次，差点误判死 " + saved9 + " 次，捡回没死的 " + back9 + " 次，Boss 残血先走 " + early9 + " 次")
  if (TUNE.boss) say("首次满能 " + (pace4.fullAt ? (pace4.fullAt/1000).toFixed(1) + " 秒" + (pace4.fullAt <= 120000 ? "（达标）" : "（晚 " + ((pace4.fullAt-120000)/1000).toFixed(1) + " 秒）") : "未确认") + "，优先锁定残血 " + pace4.weak + " 次，慢船暂缓 " + pace4.defer + " 次，提前转火 " + pace4.early + " 次，复查消失 " + pace4.saved + " 次，仍在 " + pace4.retry + " 次")
  if (TUNE.boss) say("定点首推 "+lock4.first+" 次，稳态补推 "+lock4.trim+" 次，压住未动 "+lock4.still+" 帧，重叠目标选中 "+lock4.pair+" 次，同位续打 "+lock4.renew+" 次，未命中丢失 "+lock4.lost+" 次，没拉回正中 "+stay9+" 次，开局校正 "+lock4.stuck+" 次")
  if (TUNE.boss) say("清场空档补打 B 级 " + fallbackCount + " 次")
  if (bossFrames) say("中队识别 " + bossFrames + " 帧，精简扫描 " + fastFrames + " 帧，平均识别 " + Math.round(bossWork / bossFrames) + " 毫秒")
  if (ten5.n) say("第三架 ×10：认到 " + ten5.n + " 帧，最近 " + Math.round(ten5.best) + "，距离小于 30 的有 " + ten5.close + " 帧，红准心确认 " + (ten5.hot || 0) + " 帧")
  say("这一局结束：准心红 " + Math.round(100 * red / Math.max(1, looks)) + "%，推了 " + pushes + " 次，打掉约 " + kills + " 个，重按 " + again + " 次，方向改了 " + fixes + " 次，上下改了 " + tilts + " 次，时间对了 " + timed + " 次，放弃追不上的 " + giveups + " 次，守到 ×10 " + done10.size + " 个")
  print("正在存记录和图，先别关")
  // 出怪表单独存一份小的，一行八个
  const table = []; while (list.length) table.push(list.splice(0, 8).join(" / "))
  for (let k = 0; k * 40 < table.length; k++) try { await fds("file write " + quote(DIR + "/出怪-" + stamp + "-" + k + ".txt") + " " + quote(table.slice(k * 40, k * 40 + 40).join("\n"))) } catch (e) { say("出怪表没存成：" + e.message) }
  await save()
  for (const [sec,p] of scores) try { await p.save(DIR + "/分-" + stamp + "-" + sec + "秒.png") } catch(e) { print("分数条没存成：" + e.message) } finally { try { await p.drop() } catch(e) {} }
  for (const [k, sec, p] of marks) try { await p.save(DIR + "/标-" + stamp + "-" + sec + "-" + k + ".png"); await p.drop() } catch (e) { say("标志图没存成：" + e.message); break }
  for (const q of [...shots, ...ults]) if (q) try { await q[1].save(DIR + "/图-" + stamp + "-" + q[0] + "秒.png"); await q[1].drop() } catch (e) { say("图没存成：" + e.message); await save(); break }
  for (const k in picked) try { await picked[k].save(DIR + "/卡-" + stamp + "-" + String(k).padStart(2, "0") + "-后.png"); await picked[k].drop() } catch (e) { break }
  print(canSave ? "记录存在 下载/FDS-AimAI" : "记录未完整保存，请检查手机文件权限和剩余空间")
}
// ---- 采集 ----
// 只看不碰屏幕。每张画面记一行：
// 帧 开局毫秒 朝向(度) 充能% 准心红 血条红 血条白 | 每个敌人相对准心的位置和徽章（B 大船，T 鹰徽中队，X 十倍，C 三倍充能）
// 总分数是金色的字。缩成 70x20 的小图，每点记 0-3 四档，两点并成一个十六进制数，分数变了才记
const scoreOf = L => ({ area: [L.w / 2 + 2 * L.u, 28 * L.u, L.w / 2 + 142 * L.u, 68 * L.u].map(Math.round), width: 70, height: 20 })
function golden(p) { const v = []; for (let i = 0; i < 1400; i++) { const d = p.data[i * 4] - p.data[i * 4 + 2]; v.push(d < 55 ? 0 : d < 90 ? 1 : d < 130 ? 2 : 3) } return v }
const packed = v => { let s = ""; for (let i = 0; i < v.length; i += 2) s += (v[i] * 4 + v[i + 1]).toString(16); return s }
async function collect(name) {
  const stamp = String(Math.floor(Date.now() / 60000) % 100000), head = DIR + "/采集-" + stamp + "-"
  const out = ["FDS-AimAI 第 61 版 " + name], notes = t => { print(t); out.push("记 " + t) }, pics = []
  print(name === "不碰" ? "进射击演练开一局。开局先把视角摆好，之后 3 分钟别碰屏幕；弹出强化卡就照常选" : "进射击演练照平时打一局，插件只看不碰")
  const eyes = await watch({ scale: 2 })
  const keptAt = []
  let sized = 0, wholeAt = 1000, still = 0, gold = null, began = 0, paused = 0, gone = 0, n = 0, page = 0, scoreAt = 0, told = 0, bad = ""
  try {
    while (true) {
      const f = ahead(await eyes.next()), t = Date.now(), got = t - f.age
      if (f.width < f.height) { await sleep(0.3); continue }
      const L = layout(f.width, f.height), ring = readRing(await f.pixels({ area: L.ringBox }), L)
      if (!ring.on && !(began && firingNow(await f.pixels(cornerOf(L))))) {
        if (await choosing(f, L)) {
          const p = await f.cut([0, 0, L.w, L.h]); let last = null, off = 0, seenAt = t
          page++
          out.push("卡 " + page + " " + (began ? got - began - paused : 0))
          try { await p.save(head + "卡" + String(page).padStart(2, "0") + "-先.png") } catch (e) { notes("卡没存成：" + e.message) } finally { await p.drop() }
          while (off < 2) {
            const g = await eyes.next(), on = await choosing(g, L)
            off = on ? 0 : off + 1
            if (on && Date.now() - seenAt > 700) { seenAt = Date.now(); const q = await g.cut([0, 0, L.w, L.h]); if (last) await last.drop(); last = q }
          }
          if (last) pics.push(["卡" + String(page).padStart(2, "0") + "-后", last])
          if (began) paused += Date.now() - t
          out.push("选完 " + (Date.now() - t)); gone = 0
          continue
        }
        // 出场动画、失败画面都会让圆消失。多等一会儿，每次停顿记下时间、留两张图，好知道是哪一种
        if (began) {
          if (!gone) { gone = t; still = 0; out.push("停顿 " + (got - began - paused)) }
          if (still < 2 && t - gone > [1500, 7000][still] && pics.length < 60) { still++; try { pics.push(["停" + String(Math.round((gone - began - paused) / 1000)).padStart(3, "0") + "-" + still, await f.cut([0, 0, L.w, L.h])]) } catch (e) { } }
          if (t - gone > (gone - began - paused > LEN - 4000 ? 1500 : 25000)) break
        }
        await sleep(0.1); continue
      }
      if (gone) { out.push("继续 " + (got - began - paused) + " 停了 " + (t - gone)); gone = 0 }
      n++
      if (!began) { began = got; notes("开始，画面 " + f.width + "x" + f.height) }
      const clock = got - began - paused
      const [dial, seen, mark, left, sum] = await Promise.all([f.pixels(dialOf(L)), enemies(f, L), readMark(f, L), n % 8 === 1 ? f.pixels(timeOf(L)) : null, f.pixels(scoreOf(L))])
      const near = a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y)
      await Promise.all([markAll(f, L, seen, clock + 1e5, near), n % 2 ? null : markTops(f, L, seen)])
      if (n % 2) await markTen(f, L, seen)
      const h = readDial(dial), R = v => Math.round(v / L.u)
      out.push(["帧", clock, h === null ? "-" : h.toFixed(1), Math.round(ring.charge * 100), ...mark, "|", ...seen.map(a => R(a.x - L.aim.x) + "," + R(a.y - L.aim.y) + (a.big ? "B" : "") + (a.top ? "T" : "") + (a.ten ? "X" : "") + (a.bolt ? "C" : ""))].join(" "))
      for (const a of seen) if ((a.ten || a.bolt) && t - (keptAt[a.bolt ? 1 : 0] || 0) > 4000 && pics.length < 60) { const h = 60 * L.u, y = a.y - 40 * L.u; if (a.x < h || y < h || a.x > L.w - h || y > L.h - h) continue; keptAt[a.bolt ? 1 : 0] = t; try { pics.push(["标" + String(Math.round(clock / 1000)).padStart(3, "0") + (a.bolt ? "充能" : "十倍"), await f.cut([a.x - h, y - h, a.x + h, y + h].map(Math.round))]) } catch (e) { } }
      const now = golden(sum); if (!gold || now.reduce((n, v, i) => n + (Math.abs(v - gold[i]) > 1), 0) > 9) { gold = now; out.push("分 " + clock + " " + packed(now)) }
      if (sized < 6) { sized++; const n = await lengthOf(f, L, clock); if (n) { LEN = n; sized = 9; notes("这一关 " + Math.round(n / 1000) + " 秒") } }
      if (clock >= wholeAt && pics.length < 60) { wholeAt += 15000; try { pics.push(["全" + String(Math.round(clock / 1000)).padStart(3, "0"), await f.cut([0, 0, L.w, L.h])]) } catch (e) { } }
      if (left) { const q = readTime(left, Math.round((LEN - clock) / 1000)); if (q !== null) out.push("剩 " + clock + " " + q) }
      if (clock >= scoreAt) { scoreAt += 10000; try { pics.push(["分" + String(Math.round(clock / 1000)).padStart(3, "0"), await f.cut([L.w / 2 - 230 * L.u, 24 * L.u, L.w / 2 + 230 * L.u, 76 * L.u].map(Math.round))]) } catch (e) { } }
      if (t - told > 20000) { told = t; print("已记 " + Math.round(clock / 1000) + " 秒，" + n + " 帧") }
    }
  } catch (e) { bad = e.message; out.push("断 " + e.message) } finally { await eyes.stop() }
  print("正在存，约半分钟，先别关")
  let part = 0
  try {
    while (out.length) { let k = 0, size = 0; while (k < out.length && size < 12000) size += out[k++].length + 1; await fds("file write " + quote(head + String(part).padStart(2, "0") + ".txt") + " " + quote(out.slice(0, k).join("\n"))); out.splice(0, k); part++ }
    for (const [a, p] of pics) { await p.save(head + a + ".png"); await p.drop() }
  } catch (e) { bad = bad || "没存完：" + e.message }
  print(bad ? "出错了：" + bad : "采集完成：" + n + " 帧，编号 " + stamp + "。可以开下一局了")
}

const mode = await input("FDS-AimAI", ["自动玩", "采集：不碰屏幕", "采集：我来打"])
if (mode === "采集：不碰屏幕") await collect("不碰")
else if (mode === "采集：我来打") await collect("手打")
else if (mode) {
  const which = await input("打哪一关？", ["第 1 关：隘口", "第 4 关：闪击", "别的关卡"])
  if (which) { if (which.startsWith("第 4 关")) level4(); else if (which === "别的关卡") newLevel(); print(which); await play() }
}
