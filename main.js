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
async function enemies(f, L) {
  const hits = await f.find(...redOf(L))
  const out = hits.filter(a => a.size >= 60 * L.u * L.u && isMarker(L, a)).map(a => ({ x: a.x, y: a.y }))
  // 后期背景发红发雾，三角会和背景连成一片。再用严一点的颜色认一遍，两次合起来
  for (const a of await f.find(...deepOf(L)))
    if (a.size >= 60 * L.u * L.u && isMarker(L, a) && !out.some(b => Math.hypot(a.x - b.x, a.y - b.y) < 14 * L.u)) out.push({ x: a.x, y: a.y })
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
  return out
}
// 看一个敌人头上的标记。后期背景又亮又雾，黄色会变淡，所以不认死颜色，只比：
// 够不够黄、是柠檬黄（×10、鹰徽）还是橙黄（B 级）、菱形里面是不是黑底
async function badge(f, L, x, y, half, tall) {
  const box = [x - half * L.u, y - tall * L.u, x + half * L.u, y + tall * L.u].map(Math.round)
  if (box[0] < 0 || box[1] < 0 || box[2] >= L.w || box[3] >= L.h) return null
  const p = await f.pixels({ area: box }), k = p.width / (box[2] - box[0]) * L.u, R = half * 0.62, inside = [], outside = [], hue = []
  let yellow = 0, edge = 0
  for (let j = 0; j < p.height; j++) for (let i = 0; i < p.width; i++) {
    const q = (j * p.width + i) * 4, r = p.data[q], g = p.data[q + 1], b = p.data[q + 2], dx = Math.abs((i + 0.5) / k - half), dy = Math.abs((j + 0.5) / k - tall), v = Math.max(r, g, b)
    const y = r - b > 88 && g - b > 45 && r > 150 && g > 110
    if (y) { if (dx + dy < half) { yellow++; hue.push([r - b, g / r]) } else if (i / k < half * 0.28) edge++ }
    if (dx + dy < R) inside.push(v); else if (dx + dy > half * 1.05) outside.push(v)
  }
  if (!inside.length || !outside.length) return null
  inside.sort((a, b) => a - b); outside.sort((a, b) => a - b)
  hue.sort((a, b) => b[0] - a[0])
  const top = hue.slice(0, Math.max(3, Math.ceil(hue.length * 0.4))).map(h => h[1]).sort((a, b) => a - b), back = outside[outside.length >> 1]
  return { yellow: yellow / k / k, edge: edge / k / k, lemon: top.length ? top[top.length >> 1] : 0, dark: inside[Math.floor(inside.length * 0.12)], back }
}
const black = b => b.dark < Math.max(b.back * 0.78, 60)
// 一次只看几个敌人，先看还没看清的，免得拖慢
// 中队的黄色鹰徽在三角左上方。整屏找一次就能认全，比一个个看快；三角被光盖住时，凭徽章也知道它在哪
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
    a.checked = true; a.big = false; a.ten = undefined
    const b = got[some.indexOf(a)]
    if (b && b.yellow > 60 && b.edge < 12) {
      if (b.lemon > 0.82 && b.yellow > 85 && black(b)) a.ten = clock > 40000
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
    a.checked = true; a.ten = true; a.big = a.top = false
  }
}
// 技能真放出去时，准心外面有四个红色直角框。只认这个，别的都会骗人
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
const TUNE = { lag: 108, ease: 41, still: 17, lead: 40, far: 0, raw: 1, fade: 150, focus: 1, retry: 900, trim: 12, wait: 2, glow: 120, stuck: 2500, blur: 8, miss: 2, fresh: 300, hurt: 150, chase: 500, home: 0.3, mid: 5, patience: 160, fake: 900, out: 2, scans: 0, side: 900, squadAt: 138000, refill: 0.9, quick: 60000, crowd: 2.5, waitUp: 4000, after: 127000, startS: 0.85, late10: 136000, top: 430, high: 3, switchB: 2, ship: 400, burst: 60, wide: 90, early: 1, start: 0.6, floor: 100, away: 1500, less: 0.95, more: 1.35, bits: 130, sweep: 200, keep: 500 }
const finger = { h: null, x: 0, y: 0, at: 0, off: 0, ready: 0 }
// 镜头要去的地方，用手指总共滑了多少来记；松开重按不影响它
const cam = { x: 0, y: 0, steps: [] }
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
  const e = LATES.map(d => { const eye = shown(got, d), now = seen.map(a => place(a, eye, L)); return known.reduce((m, a) => m + Math.min(45, Math.min(...now.map(b => Math.hypot(a.x - b.x, a.y - b.y))) * 3.305), 0) / known.length })
  const low = Math.min(...e)
  if (low > 25 || Math.max(...e) - low < 8) return
  costs = costs.map((c, i) => c * 0.94 + e[i] - low); heard++
  if (heard < 6) return
  let k = 0; costs.forEach((c, i) => { if (c + Math.abs(LATES[i]) * 0.02 < costs[k] + Math.abs(LATES[k]) * 0.02) k = i })
  TUNE.lag += Math.sign(LATES[k]) * Math.min(4, Math.abs(LATES[k]) * 0.25)
  TUNE.lag = Math.max(50, Math.min(280, TUNE.lag))
  // 延迟改了，记下的误差也跟着挪
  if (LATES[k]) costs = costs.map(c => c * 0.8)
}
async function press(L) {
  finger.x = Math.round(L.hand.x); finger.y = Math.round(L.hand.y + clamp(cam.y, L.hand.dy))
  finger.h = await hold(finger.x, finger.y)
  finger.at = Date.now(); finger.ready = Date.now() + 230
}
async function lift() {
  const h = finger.h; finger.h = null
  if (h) { await h.up(); finger.off = Date.now() }
}
// 一下推到 (x, y)。抬头低头有上限，永远不会仰到头顶；手指左右没地方了就返回 false，松开重按
async function turn(L, x, y) {
  y = clamp(y, TUNE.top)
  // 一次滑不了那么远就先滑一段，下次接着滑
  x = cam.x + clamp(x - cam.x, L.hand.dx * 0.95)
  const a = Math.round(finger.x + x - cam.x), b = Math.round(finger.y + y - cam.y)
  if (Math.abs(a - L.hand.x) > L.hand.dx || Math.abs(b - L.hand.y) > TUNE.top + 40) return false
  await finger.h.glide([[a, b, 12]])
  const t = Date.now()
  if (a !== finger.x || b !== finger.y) cam.steps.push({ t, x: a - finger.x, y: b - finger.y })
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

// ---- 记住每个敌人 ----
// 1 是 ×10，2 是先进战斗机中队（打多少血给多少分，不用打死，比打普通怪快好几倍），3 普通，4 B 级
const rank = a => a.tens >= 2 ? 1 : a.tops >= 2 ? 2 : a.bigs >= 2 ? 4 : 3
const NEAR = 1 / 3.305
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
    if (b.big !== undefined) { a.bigs = vote(a.bigs, b.big); a.looked = (a.looked || 0) + 1; if (b.ten !== undefined) a.tens = vote(a.tens, b.ten) }
    if (b.top !== undefined) a.tops = vote(a.tops, b.top, 2)
    out.push(a)
  }
  for (const a of old) if (!used.has(a)) { a.gone = (a.gone || 0) + 1; if (t - a.t < (a.tens > 1 ? 800 : a.tops > 1 ? 400 : 260)) out.push(a) }
  for (const b of now) if (!used.has(b)) out.push({ x: b.x, y: b.y, t, n: 1, vx: 0, vy: 0, gone: 0, wild: blur > 20, looked: b.big !== undefined ? 1 : 0, path: blur < 6 ? [[t, b.x, b.y]] : [], bigs: b.big ? 1 : 0, tops: b.top ? 2 : 0, tens: b.ten ? 1 : 0 })
  return out
}

// 飞机一直在动，一两炮一个；停着不动的是中型舰船，要三炮左右，分数一样。看清楚是哪种要一点时间，先都当飞机
function sort(foes) { for (const a of foes) if (a.n > 4 && !a.gone && a.path.length > 2 && a.path[a.path.length - 1][0] - a.path[0][0] > 200) a.air = Math.max(-6, Math.min(6, (a.air || 0) + (Math.hypot(a.vx, a.vy) / NEAR > 0.02 ? 1 : -1))) }
const ship = a => rank(a) === 3 && (a.air || 0) <= -3
const plane = a => rank(a) === 3 && (a.air || 0) >= 3
const kind = a => rank(a) === 3 ? (a.air || 0) < 0 ? "舰" : "机" : rank(a) === 4 ? "大" : ""

// 炮弹锁上以后要飞一会儿才到。边打边学：每种敌人压多久再走，走了以后它照样会死
const learn = {}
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
const COMING = [[4500, 12600, -430, -60], [12600, 16500, 230, 0], [16500, 19400, 300, 40], [19400, 26500, -220, 30], [26500, 33000, 60, -70], [34800, 40500, -470, -170], [40500, 43500, -60, -60], [43500, 50000, -60, 60]]

// ---- 打一局 ----
const SHOTS = [118, 126, 138, 150, 165, 178]
// ×10 出来的时段（毫秒）和方向。三局都对得上的只有这两次，其余每局不一样，看见再打
const TENS = [[44000, 49500, -65], [135500, 142500, -75]]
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
  say("AimAI 第 36 版")
  print("切到游戏，进入射击演练。想停就点通知栏里的「停止」。")
  const eyes = await watch({ scale: 2 })
  let began = 0, paused = 0, gone = 0, foes = [], goal = null, deaf = 0, turns = 0, big = null, heading = null, sawAt = 0, lookAt = 0, page = 0, picked = [], sprayed = false, sign = [0, 0], home = 0
  let tries = 0, firstTry = 0, boxAt = 0, north = null, norths = [], fix = null, snaps = [], wrong = null, fixes = 0, took = 0, from0 = 0, doubt = false, lastOn = 0, dim = 0, scans = 0, side = 1, looksAt = 0, sawTop = 0, peek = 0, topTime = 0, beats = 0, spent = 0, sweep = null, held = null, blown = [], chosen = 0, memo = [], gone4 = [], ring = null, rounds = 0, readyAt = 0, spray = 0, shotAt = 0, told = 0, red = 0, looks = 0, pushes = 0, kills = 0, again = 0, lost = 0, bans = [], shots = []
  const reset = () => { foes = []; goal = null; big = null; heading = null; bans = [] }
  try {
    while (true) {
      const f = ahead(await eyes.next()), got = Date.now() - f.age, t = Date.now()
      if (f.width < f.height) { await sleep(0.3); continue }
      const L = layout(f.width, f.height)
      TUNE.top = Math.min(TUNE.top, L.h * 0.42) // 屏幕矮的手机，手指上下没那么多地方
      rounds++
      const focus = TUNE.focus && goal && rank(goal) < 3 && goal.n > 3 && !goal.gone && rounds % 3 > 0
      if (began && finger.h) {
        const late = Date.now() - began - paused, on = p => p.catch(() => { })
        on(f.find(...redOf(L))); on(f.find(...deepOf(L))); on(f.pixels(markOf(L)))
        if (rounds % 5 === 0 || !ring || !ring.on) on(f.pixels({ area: L.ringBox }))
        if (spray) on(f.pixels(cornerOf(L)))
        if (late > 100000 && !focus) on(f.find(...eagleOf(L)))
        if (fix || rounds % 8 === 0) on(f.pixels(dialOf(L)))
        if (late > 40000 && (!spray || late < 116000 || late > 135000) && (rounds % 2 === 0 || late > TUNE.late10) && !focus) on(f.find(...goldOf(L)))
      }
      let seen = null
      if (finger.h && ring && ring.on && !doubt && rounds % 5) { seen = await enemies(f, L); if (!seen.length) seen = null }
      if (!seen) {
        const was = ring; doubt = false
        ring = readRing(await f.pixels({ area: L.ringBox }), L)
        // 技能打的时候圆慢慢变空，看着像不在战斗，其实还在打
        const firing = spray && t - spray < (sprayed ? 12000 : 2500) && (!began || t - began - paused < 179500), cards = !ring.on && await choosing(f, L)
        if (ring.on) lastOn = t
        else if (!cards && finger.h && was && t - lastOn < (readyAt ? 1200 : 400) && began && t - began - paused < 178500) { ring = { ...was, on: true }; doubt = true }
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
              if (!cut && Date.now() - since > 500) { cut = Date.now(); try { const p = await g.cut([0, 0, L.w, L.h]); await p.save(DIR + "/卡-" + stamp + "-" + String(page).padStart(2, "0") + "-先.png"); await p.drop() } catch (e) { say("卡没存成：" + e.message) } }
              else if (cut && Date.now() - cut > 1500) { cut = Date.now(); try { const p = await g.cut([0, 0, L.w, L.h]); if (picked[page]) await picked[page].drop(); picked[page] = p } catch (e) { } }
              else if (cut) await save(1)
            }
            if (began) paused += Date.now() - t
            fix = { steps: cam.steps.slice(), snaps, tries: 0 }; snaps = []
            if (spray) { spray += Date.now() - t; shotAt += Date.now() - t }
            for (const a of memo) a.t += Date.now() - t
            sawTop += Date.now() - t; looksAt += Date.now() - t
            sawAt = Date.now()
            continue
          }
          if (began) { gone = gone || t; if (t - gone > (t - began - paused > 176000 ? 1000 : 5000)) break }
          await sleep(0.2)
          continue
        }
        gone = 0
        if (ring.full) { if (!readyAt) { readyAt = t; if (!spray && began) { took = Math.max(8000, t - began - paused - from0); say('技能充满，用了 ' + Math.round(took / 1000) + ' 秒') } } dim = 0 } else if (readyAt && ++dim >= 4) readyAt = 0
        if (spray && t - spray > 11500) { spray = 0; from0 = t - began - paused; readyAt = 0; say("技能打完") }
        seen = await enemies(f, L)
      }
      if (!began) { began = sawAt = t; say("开始，画面 " + f.width + "x" + f.height) }
      const left = 180 - (t - began - paused) / 1000, clock = Math.round(t - began - paused)
      if (!finger.h) {
        // 等够了再看一眼新画面才按，免得刚好弹出强化卡片时点到卡上
        if (got < finger.off + 160) continue
        try { await press(L); lost = 0 } catch (e) { if (clock > 170000 && lost > 5) break; if (!/松开|按下去/.test(e.message) || ++lost > 8) throw e; finger.h = null; await sleep(0.15) }
        big = null; continue
      }
      // 刚按下时画面在放大，位置不准
      if (got < finger.ready) continue
      if (seen.length) sawAt = got
      let eye = shown(got), quiet = eye.blur < 6
      const slide = (dx, dy) => { cam.x += dx; cam.y += dy; cam.steps = []; for (const q of [foes, bans, blown, gone4, memo]) for (const a of q) { a.x += dx; a.y += dy; if (a.path) for (const p of a.path) { p[1] += dx; p[2] += dy } } big = null; eye = shown(got); quiet = eye.blur < 6 }
      if (quiet && (fix || rounds % 8 === 0)) {
        const h = readDial(await f.pixels(dialOf(L)))
        let e = null
        if (h !== null) {
          const x = h * Math.PI / 180 / TURN
          if (north === null) { if (!fix) { norths.push(x - eye.x); if (norths.length >= 3) { north = norths.sort((a, b) => a - b)[norths.length >> 1]; say("罗盘对好了，开局朝向 " + Math.round(north * TURN * 180 / Math.PI) + " 度") } } }
          else { const all = 2 * Math.PI / TURN; e = ((x - north - eye.x) % all + all * 1.5) % all - all / 2 }
        }
        if (fix && (e !== null || ++fix.tries > 4)) {
          // 弹卡前那几下推，最后几下可能没算数。一下一下往回退，看退几下和罗盘、和弹卡前的敌人位置都对得上
          const now = seen.map(a => place(a, eye, L)), n = fix.steps.length; let top = -1e9, dx = 0, dy = 0, ox = 0, oy = 0
          for (let k = 0; k <= n; k++) {
            if (k) { ox -= fix.steps[n - k].x; oy -= fix.steps[n - k].y }
            const since = k ? fix.steps[n - k].t + 60 : 1e18; let old = null
            for (const q of fix.snaps) if (q.t <= since) old = q
            const same = old ? now.filter(a => old.a.some(b => Math.hypot(a.x + ox - b.x, a.y + oy - b.y) < 14)).length : 0
            const v = same / Math.max(1, Math.min(now.length, old ? old.a.length : 1)) * 2 - k * 0.05 + (e === null ? 0 : Math.abs(e - ox) < 45 ? 2 : -Math.min(4, Math.abs(e - ox) / 60))
            if (v > top) { top = v; dx = ox; dy = oy }
          }
          if (e !== null && Math.abs(e - dx) > 45) dx = e
          fix = null; wrong = null
          if (dx || dy) { slide(dx, dy); fixes++; say("选卡时推空了，方向改回来 " + Math.round(dx) + "," + Math.round(dy)) }
        } else if (!fix && e !== null) {
          // 平时每隔几张对一次，连着两次都差得多才改
          if (Math.abs(e) < 45) wrong = null
          else if (wrong !== null && Math.abs(wrong - e) < 25) { slide(e, 0); memo = []; wrong = null; fixes++; say("方向偏了，按罗盘改回来 " + Math.round(e)) }
          else wrong = e
        }
      }
      const bigOnes = eye => foes.filter(a => a.bigs > 2).map(a => ({ x: L.aim.x + (a.x - eye.x) / NEAR * L.u, y: L.aim.y + (a.y - eye.y) / NEAR * L.u }))
      const tops = clock > 100000 && !focus ? markTops(f, L, seen) : null, tenNow = !focus && clock > 40000 && (!spray || clock < 116000 || clock > 135000) && (rounds % 2 === 0 || clock > TUNE.late10)
      if (quiet) {
        // 看过几次的就少看，省时间留给刚出来的
        const known = new Map(seen.map(a => { const w = place(a, eye, L); let q = null, m = 25 * NEAR; for (const o of foes) { const d = Math.hypot(o.x - w.x, o.y - w.y); if (d < m) { m = d; q = o } } return [a, q ? (q.looked || 0) - (q === goal ? 1 : 0) : -2] }))
        const rest = Promise.all([tops, markAll(f, L, focus ? [] : seen.filter(a => known.get(a) < 4 || rounds % 8 === 0), clock, a => known.get(a))])
        if (tenNow) await markTen(f, L, seen, bigOnes(eye), rest)
        await rest
      } else {
        if (tenNow && eye.blur < 45 && foes.some(a => a.tens)) await markTen(f, L, seen, bigOnes(eye), tops)
        await tops
      }
      const now = seen.map(a => ({ ...place(a, eye, L), big: a.big, top: a.top, ten: a.ten }))
      const R = v => Math.round(v / NEAR)
      if (quiet && now.length) { snaps.push({ t: got, a: now }); while (got - snaps[0].t > 2500) snaps.shift() }

      // 大推以后画面该到位了，敌人却还在原来的地方：这次按下游戏没认
      if (big && got - big.t > 280) {
        const hits = (dx, dy) => big.seen.filter(a => now.some(b => Math.hypot(a.x + dx - b.x, a.y + dy - b.y) < 30 * NEAR)).length
        const moved = hits(0, 0), stuck = hits(big.x, big.y)
        if (stuck > 0 && stuck > moved * 2) {
          if (++deaf >= 3) { say("  没按上，重按"); again++; deaf = 0; cam.x -= big.x; cam.y -= big.y; cam.steps = []; await lift(); reset(); continue }
          continue
        }
        deaf = 0; big = null
      }
      listen(foes, seen, got, L)
      const before = foes
      foes = carry(foes, now, got, eye.blur)
      steady(foes); sort(foes)
      // 转走以后看不见的敌人先记着，回头没人打了再去找它们；镜头对着那边却没有，就忘掉
      const sees = (x, y) => Math.abs(x - eye.x) < 330 && y - eye.y > -120 && y - eye.y < 150
      for (const a of before) if (a.n > 2 && !a.wild && !foes.includes(a) && !sees(a.x, a.y)) memo.push({ x: a.x, y: a.y, vx: a.vx, vy: a.vy, t: a.t, top: a.tops > 1, big: a.bigs > 1 })
      const where = a => { const w = Math.min(got - a.t, 2500); return { x: a.x + clamp(a.vx * w, 150), y: a.y + clamp(a.vy * w, 120) } }
      memo = memo.filter(a => { const p = where(a); return got - a.t < (a.top ? 12000 : 9000) && !foes.some(b => Math.hypot(b.x - p.x, b.y - p.y) < 40) && !(quiet && sees(p.x, p.y)) })
      // 出怪时间表：谁在第几毫秒、哪个位置出现，什么级别，什么时候没了，准心压了它多久
      for (const a of foes) if (!a.born) a.born = [clock, Math.round(a.x), Math.round(a.y)]
      for (const a of before) if (a.n > 5 && !foes.includes(a)) list.push([...a.born, rank(a), clock - Math.round(t - a.t), Math.round(a.x), Math.round(a.y), Math.round(a.vx * 1e4), Math.round(a.vy * 1e4), Math.round(a.hit || 0)].join(" "))
      for (const a of foes) if (!a.told && a.tens > 1) { a.told = 1; say("×10 出来了，第 " + (clock / 1000).toFixed(1) + " 秒，位置 " + Math.round(a.x) + "," + Math.round(a.y)) }
      // ×10 该出来的时候留几张整图，打完再存，漏了能查原因
      if (shots.length < SHOTS.length && clock > SHOTS[shots.length] * 1000) try { shots.push([Math.round(clock / 1000), await f.cut([0, 0, L.w, L.h])]) } catch (e) { shots.push(null) }
      bans = bans.filter(b => t < b.till)
      // 提前走掉的那些，过一会儿回头看：不见了就是死了，下次再早一点；还在就是走早了，下次多压一会儿
      gone4 = gone4.filter(a => {
        const w = got - a.t
        if (w < 1450) return true
        const x = a.x + a.vx * w, y = a.y + a.vy * w
        if (w < 2600 && (!quiet || !sees(x, y))) return true
        if (w >= 2600) return false
        const q = LEARN(a.k), alive = foes.some(b => b.n > 3 && got - b.t < 120 && Math.hypot(b.x - x, b.y - y) < 40 * NEAR)
        if (alive) {
          q.bad++; q.hold = Math.min(Math.max(q.hold, a.hold) * TUNE.more, q.dur || 1e9); kills--
          const b = foes.find(b => b.n > 3 && Math.hypot(b.x - x, b.y - y) < 40 * NEAR); b.bar = 20; b.owed = got; bans = bans.filter(c => Math.hypot(c.x - b.x, c.y - b.y) > 45 * NEAR)
        } else { q.ok++; if (q.hold >= a.hold * 0.9) q.hold = Math.max(TUNE.floor, q.hold * TUNE.less) }
        return false
      })
      // 准心现在离它多远；要让准心压住它，镜头该去哪
      const from = a => Math.hypot(a.x - eye.x, a.y - eye.y) / NEAR
      const flying = a => Math.hypot(a.vx, a.vy) / NEAR > 0.05
      if (goal && got - goal.t < 40 && flying(goal) && eye.blur < 30 && from(goal) < 90) {
        const dt = Math.min(150, got - (goal.at || got)), c = 45 * NEAR
        goal.ix = clamp((goal.ix || 0) * Math.exp(-dt / 1500) + (goal.x - eye.x) * dt / TUNE.chase, c); goal.iy = clamp((goal.iy || 0) * Math.exp(-dt / 1500) + (goal.y - eye.y) * dt / TUNE.chase, c)
      }
      if (goal) goal.at = got
      const want = a => { const w = Math.min(t - a.t, 220) + TUNE.lag + TUNE.ease + TUNE.lead + (from(a) > 80 ? TUNE.far : 0); const go = flying(a); return { x: a.x + (go && TUNE.raw ? a.rx : a.vx) * w + (go ? a.ix || 0 : 0), y: a.y + (go && TUNE.raw ? a.ry : a.vy) * w + (go ? a.iy || 0 : 0) } }

      // 准心下面的血条
      const mark = await readMark(f, L)
      if (goal && mark[0] > 230) goal.hit = (goal.hit || 0) + Math.min(200, got - (goal.seenAt || got))
      if (goal) goal.seenAt = got
      looks++; beats++; spent += Date.now() - t; if (mark[0] > 150) red++
      if (spray) {
        if (firingNow(await f.pixels(cornerOf(L)))) { if (!sprayed) say("技能放出去了，第 " + tries + " 下"); sprayed = true; boxAt = t; tries = 0 }
        // 中队出场有动画，点第一下常常只是把动画点掉。没看到红角框就马上再按
        else if (!sprayed && t - shotAt > TUNE.retry) { say("没放出去，马上再按"); spray = 0 }
        else if (sprayed && t - boxAt > 1200 && t - spray > 5000) { spray = 0; from0 = t - began - paused; readyAt = 0; say("技能打完") }
      }
      const banned = a => bans.some(b => Math.hypot(a.x - b.x, a.y - b.y) < (b.wide || 32) * NEAR)
      // ×10 每局差不多在这几段时间出来，这时候优先打中间的，两边都看得见
      const wait10 = TENS.find(([a, b]) => clock > a && clock < b), mid = home + (wait10 ? wait10[2] : 0)
      const fit = a => got - a.t < (a.tens > 1 ? 800 : 200) && !banned(a) && Math.abs(a.y) <= TUNE.top + 5 && Math.abs(a.x - home) < TUNE.side
      const drop = (ms, wide) => { blown.push({ x: goal.x, y: goal.y, t: got }); if (blown.length > 6) blown.shift(); bans.push({ x: goal.x, y: goal.y, till: t + ms, wide }); goal = null }
      const shaky = a => a.n < 4 && blown.some(b => got - b.t < 1100 && Math.hypot(a.x - b.x, a.y - b.y) < TUNE.bits * NEAR)
      const crowd = a => foes.reduce((n, b) => n + (got - b.t < 300 ? Math.max(0, 1 - Math.hypot(a.x - b.x, a.y - b.y) / NEAR / 260) : 0), 0)
      const storm = spray && (sprayed || t - shotAt < 500) && t - spray < 11300
      if (goal && (!foes.includes(goal) || (goal.gone > TUNE.miss && quiet))) {
        // 准心压着的地方不红了、三角也没了：打死了，别再认回它的残影
        if (foes.includes(goal) && (from(goal) < 45 || goal.lit) && mark[0] < 100) { kills++; drop(1500) }
        else if (!(foes.includes(goal) && goal.tens > 1 && !storm)) { goal = null; kills++ }
      }
      const others = goal ? foes.filter(a => a !== goal && a.n > 1 && fit(a)) : []
      if (goal && from(goal) < 45 && !storm) {
        const bar = mark[1], had = goal.bar || 0, hot = mark[0], close = from(goal) < 18
        const k = kind(goal)
        if (hot > 230 && !goal.full) goal.full = bar + mark[2] > 60 && bar > 68 ? 1 : -1
        // 刚才还压得红红的，准心没挪却连着两次不红：死了，不管血条位置上还剩什么
        if (hot > 230) { goal.lit = 1; goal.out = 0; goal.peak = Math.max(goal.peak || 0, hot) } else if (goal.lit && hot < Math.min(TUNE.glow, goal.peak * 0.45) && close && quiet) goal.out = (goal.out || 0) + 1
        // 刚才还在掉血，现在准心不红、血条也没了：打死了，三角只是残影，马上换人
        if (rank(goal) === 2) { if (hot > 100) { goal.blank = 0; topTime += Math.min(200, got - (goal.last || got)) } else if (close && quiet) { goal.blank = goal.blank || got; if (got - goal.blank > 600) drop(400) } if (goal) goal.last = got }
        else if (goal.out >= (had && had < 25 ? 1 : TUNE.out)) {
          // 亲眼看着它死的：记下从锁上到死一共多久
          if (k && goal.full === 1 && goal.hit) { const q = LEARN(k); q.dur = q.seen ? q.dur * 0.6 + goal.hit * 0.4 : goal.hit; q.seen++; if (q.hold > q.dur || !q.hold && q.seen > 1) q.hold = q.dur * (k === '机' ? TUNE.start : TUNE.startS) }
          kills++; drop(1200)
        }
        else if (TUNE.early && k && learn[k] && learn[k].hold && goal.full === 1 && hot > 230 && goal.hit >= Math.max(TUNE.floor, learn[k].hold) && !(goal.hit > (learn[k].first || 600) + 130 && bar > 45) && others.some(a => !a.wild && !ship(a) || k !== "机")) {
          gone4.push({ x: goal.x, y: goal.y, vx: goal.vx, vy: goal.vy, t: got, k, hold: goal.hit }); kills++; drop(TUNE.away)
        }
        else if (had && hot < 60 && bar + mark[2] < 4 && quiet && (close || ++goal.cold > 1)) { kills++; drop(1200) }
        else {
          if (hot >= 60 || bar > 3) goal.cold = 0
          if (hot > 150) { if (!goal.since || had - bar > 1) goal.since = got; if (k && had > 68 && bar < had - 6 && bar > 3 && goal.hit) { const q = LEARN(k); q.first = q.first ? q.first * 0.7 + goal.hit * 0.3 : goal.hit } if (bar > 3) goal.bar = bar }
          // 一直压着却不变红：残影或者被挡住了。变红却一直不掉血也别死磕，鹰徽和 ×10 看不到血条，多给点时间
          else if (close && quiet) { goal.blank = goal.blank || got; goal.dull = (goal.dull || 0) + 1; if (hot < 60 && !goal.lit ? goal.dull >= 3 && got - goal.blank > 90 : got - goal.blank > 180) drop(1500) }
          // 准心红着却从来没有血条的，不是敌人
          if (goal && rank(goal) > 2 && quiet && from(goal) < 25) { if (hot > 60 && bar + mark[2] < 9 && (goal.bar || 0) < 9) { goal.fake = goal.fake || got; if (got - goal.fake > TUNE.fake) drop(4000) } else goal.fake = 0 }
          if (goal && hot > 150) { goal.blank = 0; goal.dull = 0; if (others.length && got - goal.since > (rank(goal) === 2 ? 1e9 : rank(goal) < 3 ? 6000 : TUNE.stuck)) drop(1500) }
        }
      }
      // B 级血太厚，只有没别人可打才打它；×10 和鹰徽出来马上换过去
      if (goal && !storm && (t - chosen > TUNE.keep || rank(goal) > 3) && others.some(a => rank(a) < rank(goal) && !shaky(a) && (rank(a) < 3 || a.looked >= TUNE.switchB)) && !(rank(goal) === 4 && goal.bar && goal.bar < 12)) goal = null
      if (goal && !storm && t - chosen > TUNE.keep && ship(goal) && !(goal.bar && goal.bar < 50)) {
        let q = null; for (const a of others) if (plane(a) && !a.wild && !shaky(a) && (!q || from(a) < from(q))) q = a
        if (q && from(q) < 900) { goal = q; goal.since = goal.blank = goal.cold = 0 }
      }
      if (storm) {
        // 技能准心是个大方框，准心数值平时在 150 左右，压住人会到 240 以上。压上去却没到，就是残影
if (goal && goal.tops < 2 && quiet && from(goal) < 22) {
          if (mark[0] > 230) { goal.blank = 0; goal.lit = 1 }
          else { goal.blank = goal.blank || got; if (got - goal.blank > (goal.lit ? TUNE.burst : 120)) { kills++; drop(900, goal.lit ? TUNE.wide : 32) } }
        }
        const worth = a => a.tops > 1 ? 400 : rank(a) === 1 ? 60 : rank(a) === 4 ? 4 : 12.5
        const value = a => {
          let v = worth(a)
          for (const b of foes) if (b !== a && ok(b)) { const d = Math.hypot(a.x - b.x, a.y - b.y) / NEAR; if (d < 85) v += worth(b) * (rank(b) === 4 ? 0.4 : 0.8) }
          return v / ((rank(a) === 4 ? 1 : 0.4) + 0.2 + from(a) / 4000 + (a.n < 2 ? 0.15 : 0))
        }
        const ok = a => got - a.t < 200 && !a.wild && !shaky(a) && !(a.gone && a.n < 2) && !banned(a) && Math.abs(a.y) <= TUNE.top + 5 && Math.abs(a.x - home) < TUNE.side
        let top = null, m = 0
        for (const a of foes) if (ok(a)) { const v = value(a); if (v > m) { m = v; top = a } }
        if (top && top !== goal && (!goal || (goal.tops > 1 ? value(goal) * 4 < m : value(goal) * 2.2 < m || top.tops > 1))) { goal = top; goal.since = goal.blank = goal.cold = 0 }
      }
      if (!goal) {
        let best = Infinity
        for (const a of foes) if (fit(a) && !a.wild && !(a.gone && a.n < 2) && !shaky(a)) { const c = rank(a) * 1e5 + from(a) + TUNE.home * (wait10 ? TUNE.mid : 1) * Math.max(0, Math.abs(a.x - mid) - (wait10 ? 200 : 120)) / NEAR + TUNE.high * Math.max(0, Math.abs(a.y) - 300) / NEAR + (a.n < 2 || a.looked < 2 ? TUNE.fresh : 0) - (a.owed && got - a.owed < 8000 ? 600 : a.bar && a.bar < 60 ? TUNE.hurt : 0) + (ship(a) ? TUNE.ship : 0) + (sweep && t - sweep.t < 1500 && (a.x - eye.x) * sweep.x + (a.y - eye.y) * sweep.y < -0.3 * from(a) * NEAR ? Math.min(TUNE.sweep, from(a) * 0.5) : 0); if (c < best) { best = c; goal = a } }
        if (goal) { goal.since = 0; goal.blank = 0; goal.cold = 0 }
      }
      if (goal !== held) { held = goal; chosen = t }
      data.push([clock, Math.round(t - got), finger.x, finger.y, Math.round(cam.x), Math.round(cam.y), Math.round(TUNE.lag), eye.blur.toFixed(0), "|", goal ? R(goal.x - eye.x) + "," + R(goal.y - eye.y) + "," + goal.n + ",级" + rank(goal) : "-", "|", mark.join(" "), "|", foes.slice(0, 14).map(a => R(a.x - eye.x) + "," + R(a.y - eye.y) + (a.bigs > 1 ? "B" : "") + (a.tops > 1 ? "T" : "") + (a.tens > 1 ? "X" : "")).join(" ")].join(" "))
      if (t - told > 3000) { const pace = Math.round((t - told) / Math.max(1, beats)), work = Math.round(spent / Math.max(1, beats)); beats = spent = 0; told = t; say(Math.round(clock / 1000) + "秒 敌人" + foes.length + " 准心红 " + Math.round(100 * red / looks) + "% 推 " + pushes + " 打掉约 " + kills + " 充能 " + Math.round(ring.charge * 100) + "% 抬头 " + Math.round(cam.y) + " 延迟 " + Math.round(TUNE.lag) + " 每张 " + pace + "/看 " + work + " 压中队 " + (topTime / 1000).toFixed(1) + Object.keys(learn).map(k => " " + k + Math.round(learn[k].dur) + "→" + Math.round(learn[k].hold) + "(" + learn[k].ok + "/" + learn[k].bad + ")").join("")) }

      // 技能：黄色鹰徽中队压在准心上就放；快结束还没等到就直接放
      if (readyAt && !spray && t - shotAt > (tries ? 0 : 2000) && (goal || tries)) {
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
      if (clock > 118000 && quiet && !(goal && rank(goal) < 3) && t - sawTop > 350) {
        let near = null; for (const a of memo) if (a.top && got - a.t < 12000 && Math.abs(where(a).x - home) < 650 && (!near || a.t > near.t)) near = a
        if (near) { const p = where(near); memo.splice(memo.indexOf(near), 1); goal = null; peek = t + 380; looksAt = t; await go(p.x, clamp(p.y, 250)); continue }
        if (storm && t - looksAt > 420 && scans < TUNE.scans) { scans++; looksAt = t; goal = null; peek = t + 380; side = -side; await go(home + side * 330, 0); continue }
      }
      if (t < peek && !(goal && rank(goal) < 3)) { goal = null; continue }
      if (TUNE.leaveB && goal && rank(goal) === 4 && !storm && quiet && !(goal.bar && goal.bar < 25)) {
        let near = null; for (const a of memo) if (!a.big && got - a.t < 6000 && Math.abs(where(a).x - home) < 650 && (!near || a.t > near.t)) near = a
        if (near) { const p = where(near); memo.splice(memo.indexOf(near), 1); goal = null; peek = t + 300; await go(p.x, clamp(p.y, 250)); continue }
      }
      if (goal) {
        heading = null
        const w = want(goal)
        if (storm && !flying(goal)) { let sx = 0, sy = 0, n = 0; for (const b of foes) if (b !== goal && got - b.t < 150 && !banned(b)) { const d = Math.hypot(b.x - goal.x, b.y - goal.y) / NEAR; if (d < 100) { sx += b.x - goal.x; sy += b.y - goal.y; n++ } } if (n) { w.x += clamp(sx / (n + 1), 20 * NEAR); w.y += clamp(sy / (n + 1), 20 * NEAR) } }
        const off = Math.hypot(w.x - cam.x, clamp(w.y, TUNE.top) - cam.y) / NEAR
        // 画面还在转时量得不准，差得不多就先别修
        const calm = !flying(goal) && mark[0] > 230 ? 20 : TUNE.still
        // 停稳了连着两张都偏同一边，就一次补准；只偏一张多半是量歪了，不动，免得来回晃
        const rest = cam.steps.length ? got - cam.steps[cam.steps.length - 1].t : 1e9, ex = w.x - cam.x, ey = clamp(w.y, TUNE.top) - cam.y
        const skew = quiet && off > TUNE.trim && rest > TUNE.lag + TUNE.ease * TUNE.wait, twice = skew && goal.skew && ex * goal.skew[0] + ey * goal.skew[1] > 0.7 * off * NEAR * Math.hypot(...goal.skew)
        goal.skew = skew ? [ex, ey] : null
        if (off > calm + eye.blur * 0.7 || twice) { goal.skew = null; await go(w.x, w.y) }
        else if (t - finger.at > 1500) await still()
        continue
      }
      // 没红三角：停一下，再看雷达往哪边转，顺便把头放平
      if (got - sawAt < TUNE.patience) continue
      // 等 ×10 的时候没人可打，就转回正中间
      if (quiet) {
        // 先找刚才看见过、还没打的，再看这时候该来人的方向
        let near = null, m = Infinity
        for (const a of memo) { const p = where(a), d = Math.hypot(p.x - cam.x, p.y - cam.y); if (d < m) { m = d; near = p } }
        const soon = COMING.find(([a, b]) => clock >= a && clock < b)
        const spot = near || (soon && got - sawAt < 6000 && { x: home + soon[2], y: soon[3] })
        if (spot && Math.hypot(spot.x - cam.x, clamp(spot.y, TUNE.top) - cam.y) > 60) { await go(spot.x, clamp(spot.y, 250)); continue }
        if (spot && got - sawAt < 2500) { if (t - finger.at > 1500) await still(); continue }
      } else if (memo.length) continue
      if (wait10) {
        if (!quiet) continue
        if (Math.hypot(cam.x - mid, cam.y) > 25) { await go(mid, 0); continue }
        // 守在中间却一直没人，雷达上敌人又全在别处：多半是有人碰了屏幕，镜头被转走了。敌人最多的地方就是真正的中间
        const spots = await radar(f, L), far = densest(spots, L)
        if (north === null && far && got - sawAt > 700 && Math.abs(far.a) > 0.45 && !spots.some(a => Math.abs(a.a) < 0.35)) { home = cam.x + far.a / TURN; say("镜头被碰偏了，找回中间"); await go(home, 0) }
        else if (t - finger.at > 1500) await still()
        continue
      }
      const d = densest(await radar(f, L), L)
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
  say("这一局结束：准心红 " + Math.round(100 * red / Math.max(1, looks)) + "%，推了 " + pushes + " 次，打掉约 " + kills + " 个，重按 " + again + " 次，方向改了 " + fixes + " 次")
  print("正在存记录和图，先别关")
  // 出怪表单独存一份小的，一行八个
  const table = []; while (list.length) table.push(list.splice(0, 8).join(" / "))
  for (let k = 0; k * 40 < table.length; k++) try { await fds("file write " + quote(DIR + "/出怪-" + stamp + "-" + k + ".txt") + " " + quote(table.slice(k * 40, k * 40 + 40).join("\n"))) } catch (e) { say("出怪表没存成：" + e.message) }
  await save()
  for (const q of shots) if (q) try { await q[1].save(DIR + "/图-" + stamp + "-" + q[0] + "秒.png"); await q[1].drop() } catch (e) { say("图没存成：" + e.message); await save(); break }
  for (const k in picked) try { await picked[k].save(DIR + "/卡-" + stamp + "-" + String(k).padStart(2, "0") + "-后.png"); await picked[k].drop() } catch (e) { break }
  print("记录存在 下载/FDS-AimAI")
}
await play()
