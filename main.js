// SPDX-License-Identifier: Apache-2.0
// FDS-AimAI：自动玩「射击演练」一局。识别敌人、滑动瞄准、放充能霰弹、选强化。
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
async function enemies(f, L) {
  const hits = await f.find("#ac4040", { near: 46, min: Math.round(14 * L.u * L.u), limit: 300 })
  const out = hits.filter(a => a.size >= 60 * L.u * L.u && isMarker(L, a)).map(a => ({ x: a.x, y: a.y }))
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
// B 级敌人头上有黄色菱形：血厚，分只有两三倍，不划算
async function markBig(f, L, seen) {
  if (!seen.length) return
  const gold = await f.find("#e8a010", { near: 50, min: Math.round(50 * L.u * L.u), limit: 120 })
  for (const a of seen) a.big = gold.some(g => {
    const w = (g.right - g.left) / L.u
    return w > 14 && w < 56 && Math.abs(g.x - a.x) < 16 * L.u && a.y - g.y > 20 * L.u && a.y - g.y < 64 * L.u
  })
}
// 准心附近：准心变红的点数，敌人血条红的和白的（刚掉的血）各多长
async function readMark(f, L) {
  const box = [L.aim.x - 70 * L.u, L.aim.y - 95 * L.u, L.aim.x + 70 * L.u, L.aim.y + 24 * L.u].map(Math.round), p = await f.pixels({ area: box })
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
// 头上有黄色鹰徽的编队，分数高得多，先打。徽章在目标左上方固定的地方
async function markElite(f, L, seen) {
  if (!seen.length) return
  const badge = await f.find("#f2d918", { near: 34, min: Math.round(150 * L.u * L.u), limit: 60, area: [0, 95 * L.u, L.w, L.h * 0.92].map(Math.round) })
  for (const a of seen) a.top = false
  for (const g of badge) {
    const w = (g.right - g.left) / L.u, h = (g.bottom - g.top) / L.u
    if (w < 26 || w > 62 || h < 12 || h > 50) continue
    let best = null, c = 50 * L.u
    for (const a of seen) { const d = Math.hypot(a.x - g.x - 110 * L.u, a.y - g.y - 138 * L.u); if (d < c) { c = d; best = a } }
    if (best) best.top = true
  }
}
// ×10 目标：头上的亮黄星星菱形，里面是黑底。B 级的菱形是透明的，强光下也会变亮黄，靠里面黑不黑来分
// 它下面的三角常和尾焰连成一片认不出来，所以先认徽章，目标就在星星正下方 42 的地方
async function markTen(f, L, seen) {
  for (const a of seen) a.ten = false
  const gold = (await f.find("#e8d351", { near: 40, min: Math.round(24 * L.u * L.u), limit: 60, area: [100 * L.u, 40 * L.u, L.w, L.h * 0.9].map(Math.round) }))
    .filter(g => { const w = (g.right - g.left) / L.u, h = (g.bottom - g.top) / L.u; return w > 8 && w < 30 && h > 7 && h < 23 && !(g.x < 460 * L.u && g.y < 450 * L.u) }).slice(0, 10)
  for (const g of gold) {
    const box = [g.x - 34 * L.u, g.y - 22 * L.u, g.x + 34 * L.u, g.y + 22 * L.u].map(Math.round), p = await f.pixels({ area: box })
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
    const x = g.x, y = g.y + 42 * L.u, low = await f.pixels({ area: [x - 18 * L.u, y - 18 * L.u, x + 18 * L.u, y + 18 * L.u].map(Math.round) })
    let red = 0
    for (let q = 0; q < low.data.length; q += 4) if (low.data[q] > 115 && low.data[q] - low.data[q + 1] > 50 && low.data[q] - low.data[q + 2] > 40) red++
    if (red < 0.13 * low.data.length / 4) continue
    let a = seen.find(a => Math.hypot(a.x - x, a.y - y) < 22 * L.u)
    if (!a) { a = { x, y, big: false, top: false }; seen.push(a) }
    a.ten = true; a.big = false
  }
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
  return { on: all > 0 && (grey + gold) / all >= 0.6, charge, full: charge >= 0.84 }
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
// 激光的热量条：准心两边的弧，白、黄是在开火，变红是过热停火，要凉到底才再开
async function readHeat(f, L) {
  const p = await f.pixels({ area: [L.aim.x + 176 * L.u, L.aim.y + 148 * L.u, L.aim.x + 214 * L.u, L.aim.y + 186 * L.u].map(Math.round) })
  let red = 0, white = 0
  for (let i = 0; i < p.data.length; i += 4) {
    const r = p.data[i], g = p.data[i + 1], b = p.data[i + 2]
    if (r > 130 && g < 90 && b < 90) red++; else if (Math.min(r, g, b) > 185) white++
  }
  return red > white && red > 25 * L.u * L.u ? "过热" : white > 25 * L.u * L.u ? "开火" : ""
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

// ---- 转了多少：比较滑动前后的星星 ----
async function stars(f, L) {
  const k = 4 * L.u
  const box = [L.w * 0.2, L.h * 0.15, L.w * 0.97, L.h * 0.86].map(Math.round)
  const w = Math.round((box[2] - box[0]) / k), h = Math.round((box[3] - box[1]) / k)
  const p = await f.pixels({ area: box, width: w, height: h }), d = p.data
  const v = new Uint8Array(w * h)
  for (let i = 0, q = 0; i < w * h; i++, q += 4) {
    const r = d[q], g = d[q + 1], b = d[q + 2]
    v[i] = r - b > 40 ? 0 : r < g ? (r < b ? r : b) : (g < b ? g : b)
  }
  const found = [], cx = (L.aim.x - box[0]) / k, cy = (L.aim.y - box[1]) / k
  // 激光的热量条画在准心外面一圈，不会跟着镜头动，要避开
  const hud = (MAIN === "离子" ? 300 : 112) / 4
  for (let y = 3; y < h - 3; y++) for (let x = 3, i = y * w + 3; x < w - 3; x++, i++) {
    const c = v[i]
    if (c < 40 || c < v[i - 1] || c < v[i - w] || c <= v[i + 1] || c <= v[i + w]) continue
    // 四周八个方向都要暗，长条的弹道和光束就不会混进来
    const m = Math.max(v[i - 3], v[i + 3], v[i - 3 * w], v[i + 3 * w], v[i - 2 * w - 2], v[i - 2 * w + 2], v[i + 2 * w - 2], v[i + 2 * w + 2])
    if (c - m > 12 && (x - cx) ** 2 + (y - cy) ** 2 > hud * hud) found.push({ x: x * k, y: y * k, s: c - m })
  }
  found.sort((a, b) => b.s - a.s)
  // 每一小块最多留 3 个，免得都挤在船身上
  const cell = new Map(), out = []
  for (const p of found) {
    const c = Math.floor(p.x / (160 * L.u)) * 100 + Math.floor(p.y / (160 * L.u)), n = cell.get(c) || 0
    if (n < 3) { cell.set(c, n + 1); out.push({ x: p.x + box[0], y: p.y + box[1], s: p.s }) }
    if (out.length >= 110) break
  }
  return out
}
// 两帧之间镜头实际转了多少：只在猜的位移附近找，票最集中的就是。a、b 已经换成角度
function hop(a, b, guess, L, reach = 420) {
  const bin = 9 * L.u, far = reach * L.u, votes = new Map()
  let top = 0, at = null
  for (const p of a) for (const q of b) {
    const dx = q.x - p.x, dy = q.y - p.y
    if (Math.abs(dx - guess.x) > far || Math.abs(dy - guess.y) > far) continue
    if (p.s > q.s * 2.2 || q.s > p.s * 2.2) continue
    const k = Math.round(dx / bin) * 4096 + Math.round(dy / bin), n = (votes.get(k) || 0) + 1
    votes.set(k, n)
  }
  const sum = k => { let n = 0; for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) n += votes.get(k + i * 4096 + j) || 0; return n }
  const list = []
  for (const [k, n] of votes) if (n > 1 || a.length < 12) { const m = sum(k); list.push([k, m]); if (m > top) { top = m; at = k } }
  if (at === null) return null
  const bx = Math.round(at / 4096), by = at - bx * 4096
  let next = 0
  for (const [k, m] of list) { const x = Math.round(k / 4096), y = k - x * 4096; if (m > next && (Math.abs(x - bx) > 3 || Math.abs(y - by) > 3)) next = m }
  if (top < 5 || top < next * 1.4) return null
  let sx = 0, sy = 0, n = 0
  for (const p of a) for (const q of b) {
    const dx = q.x - p.x, dy = q.y - p.y
    if (Math.abs(dx - bx * bin) <= bin * 1.5 && Math.abs(dy - by * bin) <= bin * 1.5) { sx += dx; sy += dy; n++ }
  }
  return { x: sx / n, y: sy / n, n: top, next }
}

// 猜镜头转了 m：有几成星星对得上，有几成敌人对得上。星星太稀或拖影时会认错，敌人飞得慢，正好用来核对
function agree(m, a, b, foes, spots, L) {
  let n = 0, sx = 0, sy = 0
  for (const p of a) {
    let best = null, e = 12 * L.u
    for (const q of b) { const d = Math.max(Math.abs(q.x - p.x - m.x), Math.abs(q.y - p.y - m.y)); if (d < e && p.s < q.s * 2.2 && q.s < p.s * 2.2) { e = d; best = q } }
    if (best) { n++; sx += best.x - p.x; sy += best.y - p.y }
  }
  let k = 0
  for (const f of foes) if (spots.some(q => Math.hypot(q.x - f.x - m.x, q.y - f.y - m.y) < 40 * L.u)) k++
  const S = n / Math.max(6, Math.min(a.length, b.length)), E = foes.length ? k / foes.length : 0
  return { score: S + E * Math.min(1, foes.length / 3), n, k, S, E, x: n > 3 ? sx / n : m.x, y: n > 3 ? sy / n : m.y }
}
// 两帧里的敌人两两相减，凑得最多的几个位移也拿来当候选
function herd(foes, spots, L) {
  const votes = new Map(), bin = 40 * L.u
  for (const f of foes) for (const q of spots) { const k = Math.round((q.x - f.x) / bin) + "," + Math.round((q.y - f.y) / bin), v = votes.get(k) || { n: 0, x: 0, y: 0 }; v.n++; v.x += q.x - f.x; v.y += q.y - f.y; votes.set(k, v) }
  return [...votes.values()].filter(v => v.n > 1).sort((a, b) => b.n - a.n).slice(0, 2).map(v => ({ x: v.x / v.n, y: v.y / v.n }))
}
// 屏幕上的点换成角度，再乘回焦距。转视角时边缘比中间动得多，换成角度后各处才一样
const bend = (p, L, F) => {
  const x = p.x - L.aim.x, y = p.y - L.aim.y
  return { x: Math.atan(x / F) * F, y: Math.atan(y / Math.hypot(x, F)) * F }
}
// 亮度差不多的星星两两投票，票多的几个位移再逐个核对：有多少星星真的在该在的地方
function vote(before, after, bin) {
  const votes = new Map()
  for (const a of before) for (const b of after) {
    if (Math.abs(a.s - b.s) > 0.45 * Math.max(a.s, b.s)) continue
    const key = Math.round((b.x - a.x) / bin) * 4096 + Math.round((b.y - a.y) / bin)
    votes.set(key, (votes.get(key) || 0) + 1)
  }
  const tops = [...votes].sort((a, b) => b[1] - a[1]).slice(0, 30)
  const got = []
  for (const [key] of tops) {
    let x = Math.round(key / 4096), y = (key - x * 4096) * bin, n = 0
    x *= bin
    for (let round = 0; round < 2; round++) {
      let sx = 0, sy = 0; n = 0
      for (const a of before) {
        let d = bin * 0.9, hit = null
        for (const b of after) {
          const e = Math.hypot(b.x - a.x - x, b.y - a.y - y)
          if (e < d && Math.abs(a.s - b.s) <= 0.45 * Math.max(a.s, b.s)) { d = e; hit = b }
        }
        if (hit) { sx += hit.x - a.x; sy += hit.y - a.y; n++ }
      }
      if (n) { x = sx / n; y = sy / n }
    }
    got.push({ x, y, n })
  }
  got.sort((a, b) => b.n - a.n)
  if (!got.length) return { x: 0, y: 0, best: 0, second: 0 }
  const other = got.find(v => Math.hypot(v.x - got[0].x, v.y - got[0].y) > bin * 3)
  return { x: got[0].x, y: got[0].y, best: got[0].n, second: other ? other.n : 0 }
}
// 不知道游戏的视野有多宽，几种都试，哪种对得最齐就用哪种
function shift(before, after, L) {
  let top = null
  for (const k of [0.4, 0.5, 0.6, 0.75, 1, 1.3, 1.7]) {
    const F = L.w * k
    const v = vote(before.map(p => ({ ...bend(p, L, F), s: p.s })), after.map(p => ({ ...bend(p, L, F), s: p.s })), 14 * L.u)
    if (!top || v.best - v.second > top.best - top.second) top = { ...v, k }
  }
  return top && ((top.best >= 10 && top.best >= top.second * 1.35) || (top.best >= 7 && top.best >= top.second * 2.5)) ? top : null
}

// ---- 选谁 ----
// 在两帧之间没动视角的情况下，按最近的配对估计每个敌人的速度（像素/毫秒）
function withSpeed(now, old, ms, L, mx = 0, my = 0) {
  return now.map(a => {
    let best = null, d = 70 * L.u
    for (const o of old) { const b = { x: o.x + mx, y: o.y + my }, e = Math.hypot(a.x - b.x, a.y - b.y); if (e < d) { d = e; best = b } }
    if (!best || ms < 20) return { ...a, vx: 0, vy: 0 }
    return { ...a, vx: (a.x - best.x) / ms, vy: (a.y - best.y) / ms }
  })
}
function pickTarget(list, lead, L, keep) {
  const far = 150 * L.u
  const later = list.map(a => ({ x: a.x + Math.max(-far, Math.min(far, a.vx * lead)), y: a.y + Math.max(-far, Math.min(far, a.vy * lead)) }))
  let best = null, cost = Infinity
  for (const a of later) {
    const near = later.filter(b => b !== a && Math.hypot(a.x - b.x, a.y - b.y) < 170 * L.u).length
    let c = Math.hypot(a.x - L.aim.x, a.y - L.aim.y) - Math.min(3, near) * 90 * L.u
    if (keep && Math.hypot(a.x - keep.x, a.y - keep.y) < 150 * L.u) c -= 120 * L.u
    if (c < cost) { cost = c; best = a }
  }
  return best
}

// ---- 强化怎么选 ----
// 文字识别常把几个字认错，先改回来
const tidy = t => t.replace(/増/g, "增").replace(/仿害/g, "伤害").replace(/件随/g, "伴随").replace(/堤升|教提升/g, "提升").replace(/井跟/g, "并跟").replace(/单药数/g, "弹药数").replace(/火泡|火饱/g, "火炮").replace(/激光/g, "离子激光")
// 自己带的主武器是哪一类。开始时在菜单里选
// 打法参数，单位：毫秒、画面单位
const TUNE = { wait: 700, stuck: 2500, speed: 600, fresh: 60, patience: 450, still: 7, d0: 90, d1: 230, cold: 130, hold: 220, lag: 170, ease: 5 }
let MAIN = "火炮"
function splitCards(ocr, L) {
  const out = ["", "", ""]
  for (const line of ocr.split("\n")) {
    const m = /^(.*?)\s+(\d+),(\d+)$/.exec(line)
    if (!m || +m[3] < 230 * L.u || +m[3] > 940 * L.u) continue
    const k = L.cards.findIndex(x => Math.abs(+m[2] - x) < 280 * L.u)
    if (k >= 0) out[k] += m[1] + " "
  }
  return out.map(t => tidy(t.replace(/\s+/g, "")))
}

// ---- 动手 ----
let quickSwipe = true
async function swipe(x1, y1, x2, y2) {
  const c = "screen swipe " + [x1, y1].map(Math.round).join(",") + " " + [x2, y2].map(Math.round).join(",")
  if (quickSwipe) {
    try { await fds(c + " --quick"); return } catch (e) {
      // 只有「不认识 --quick」才换慢的写法；被拒绝、没权限这类照原样报出来
      if (!/quick/.test(e.message)) throw e
      quickSwipe = false
      print("这个版本的 FDS 滑动没有快速模式，每次滑动约 2 秒，瞄准会很慢。")
    }
  }
  await fds(c)
}
const clamp = (v, m) => Math.max(-m, Math.min(m, v))

const middle = l => l.slice().sort((a, b) => a - b)[l.length >> 1]

// 开局先试滑四下，量出方向、灵敏度，以及松手后画面多久恢复。
// 按住屏幕时画面会放大，松手才慢慢缩回来，没缩完就量会全错
async function calibrate(cam, hand, say) {
  const got = { x: [], y: [] }, waits = [], shots = []
  for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    await sleep(0.5)
    const f = await cam.next(), L = layout(f.width, f.height)
    if (!readRing(await f.pixels({ area: L.ringBox }), L).on) { say("试滑中断：不在战斗画面"); break }
    L.focus = hand.focus * L.w
    const dx = sx * 220 * L.u, dy = sy * 170 * L.u
    const before = await stars(f, L)
    if (shots.length < 4) shots.push(await f.cut([0, 0, f.width, f.height]))
    await swipe(L.hand.x - dx / 2, L.hand.y - dy / 2, L.hand.x + dx / 2, L.hand.y + dy / 2)
    const from = Date.now(), seen = []
    while (Date.now() - from < 1000) { const g = await cam.next(); seen.push({ ms: Date.now() - from, p: await stars(g, L), g }) }
    const last = seen[seen.length - 1], m = shift(before, last.p, L)
    if (shots.length < 4) try { shots.push(await last.g.cut([0, 0, last.g.width, last.g.height])) } catch (e) { say("没留下截图：" + e.message) }
    // 从后往前找，第一帧和最后一帧对不上的地方，就是还没恢复的时候
    let ms = seen[0].ms
    for (let i = seen.length - 2; i >= 0; i--) {
      const d = shift(seen[i].p, last.p, L)
      if (!d || Math.hypot(d.x, d.y) > 9 * L.u) { ms = seen[i + 1].ms; break }
    }
    waits.push(ms)
    say("试滑 " + Math.round(dx) + "," + Math.round(dy) + " → " + (m ? "画面动了 " + Math.round(m.x) + "," + Math.round(m.y) + "（对上 " + m.best + "/" + before.length + " 颗星，次好 " + m.second + "，视野 " + m.k + "）" : "没量出来，星星 " + before.length + "/" + last.p.length) + "，稳定用了 " + ms + " 毫秒，" + seen.length + " 帧")
    if (!m) continue
    hand.focus = m.k
    const v = sx ? m.x / dx : m.y / dy
    if (Math.abs(v) > 0.05 && Math.abs(v) < 10) got[sx ? "x" : "y"].push(v)
  }
  // 两次方向相反说明量错了，不用
  for (const k of ["x", "y"]) if (got[k].length && got[k].every(v => v * got[k][0] > 0)) { hand[k] = got[k].reduce((a, b) => a + b) / got[k].length; hand["ok" + k] = true }
  // 一个方向没量出来，就照另一个方向的来
  if (hand.okx && !hand.oky) hand.y = hand.x
  if (hand.oky && !hand.okx) hand.x = hand.y
  if (waits.length) hand.settle = Math.max(80, Math.min(700, middle(waits)))
  say("灵敏度 横 " + hand.x.toFixed(2) + (hand.okx ? "" : "（猜的）") + " 竖 " + hand.y.toFixed(2) + (hand.oky ? "" : "（猜的）") + "，松手后等 " + Math.round(hand.settle) + " 毫秒")
  return shots
}

// 用敌人自己校正灵敏度：移动以后，大多数敌人比预计多走或少走了多少。星星少的时候也能用
function correct(hand, was, now, dx, dy, L) {
  const off = []
  for (const a of was) {
    const x = a.x + dx * hand.x, y = a.y + dy * hand.y
    if (x < 0 || y < 0 || x > L.w || y > L.h) continue
    let hit = null, d = 110 * L.u
    for (const b of now) { const e = Math.hypot(b.x - x, b.y - y); if (e < d) { d = e; hit = { x: b.x - x, y: b.y - y } } }
    if (hit) off.push(hit)
  }
  if (off.length < 2) return
  for (const [k, moved] of [["x", dx], ["y", dy]]) {
    if (Math.abs(moved) < 45 * L.u) continue
    const v = hand[k] + middle(off.map(o => o[k])) / moved
    if (v / hand[k] > 0.4 && v / hand[k] < 2.5) hand[k] = hand[k] * 0.75 + v * 0.25
  }
}

// 敌人最密的那一团：中心、怎么移动、有几个。霰弹打一片，瞄这里最值
function crowd(tracks, L) {
  let best = null
  for (const c of tracks) {
    if (c.miss) continue
    const near = tracks.filter(a => !a.miss && Math.hypot(a.x - c.x, a.y - c.y) < 130 * L.u)
    const mean = k => near.reduce((s, a) => s + a[k], 0) / near.length
    if (!best || near.length > best.count) best = { x: mean("x"), y: mean("y"), vx: mean("vx"), vy: mean("vy"), t: c.t, count: near.length, group: true }
  }
  return best
}

// ---- 一直按住 ----
// 按住时画面保持放大，不用每次等它恢复。要 FDS 有 hold，没有就用滑动
const canHold = typeof hold === "function"
// sx、sy：开局以来手指一共走了多少，松开重按也接着算。moves 记着每次移动发生在什么时候
const finger = { h: null, x: 0, y: 0, at: 0, sx: 0, sy: 0, moves: [], clear: 0 }
async function press(L) {
  finger.x = Math.round(L.hand.x); finger.y = Math.round(L.hand.y)
  finger.w = L.w; finger.hh = L.h
  // 刚松开就按，游戏忙的时候会漏掉这次按下，隔一小会儿
  const rest = (finger.off || 0) + 160 - Date.now()
  if (rest > 0) await sleep(rest / 1000)
  finger.h = await hold(finger.x, finger.y)
  finger.at = Date.now()
}
async function lift() {
  const h = finger.h; finger.h = null
  if (!h) return
  await h.up()
  finger.off = Date.now()
  // 松手时还没走完的那段不算
  const t = Date.now(), p = raw(t), kept = finger.moves.filter(m => m.t0 < t), last = kept[kept.length - 1]
  if (last && last.t1 > t) { last.t1 = t; last.to = p }
  finger.moves = kept; finger.sx = p.x; finger.sy = p.y
}
const room = (L, dx, dy) => Math.abs(finger.x + dx - L.hand.x) <= L.hand.dx * 1.08 && Math.abs(finger.y + dy - L.hand.y) <= L.hand.dy * 0.8
async function drag(dx, dy, ms) {
  const x = Math.round(finger.x + dx), y = Math.round(finger.y + dy), from = { x: finger.sx, y: finger.sy }
  await finger.h.move(x, y, ms)
  finger.at = Date.now()
  finger.sx += x - finger.x; finger.sy += y - finger.y
  finger.x = x; finger.y = y
  finger.moves.push({ t0: finger.at - ms, t1: finger.at, from, to: { x: finger.sx, y: finger.sy } })
  if (finger.moves.length > 160) finger.moves.shift()
}
// 边看边移：points 是 [总位置横, 总位置竖, 从现在起多少毫秒到]。FDS 收下就回来，手指自己走，新的会顶掉旧的
async function glide(points) {
  const keep = (v, m) => Math.max(m * 0.04, Math.min(m * 0.96, v))
  const list = points.map(p => [Math.round(keep(finger.x + p[0] - finger.sx, finger.w)), Math.round(keep(finger.y + p[1] - finger.sy, finger.hh)), Math.round(p[2])])
  points = list.map(p => [p[0] - finger.x + finger.sx, p[1] - finger.y + finger.sy, p[2]])
  const now = await finger.h.glide(list), t = Date.now()
  finger.at = t
  // 以手指真实的位置为准，接着记这一段打算怎么走
  const real = { x: finger.sx + now.x - finger.x, y: finger.sy + now.y - finger.y }
  const kept = finger.moves.filter(m => m.t0 < t)
  const last = kept[kept.length - 1]
  if (last && last.t1 > t) { last.t1 = t; last.to = real }
  let from = real, t0 = t
  for (const p of points) { const to = { x: p[0], y: p[1] }; kept.push({ t0, t1: t + p[2], from, to }); from = to; t0 = t + p[2] }
  finger.moves = kept.slice(-300)
}
// 某一刻手指走到了哪里。画面比手指晚一点，拿画面对应的那一刻来算，就不会重复移动
function raw(t) {
  let p = finger.moves.length ? finger.moves[0].from : { x: finger.sx, y: finger.sy }
  for (const m of finger.moves) {
    if (t >= m.t1) { p = m.to; continue }
    if (t <= m.t0) break
    const k = (t - m.t0) / (m.t1 - m.t0)
    return { x: m.from.x + (m.to.x - m.from.x) * k, y: m.from.y + (m.to.y - m.from.y) * k }
  }
  return p
}

// 画面转动不是一下到位的：先晚 delay 毫秒，再用 ease 毫秒左右慢慢跟上
function where(t, delay, ease) {
  if (ease < 3) return raw(t - delay)
  const step = 5, f = 1 - Math.exp(-step / ease), p = { ...raw(t - delay - 500) }
  for (let k = t - delay - 500 + step; k <= t - delay; k += step) { const q = raw(k); p.x += (q.x - p.x) * f; p.y += (q.y - p.y) * f }
  return p
}
// samples：[手指停下后多少毫秒拍的, 画面转到了几成]。手指用 ms 毫秒走完，找最合适的 delay 和 ease
function response(samples, ms) {
  let best = null
  for (let ease = 0; ease <= 120; ease += 10) for (let delay = -60; delay <= 260; delay += 5) {
    let e = 0
    for (const [t, got] of samples) {
      const x = t + ms - delay
      let p = x <= 0 ? 0 : x >= ms ? 1 : x / ms
      if (ease && x > 0) {
        const a = Math.min(x, ms), end = (a - ease * (1 - Math.exp(-a / ease))) / ms
        p = x <= ms ? end : 1 - (1 - end) * Math.exp(-(x - ms) / ease)
      }
      e += Math.min(0.04, (p - got) ** 2)
    }
    if (!best || e < best.e - 1e-9) best = { e, delay, ease }
  }
  return best
}

// 手指怎么走是知道的，镜头怎么转也量出来了：找一组延迟和灵敏度，让两边对上
// film 每一项：两帧的时刻 a、b 和这中间镜头转了多少 x、y
function tune(film, hand, L) {
  const from = film[0].a - 900, step = 10, n = Math.ceil((film[film.length - 1].b - from) / step) + 2
  const path = Array.from({ length: n }, (_, i) => raw(from + i * step))
  const total = film.reduce((v, m) => v + Math.min(m.x * m.x + m.y * m.y, 9e4 * L.u * L.u), 0)
  if (film.filter(m => Math.hypot(m.x, m.y) > 30 * L.u).length < 6) return null
  let best = null, now = null
  const eases = [...new Set([0, 20, 40, 60, 80, 100, 130, 160, hand.ease])], delays = [...new Set([...Array(36).keys()].map(i => i * 10 - 30).concat(hand.lag))]
  for (const ease of eases) {
    const f = ease ? 1 - Math.exp(-step / ease) : 1, p = { ...path[0] }
    const soft = path.map(q => { p.x += (q.x - p.x) * f; p.y += (q.y - p.y) * f; return { x: p.x, y: p.y } })
    const at = t => { const k = Math.max(0, Math.min(n - 1.001, (t - from) / step)), i = Math.floor(k), a = soft[i], b = soft[i + 1]; return { x: a.x + (b.x - a.x) * (k - i), y: a.y + (b.y - a.y) * (k - i) } }
    for (const delay of delays) {
      let mm = 0, md = 0
      const go = film.map(m => { const u = at(m.a - delay), v = at(m.b - delay), x = v.x - u.x, y = v.y - u.y; mm += x * x + y * y; md += x * m.x + y * m.y; return [x, y] })
      if (mm < 1) continue
      for (const g of [md / mm, hand.x]) {
        let e = 0
        for (let i = 0; i < film.length; i++) e += Math.min((film[i].x - g * go[i][0]) ** 2 + (film[i].y - g * go[i][1]) ** 2, 9e4 * L.u * L.u)
        const c = { e: e / total, g, delay, ease }
        if (g === hand.x && delay === hand.lag && ease === hand.ease) now = c
        if (!best || c.e < best.e) best = c
      }
    }
  }
  if (!best || !now || best.e > 0.08 || now.e < 0.1 || best.e > now.e * 0.6) return null
  const k = best.g / hand.x
  if (k < 0.8 || k > 1.25) return null
  return { scale: k, delay: best.delay, ease: best.ease, before: now.e, after: best.e }
}


// 硬锁：偏差小于 in 就进入平稳跟随，大于 out 才重新猛追；still 以内完全不修，其余每帧补 fix
// 手指最近动过的范围：小于前一个数完全相信量到的位置，大于后一个数完全不信
// 雷达上的角度换成画面要移多少（拿雷达和画面上的敌人对出来的）
const TURN = 0.85
const QUIET = [20, 90]


// ---- 追踪 ----
// 位置都减掉视角的转动，敌人自己怎么飞就怎么记，速度才准
// 速度用最近几次的位置拉一条直线来算，一次看歪了不会跟着乱晃
function fit(a) {
  const h = a.h, t1 = h[h.length - 1].t
  while (h.length > 9 || (h.length > 3 && t1 - h[0].t > 600)) h.shift()
  let n = 0, st = 0, sx = 0, sy = 0, tt = 0, tx = 0, ty = 0
  for (const p of h) { const w = Math.exp((p.t - t1) / 250), t = p.t - t1; n += w; st += w * t; sx += w * p.x; sy += w * p.y; tt += w * t * t; tx += w * t * p.x; ty += w * t * p.y }
  const d = n * tt - st * st
  if (h.length < 3 || d < 1) { a.x = h[h.length - 1].x; a.y = h[h.length - 1].y; a.vx = a.vy = 0; return }
  const trust = Math.min(1, (h.length - 1) / 4)
  a.vx = (n * tx - st * sx) / d * trust; a.vy = (n * ty - st * sy) / d * trust
  a.x = (sx - (n * tx - st * sx) / d * st) / n * 0.5 + h[h.length - 1].x * 0.5
  a.y = (sy - (n * ty - st * sy) / d * st) / n * 0.5 + h[h.length - 1].y * 0.5
}
// 目标分等级，数字越小越先打：1 是 ×10，2 是鹰徽中队，3 是普通，4 是 B 级（血厚分少）
// 技能好了或正在放（eagle）的时候，鹰徽排最前
let eagle = false
const rank = a => a.top && eagle ? 0 : a.ten ? 1 : a.top ? 2 : a.big && MAIN !== "离子" ? 4 : 3
function track(tracks, spots, t, L) {
  const pairs = []
  for (const a of tracks) {
    const dt = t - a.t, gate = Math.min(190, 45 + (a.h.length < 3 ? 0.6 : 0.3) * dt) * L.u
    a.px = a.x + a.vx * dt; a.py = a.y + a.vy * dt
    for (const b of spots) { const d = Math.hypot(b.x - a.px, b.y - a.py); if (d < gate) pairs.push([d, a, b]) }
  }
  pairs.sort((p, q) => p[0] - q[0])
  const hit = new Set(), used = new Set()
  for (const [, a, b] of pairs) {
    if (hit.has(a) || used.has(b)) continue
    hit.add(a); used.add(b)
    a.n++; a.h.push({ t, x: b.x, y: b.y }); a.t = t
    if (b.big !== undefined) { a.votes = Math.max(-2, Math.min(3, (a.votes || 0) + (b.big ? 1 : -0.5))); a.big = a.votes >= 1 }
    if (b.ten !== undefined) { a.tens = Math.max(0, Math.min(3, (a.tens || 0) + (b.ten ? 1 : -1))); a.ten = a.tens > 0 }
    if (b.top !== undefined) { a.gold = Math.max(0, Math.min(4, (a.gold || 0) + (b.top ? 2 : -1))); a.top = a.gold > 0 }
    fit(a)
  }
  for (const a of tracks) a.miss = hit.has(a) ? 0 : (a.miss || 0) + 1
  const left = tracks.filter(a => hit.has(a) || t - a.t < 400)
  for (const b of spots) if (!used.has(b)) left.push({ x: b.x, y: b.y, vx: 0, vy: 0, t, n: 1, votes: b.big ? 1 : 0, big: !!b.big, gold: b.top ? 2 : 0, top: !!b.top, tens: b.ten ? 1 : 0, ten: !!b.ten, h: [{ t, x: b.x, y: b.y }] })
  return left
}
async function calibrateHold(cam, hand, say) {
  const got = { x: [], y: [] }, samples = []
  const look = async () => { const f = await cam.next(), at = Date.now() - f.age, L = layout(f.width, f.height); L.focus = hand.focus * L.w; return { L, at, p: await stars(f, L) } }
  let v = await look()
  await press(v.L)
  await sleep(0.6)
  for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 0], [-1, 0]]) {
    v = await look()
    const dx = sx * 160 * v.L.u, dy = sy * 120 * v.L.u
    let end
    if (typeof finger.h.glide === "function") {
      const now = raw(Date.now())
      await glide([[now.x + dx, now.y + dy, 60]])
      end = finger.at + 60
    } else { await drag(dx, dy, 60); end = finger.at }
    const seen = []
    while (Date.now() - end < 480) seen.push(await look())
    const n = seen[seen.length - 1], m = shift(v.p, n.p, v.L)
    if (!m) { say("按住试移 " + Math.round(dx) + "," + Math.round(dy) + " 没量出来"); continue }
    hand.focus = m.k
    const full = sx ? m.x : m.y
    got[sx ? "x" : "y"].push(sx ? m.x / dx : m.y / dy)
    const line = []
    for (const q of seen) {
      const c = q === n ? m : shift(v.p, q.p, v.L)
      if (!c) continue
      const part = (sx ? c.x : c.y) / full
      if (part > -0.2 && part < 1.3) { samples.push([q.at - end, part]); line.push(Math.round(q.at - end) + ":" + Math.round(part * 100)) }
    }
    say("按住试移 " + Math.round(dx) + "," + Math.round(dy) + " → " + Math.round(m.x) + "," + Math.round(m.y) + "（对上 " + m.best + "，次好 " + m.second + "，视野 " + m.k + "），毫秒:转到% " + line.join(" "))
  }
  const ok = k => got[k].length && got[k].every(a => a * got[k][0] > 0 && Math.abs(a) > 0.05 && Math.abs(a) < 10)
  for (const k of ["x", "y"]) if (ok(k)) hand[k] = middle(got[k])
  if (ok("x") && !ok("y")) hand.y = hand.x
  if (ok("y") && !ok("x")) hand.x = hand.y
  if (samples.length > 5) { const q = response(samples, 60); hand.lag = q.delay; hand.ease = q.ease }
  say("按住时灵敏度 横 " + hand.x.toFixed(2) + " 竖 " + hand.y.toFixed(2) + "，画面晚 " + hand.lag + " 毫秒开始动，再用约 " + hand.ease + " 毫秒跟上")
}

// 记下这一局怎么打的。人打和插件打用同一把尺子量，才能比出差在哪
function recorder(who, say) {
  const all = { n: 0, on: 0, near: 0, wide: 0, crowd: 0, none: 0 }
  let part = { ...all }, shots = [], next = 0, last = null, turn = 0, turns = 0
  const add = k => { all[k]++; part[k]++ }
  const pct = (o, k) => Math.round(100 * o[k] / Math.max(1, o.n)) + "%"
  const text = o => "准心压住 " + pct(o, "on") + "，差一点 " + pct(o, "near") + "，附近有 " + pct(o, "wide") + "，附近有三个以上 " + pct(o, "crowd") + "，画面里没敌人 " + pct(o, "none")
  return {
    async see(f, L, seen, sec, ring, hp) {
      const d = seen.map(a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y) / L.u).sort((a, b) => a - b)
      all.n++; part.n++
      if (!d.length) add("none")
      if (d[0] < 25) add("on"); else if (d[0] < 60) add("near")
      if (d[0] < 180) add("wide")
      if (d[2] < 180) add("crowd")
      // 大多数敌人一起动了多少，就是视角转了多少
      if (last && last.length && seen.length) {
        const m = []
        for (const a of seen) { let b = null, e = 260 * L.u; for (const o of last) { const k = Math.hypot(a.x - o.x, a.y - o.y); if (k < e) { e = k; b = o } } if (b) m.push(e / L.u) }
        if (m.length) { turn += middle(m); turns++ }
      }
      last = seen
      if (sec >= next) {
        if (sec > 1) say("[" + who + "] " + Math.round(sec) + "秒 " + text(part) + "；每帧画面移动 " + Math.round(turn / Math.max(1, turns)) + "，充能 " + Math.round(ring.charge * 100) + "%，血 " + Math.round(hp * 100) + "%，敌人 " + seen.length)
        part = { n: 0, on: 0, near: 0, wide: 0, crowd: 0, none: 0 }; turn = 0; turns = 0
        // 分数会被文字识别打码，剪下那一小条图留着看；每半分钟留一张整图
        const at = String(Math.round(sec)).padStart(3, "0")
        shots.push([who + "-分数-" + at, await f.cut([L.w / 2 - 230 * L.u, 24 * L.u, L.w / 2 + 230 * L.u, 76 * L.u].map(Math.round))])
        if (Math.round(next / 15) % 2 === 0) shots.push([who + "-画面-" + at, await f.cut([0, 0, L.w, L.h])])
        next += 15
      }
    },
    total() { say("[" + who + "] 整局 " + text(all)) },
    async whole(f, L, name) { shots.push([name, await f.cut([0, 0, L.w, L.h])]) },
    async score(f, L, name) { shots.push([name, await f.cut([L.w / 2 - 230 * L.u, 24 * L.u, L.w / 2 + 230 * L.u, 76 * L.u].map(Math.round))]) },
    async pictures(most = 99) {
      while (shots.length && most-- > 0) { const [name, p] = shots.shift(); try { await p.save(DIR + "/" + name + ".png"); await p.drop() } catch (e) { say("图没存成：" + e.message); shots = []; break } }
    }
  }
}

async function play(look, trial) {
  let step = -1, heading = null, keptAt = 0, kills = 0, sawAt = 0, pull = null, deaf = 0, deafs = 0, gap = null, side = -3.35, pitch = 0, mark = null, ghosts = 0, odd = 0, oddAt = 0, calm = false, part = 0, ids = 0, data = []
  // 每局一个名字，不和上一局的图撞名
  const stamp = String(Math.floor(Date.now() / 60000) % 100000)
  // 逐帧数据分成小块存，一块存成了才从手里丢掉
  const keepData = async () => {
    while (data.length) {
      let n = 0, size = 0
      while (n < data.length && size < 12000) size += data[n++].length + 1
      await fds("file write " + quote(DIR + "/数据-" + stamp + "-" + String(part).padStart(2, "0") + ".txt") + " " + quote(data.slice(0, n).join("\n")))
      data.splice(0, n); part++
    }
  }
  // x、y：手指每滑 1 像素画面移动多少。往右滑是往右看，画面往左走，所以是负的
  const hand = canHold ? { x: -3.35, y: -3.35, settle: 300, focus: 1, lag: TUNE.lag, ease: TUNE.ease } : { x: -0.8, y: -0.8, settle: 300, focus: 0.6 }
  const s = { hp: 1, weapons: 0, have: [MAIN], left: 180 }
  const log = { swipes: 0, shots: 0, cards: [] }, notes = []
  const say = t => { print(t); notes.push(t) }
  const who = look ? "人打" : "插件", rec = recorder(who + stamp, say)
  const cam = await watch({ scale: canHold ? 2 : 1 })
  let began = 0, paused = 0, gone = 0, prev = null, keep = null, lastShot = 0, readyAt = 0, spent = 160, told = 0, empty = 0, sweep = 0, tilt = 0, tries = 0, pictures = [], shown = null, errs = [], trail = null, freed = 0, lost = 0, loops = 0, soon = null, cost = { look: 0, find: 0, sky: 0, move: 0, moves: 0 }, tracks = [], lock = null, lastRing = null, rises = [], spray = 0, lookAt = 0, film = [], tuned = 0, fixes = 0, view = { x: 0, y: 0, at: 0, was: null, sky: null, ok: 0, all: 0, lost: 0 }, saveAt = 4, picked = 0, timing = "", hot = false, heat = { fire: 0, stop: 0, fires: [], cools: [] }, old = "", size = "", locked = 0, ahead = null, over = 40, round = 120, lastMove = 0, turning = 0, sinceBad = Date.now(), bad = [], reach = [], frames = 0, rounds = 0, reports = 0
  print("切到游戏，进入射击演练。想停就点通知栏里的「停止」。")
  // 记录存成文件，方便事后找原因。没开「手机文件」就只显示
  let canSave = true
  const saveData = async () => { if (canSave && data.length) try { await keepData() } catch (e) { say("数据没存成：" + e.message); data = [] } }
  const save = async () => {
    if (!canSave) return
    try { await fds("file write " + quote(DIR + (look ? "/人打记录.txt" : "/记录.txt")) + " " + quote(notes.join("\n"))) }
    catch (e) { canSave = false; print("记录没存成文件：" + e.message) }
  }
  say("AimAI 第 21 版，" + (look ? "看我打，插件不碰屏幕" : canHold ? "一直按住，主武器 " + (MAIN === "离子" ? "激光" : MAIN) : "滑动"))
  await save()
  try {
    while (true) {
      const w0 = Date.now(), f = await (soon || cam.next())
      soon = null
      cost.look += Date.now() - w0
      const got = Date.now() - f.age
      if (f.width < f.height) { await sleep(0.3); continue }
      const L = layout(f.width, f.height), t = Date.now()
      L.focus = hand.focus * L.w

      // 按住瞄准时，看得到敌人就肯定在战斗，充能环隔几帧看一次
      let early = null
      if (finger.h && began && !look && lastRing && lastRing.on) {
        const w = Date.now()
        early = await enemies(f, L)
        cost.find += Date.now() - w
        if (loops % 5 && early.length) loops++
        else early = null
      }
      const ring = early ? lastRing : readRing(await f.pixels({ area: L.ringBox }), L)
      lastRing = ring
      // 战斗画面里不会有强化卡片，看到充能环就不用再找
      if (!ring.on && await choosing(f, L)) {
        prev = null; shown = null; gone = 0
        if (look) {
          const w = Date.now()
          if (began && w - told > 3000) try { say("强化：" + splitCards(await fds("screen ocr"), L).join(" / ")) } catch (e) { say("没认出卡片：" + e.message) }
          told = Date.now()
          await sleep(0.3)
          if (began) paused += Date.now() - w
          continue
        }
        await lift(); trail = null; tracks = []; lock = null
        const from = Date.now()
        await sleep(0.3)
        let cards = ["", "", ""]
        try { cards = splitCards(await fds("screen ocr"), L) } catch (e) { say("没认出卡片文字：" + e.message) }
        // 强化由玩家自己选，插件只等着。战斗暂停着，趁这时候存记录
        say("请选强化：" + cards.join(" / "))
        await save(); await saveData()
        let off = 0
        while (off < 2) off = await choosing(await cam.next(), L) ? 0 : off + 1
        picked = Date.now(); timing = "玩家选了 " + ((picked - from) / 1000).toFixed(1) + " 秒"
        if (began) paused += Date.now() - from
        continue
      }

      if (!ring.on) {
        await lift()
        prev = null; shown = null; trail = null; tracks = []; lock = null
        if (!began) { await sleep(0.3); continue }
        gone = gone || t
        if (t - gone > (s.left <= 2 ? 1500 : 5000)) break
        await sleep(0.2)
        continue
      }
      gone = 0
      if (!began) {
        began = t; say("开始，画面 " + f.width + "x" + f.height)
        if (!look) {
          let known = f.width === 2640 && f.height === 1200
          if (canHold) try {
            const m = /手感 (-?[\d.]+) (-?[\d.]+) (\d+) (\d+) ([\d.]+) (\d+)x(\d+)/.exec(old)
            if (m && +m[6] === f.width && +m[7] === f.height) { hand.x = +m[1]; hand.y = +m[2]; hand.lag = +m[3]; hand.ease = +m[4]; hand.focus = +m[5]; known = true }
            size = f.width + "x" + f.height
            if (known || typeof hand.x === "number") say("手感 横 " + hand.x.toFixed(2) + " 竖 " + hand.y.toFixed(2) + " 延迟 " + hand.lag + "/" + hand.ease + (m ? "（上局存的）" : "（默认）") + "，不试滑，直接打")
            else await calibrateHold(cam, hand, say)
          } catch (e) {
            if (!/松开/.test(e.message)) throw e
            finger.h = null; say("校准时手指松开了，先用估计的灵敏度：" + e.message)
          }
          else { say("这个版本的 FDS 不能一直按住，用滑动代替"); pictures = await calibrate(cam, hand, say) }
          continue
        }
      }
      s.left = Math.max(0, 180 - (t - began - paused) / 1000)
      if (trial) {
        const k = Math.min(18, Math.floor((180 - s.left + 0.3) / 10))
        if (k !== step) {
          step = k; 
          data.push("段 " + k)
        }
      }
      // 没敌人的空当存记录，中途停掉也留得下；一直有敌人就最多 25 秒存一次
      const played = 180 - s.left
      if (trial && data.length > 20 && ((got - sawAt > 200 && played - keptAt > 5) || played - keptAt > 25)) { keptAt = played; await save(); await saveData(); soon = null; continue }
      if (!early) loops++
      if (!early && loops % 10 < 5) s.hp = readHp(await f.pixels({ area: L.hpBox }))
      const seen = early || await enemies(f, L)
      if (seen.length) sawAt = got

      await rec.see(f, L, seen, 180 - s.left, ring, s.hp)
      if (look) continue

      // 环的最后一段被文字挡住，看不到满没满：按最近涨的速度估计什么时候满
      if (!early) {
        rises.push([t, ring.charge]); while (rises.length > 2 && t - rises[0][0] > 25000) rises.shift()
        if (ring.charge < 0.84) readyAt = 0
        else if (!readyAt) {
          const up = (ring.charge - rises[0][1]) / Math.max(1, t - rises[0][0])
          readyAt = t + (up > 0 ? Math.min(20000, 0.13 / up) : 10000)
        }
        // 放出去以后环会往下掉，掉完就是打完了
        if (spray && (ring.charge < 0.1 || t - spray > 14000)) { say("霰弹打完，用了 " + ((t - spray) / 1000).toFixed(1) + " 秒"); spray = 0; rises = [] }
        if (spray && t - spray > 3000 && ring.charge >= 0.84) spray = 0
      }
      if (canHold && finger.h && readyAt && !spray && t > readyAt && t - lastShot > 4000) {
        // 技能留给黄色鹰徽的「先进战斗机试飞中队」：准心压住它就放。快结束了还没等到，才对着人多的地方放掉
        const boss = lock && lock.top && !lock.miss && Math.hypot(lock.x + view.x, lock.y + view.y) < 60 * L.u
        const c = crowd(tracks, L), off = c ? Math.hypot(c.x + view.x, c.y + view.y) / L.u : 1e9
        if (boss || (s.left < 14 && c && off < 90)) {
          await lift()
          await tap(L.ring.x, L.ring.y)
          lastShot = spray = Date.now(); log.shots++; lock = null
          say((boss ? "放技能打鹰徽中队" : "快结束了，放技能打人堆") + "，剩 " + Math.round(s.left) + " 秒")
          continue
        }
      } else if (!canHold && readyAt && t > readyAt && t - lastShot > 5000 && seen.length) {
        await tap(L.ring.x, L.ring.y)
        lastShot = Date.now(); log.shots++; prev = null; shown = null; trail = null
        await sleep(hand.settle / 1000)
        continue
      }

      const near = seen.length ? Math.min(...seen.map(a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y))) / L.u : -1
      const report = () => {
        if (near >= 0) errs.push(near)
        if (t - told > 1500) { told = t; say(Math.round(180 - s.left) + "秒 敌人" + seen.length + " 上次目标偏 " + (shown || "无") + " 现在最近差 " + Math.round(near) + " 延迟" + f.age + " 每轮" + Math.round((t - began - paused) / loops) + "毫秒 灵敏度 " + hand.x.toFixed(2) + "/" + hand.y.toFixed(2)) }
      }
      // 看不到敌人时往哪转：先按雷达左右转，雷达说就在前面就上下找
      const search = async () => {
        if (got - sawAt < TUNE.patience) return null
        const d = densest(await radar(f, L), L)
        if (trial) data.push("搜 " + Math.round(t - began) + " " + (d ? d.a.toFixed(2) + " " + d.n.toFixed(1) : "-"))
        if (!d) { heading = null; return null }
        // 连着两次都说是同一边才转，免得来回摆
        const same = heading !== null && Math.abs(heading - d.a) < 0.25
        heading = d.a
        if (!same) return null
        heading = null
        const r = [d]
        // 敌人大多在开局时的高度附近，转过去的同时把上下也摆回来
        if (Math.abs(r[0].a) > 0.2) { sweep = 0; return { x: clamp(r[0].a, 0.6) * TURN * L.focus, y: clamp(tilt, 0.25 * L.focus) } }
        const to = [0, 0.3, -0.3, 0.5, -0.5][sweep++ % 5] * L.h
        return { x: r[0].a * TURN * L.focus, y: clamp(tilt - to, 0.35 * L.focus) }
      }

      if (canHold) {
        if (!finger.h) {
          const w = Date.now()
          try { await press(L) } catch (e) { if (!/松开/.test(e.message) || ++lost > 5) throw e; finger.h = null; await sleep(0.1); continue }
          finger.clear = Date.now() + 120 + Math.max(0, hand.lag)
          if (picked) { say("  选完卡：" + timing + "，等战斗画面 " + (w - picked) + "，按下 " + (Date.now() - w) + " 毫秒"); picked = 0 }
        }
        // 刚重新按下，画面还在放大，这时量的位置不准：不更新位置，按原来的速度接着跟
        const blind = got < finger.clear
        if (blind) { view.at = 0; view.sky = null; gap = null; pull = null; deaf = 0; tracks = []; lock = null; continue }
        const was = where(got, hand.lag, hand.ease)
        // 镜头转了多少，直接看星星量；星星不够时才用推算的
        const w1 = Date.now(), sky = blind ? null : (await stars(f, L)).map(a => ({ ...bend(a, L, L.focus), s: a.s }))
        if (view.at) {
          // 手指这段时间走的路，画面最早 90、最晚 290 毫秒后跟上：转动只能落在这个范围里，超出的多半是认错了
          const fits = c => {
            if (!gap) return true
            let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
            for (let d = 70; d <= 310; d += 20) { const p = raw(got - d); x0 = Math.min(x0, p.x * hand.x); x1 = Math.max(x1, p.x * hand.x); y0 = Math.min(y0, p.y * hand.y); y1 = Math.max(y1, p.y * hand.y) }
            const e = 50 * L.u, x = view.x + c.x - gap.x, y = view.y + c.y - gap.y
            return x > x0 - e && x < x1 + e && y > y0 - e && y < y1 + e
          }
          const guess = { x: (was.x - view.was.x) * hand.x, y: (was.y - view.was.y) * hand.y }
          const flat = seen.map(a => bend(a, L, L.focus))
          const foes = tracks.filter(a => got - a.t < 700 && a.n > 1 && !a.miss).map(a => ({ x: a.x + a.vx * (got - a.t) + view.x, y: a.y + a.vy * (got - a.t) + view.y }))
          let m = null
          if (sky && view.sky && got - view.at < 1200) {
            const tried = []
            const test = c => { if (!c || tried.some(o => Math.hypot(o.x - c.x, o.y - c.y) < 6 * L.u)) return; tried.push(c); const v = agree(c, view.sky, sky, foes, flat, L), ok = fits(c), still = Math.hypot(c.x, c.y) < 6 * L.u; if (!ok && !(still || v.S > 0.6)) return; if (!ok) v.score -= 0.4; if ((v.n > 4 || v.k > 1 || (v.k && ok)) && (!m || v.score > m.score)) m = v }
            const sure = () => m && m.S > 0.55 && (!foes.length || m.E > 0.55)
            // 先看是不是根本没动（游戏卡住时整个画面不变），再按平时的延迟找，再按更早、更晚，最后靠敌人的位置
            test({ x: 0, y: 0 })
            for (const d of [0, 40, -40, 80, 120]) {
              if (sure()) break
              const a = d ? where(view.at - d, hand.lag, hand.ease) : view.was, b = d ? where(got - d, hand.lag, hand.ease) : was
              test(hop(view.sky, sky, { x: (b.x - a.x) * hand.x, y: (b.y - a.y) * hand.y }, L, 200))
            }
            if (!sure()) herd(foes, flat, L).forEach(test)
            if (!sure()) test(hop(view.sky, sky, { x: 0, y: 0 }, L, 900))
            if (m && m.score < 0.3) m = null
          }
          view.step = m ? Math.hypot(m.x, m.y) / L.u : 999
          // 手指走了、画面却一直不动：这次按下游戏没认，要松开重按
          if (m) {
            const a = raw(view.at - 190), b = raw(got - 190), k = Math.exp((view.at - got) / 700)
            pull = pull || { x: 0, y: 0, mx: 0, my: 0 }
            pull.x = pull.x * k + (b.x - a.x) * hand.x; pull.y = pull.y * k + (b.y - a.y) * hand.y; pull.mx = pull.mx * k + m.x; pull.my = pull.my * k + m.y
            const n = Math.hypot(pull.x, pull.y)
            if (n > 110 * L.u && (pull.x * pull.mx + pull.y * pull.my) / n < 0.2 * n) deaf = deaf || got; else deaf = 0
          }
          if (m) view.lost = 0; else if (sky && sky.length > 8) view.lost++
          if (view.lost > 12) { fixes = 0; view.lost = 2; film = [] }
          view.x += m ? m.x : guess.x; view.y += m ? m.y : guess.y
          view.all++; if (m) { view.ok++; film.push({ a: view.at, b: got, x: m.x, y: m.y }); while (film.length > 60 || got - film[0].a > 4000) film.shift() }
        }
        view.at = got; view.was = was; view.sky = sky
        if (deaf && got - deaf > 330) { deafs++; say("  按下没生效，松开重按"); await lift(); lock = null; continue }
        cost.sky += Date.now() - w1
        // 抬头低头时，同样滑一段，画面左右动得少：按抬头的角度折算
        {
          const a = view.y / L.focus, b = raw(got - hand.lag).y * hand.y / L.focus, up = a * b > 0 ? Math.min(Math.abs(a), Math.abs(b)) : 0, x = side * Math.max(0.45, Math.cos(up))
          if (gap) gap.x += (hand.x - x) * raw(got - hand.lag).x
          hand.x = x; pitch = a * b > 0 ? Math.sign(a) * up : 0
        }
        // 手指位置和镜头位置之间的固定差
        // 画面晚多久会变（0.14 到 0.28 秒）。手指刚大动过，画面还在路上，这时算出来的差是假的，照着补就会冲过头来回摆
        // 所以手指安静时才更新，动得越大越不信
        {
          const now = { x: view.x - view.was.x * hand.x, y: view.y - view.was.y * hand.y }
          let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
          for (let d = 70; d <= 310; d += 20) { const p = raw(got - d); x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y) }
          const moved = Math.hypot((x1 - x0) * hand.x, (y1 - y0) * hand.y) / L.u, k = Math.max(0, Math.min(1, (QUIET[1] - moved) / (QUIET[1] - QUIET[0])))
          if (!gap || view.lost > 5) gap = now
          else {
            gap.x += (now.x - gap.x) * k; gap.y += (now.y - gap.y) * k
            // 画面早到晚到都解释不了的那部分，就是真偏了，马上补上
            const fix = (v, a, b, g) => { const lo = Math.min(a, b) + g, hi = Math.max(a, b) + g; return v < lo ? v - lo : v > hi ? v - hi : 0 }
            gap.x += fix(view.x, x0 * hand.x, x1 * hand.x, gap.x); gap.y += fix(view.y, y0 * hand.y, y1 * hand.y, gap.y)
          }
        }
        if (rounds % 3 === 0) { await markBig(f, L, seen); await markElite(f, L, seen) }
        // 正盯着 ×10 就每帧都认，平时隔两帧看一次
        if (rounds % 3 === 0 || tracks.some(a => a.ten)) await markTen(f, L, seen)
        const spots = seen.map(a => { const p = bend(a, L, L.focus); return { x: p.x - view.x, y: p.y - view.y, big: a.big, top: a.top, ten: a.ten } })
        if (!blind) tracks = track(tracks, spots, got, L)
        // 手指移完、画面跟上，还要这么久；瞄敌人那时候的位置
        const canGlide = typeof finger.h.glide === "function"
        if (ahead === null) ahead = hand.lag
        const here = raw(Date.now()), shownAt = where(Date.now(), 0, hand.ease)
        // 要让准心压住 a，镜头在 t 这一刻该转到哪里（用手指走的总距离来表示）
        const spot = (a, t) => ({ x: -(a.x + gap.x + a.vx * (t + ahead - a.t)) / hand.x, y: -(a.y + gap.y + a.vy * (t + ahead - a.t)) / hand.y })
        // 镜头是慢慢跟上手指的。想在 span 毫秒后正好到 to，手指得先多走一点，下一次再收回来
        const push = (from, to, span) => {
          const q = hand.ease < 3 ? 0 : Math.exp(-span / hand.ease), k = Math.min(1.6, q / (1 - q))
          return { x: to.x + (to.x - from.x) * k, y: to.y + (to.y - from.y) * k }
        }
        const from = a => { const p = spot(a, Date.now()); return { x: (shownAt.x - p.x) * hand.x, y: (shownAt.y - p.y) * hand.y } }
        if (MAIN === "离子" && !blind && rounds % 3 === 1) {
          const h = await readHeat(f, L)
          if (h === "过热" && !hot) { hot = true; lookAt = 0; if (heat.fire) heat.fires.push(t - heat.fire); heat.stop = t }
          if (h === "开火" && hot) { hot = false; if (heat.stop) heat.cools.push(t - heat.stop); heat.fire = t }
          if (h === "开火" && !heat.fire) heat.fire = t
        }
        // 准心压得很准却不变红，也没有血条：这是打死后残留的三角，别再打空气
        mark = !blind && (trial || (lock && lock.close)) ? await readMark(f, L) : null
        if (mark && lock && !lock.group && lock.t === got) {
          const off = Math.hypot(lock.x + view.x, lock.y + view.y) / L.u
          if (off < 15 && mark[0] < 100 && mark[1] + mark[2] < 5) { lock.cold = (lock.cold || 0) + Math.min(150, got - (lock.seen || got)); if (lock.cold > TUNE.cold) { lock.dead = got; lock = null; ghosts++ } } else if (off < 15) lock.cold = 0
          // 什么时候换：只看血条，不看时间。强化以后一炮掉得多，自然就换得快
          if (lock && off < 25 && lock.n > 2) {
            const red = mark[1], had = lock.bar || 0
            const others = tracks.some(a => a !== lock && !a.miss && a.n > 1 && !(a.skip && got < a.skip) && !(a.dead && got - a.dead < 1500))
            if (!lock.hitAt) lock.hitAt = got
            if (had > 6 && red <= 1 && mark[2] >= 4) { lock.dead = got; lock = null }
            else if (red > 6) {
              if (had && had - red > 7) {
                lock.hitAt = got
                // 剩下的血不够再挨一炮，那一炮已经在路上了
                if (red <= (had - red) * 0.9 && others) { lock.skip = got + TUNE.wait; kills++; lock.bar = 0; lock = null }
              }
              if (lock) lock.bar = red
            }
            // 一直压着却不掉血，多半被挡住了，先打别的
            if (lock && got - lock.hitAt > TUNE.stuck && others) { lock.skip = got + 3000; lock.hitAt = 0; lock = null }
          }
          if (lock) lock.seen = got
        }
        // 霰弹打的时候不锁单个，跟着最密的一团走
        eagle = !!(spray || (readyAt && t > readyAt))
        // 有鹰徽或 ×10 就一直压着它
        const group = (spray || (readyAt && t > readyAt && s.left < 14)) && !tracks.some(a => (a.ten || a.top) && !a.miss) ? crowd(tracks, L) : null
        if (group) {
          const dt = lock ? group.t - lock.t : 0
          // 新算的中心和原来的差不多就平滑过去，不来回跳
          if (lock && lock.group && Math.hypot(lock.x + lock.vx * dt - group.x, lock.y + lock.vy * dt - group.y) < 120 * L.u) {
            const k = 0.35
            lock = { ...group, x: (lock.x + lock.vx * dt) * (1 - k) + group.x * k, y: (lock.y + lock.vy * dt) * (1 - k) + group.y * k }
          } else lock = group
        } else if (lock && lock.group) lock = null
        // 等级更高的出现就换；已经打掉血的 B 级除外，打完再走
        if (lock && !lock.group) {
          const better = a => a.n > 1 && !a.miss && !(a.skip && got < a.skip) && !(a.dead && got - a.dead < 1500) && rank(a) < rank(lock)
          if (tracks.some(a => better(a) && (rank(a) < 3 || !lock.bar || lock.bar > 66))) lock = null
        }
        // 目标飞到头顶或脚下，镜头跟不上，换别的
        if (lock && !lock.group && Math.abs(pitch - (lock.y + view.y) / L.focus) > 1 && tracks.some(a => a !== lock && !a.miss && Math.abs(pitch - (a.y + view.y) / L.focus) < 0.8)) lock = null
        // 消失两帧才算打掉，免得爆炸闪一下就跳走
        if (!lock || (!lock.group && (!tracks.includes(lock) || (lock.miss >= 2 && got - lock.t > TUNE.hold)))) {
          lock = null
          // 换目标的空当，手指偏得远就回到中间，免得打到一半没地方移
          const offX = finger.x + here.x - finger.sx - L.hand.x, offY = finger.y + here.y - finger.sy - L.hand.y
          if (Math.abs(offX) > L.hand.dx * 0.85 || Math.abs(offY) > L.hand.dy * 0.65) { await lift(); continue }
          let cost = Infinity
          for (const a of tracks) {
            if (a.miss || (a.dead && got - a.dead < 1500)) continue
            // 先比等级，同级就锁离准心最近的
            const c = rank(a) * 1e5 * L.u + Math.hypot(a.x + view.x, a.y + view.y) + (a.n < 2 ? TUNE.fresh * L.u : 0) + Math.hypot(a.vx, a.vy) * TUNE.speed + (a.skip && got < a.skip ? 1e6 * L.u : 0) + Math.max(0, Math.abs(pitch - (a.y + view.y) / L.focus) - 0.75) * 1e6 * L.u
            if (c < cost) { cost = c; lock = a }
          }
          if (lock) { locked++; lock.since = t }
        } else if (!lock.group && got === lock.t) {
          const ox = lock.x + view.x, oy = lock.y + view.y, v2 = lock.vx * lock.vx + lock.vy * lock.vy
          bad.push(Math.hypot(ox, oy) / L.u)
          lock.close = Math.hypot(ox, oy) < 45 * L.u
          if (lock.close && lock.since) { reach.push(t - lock.since); lock.since = 0 }
        }
        if (t - told > 1500) {
          told = t
          const recent = bad.slice(-15)
          say(Math.round(180 - s.left) + "秒 敌人" + seen.length + " 锁定误差 " + (recent.length ? Math.round(middle(recent)) : "？") + " 提前" + Math.round(ahead) + "毫秒 压住用" + (reach.length ? Math.round(middle(reach.slice(-9))) : "？") + "毫秒 换过" + locked + "个 延迟" + Math.round(f.age) + " 每轮" + Math.round((t - sinceBad) / Math.max(1, frames)) + "毫秒 充能" + Math.round(ring.charge * 100) + "%")
          if (++reports % 6 === 0) { say("  耗时：等画面 " + Math.round(cost.look / Math.max(1, rounds)) + "，找敌人 " + Math.round(cost.find / Math.max(1, rounds)) + "，量镜头 " + Math.round(cost.sky / Math.max(1, rounds)) + "（成功 " + Math.round(100 * view.ok / Math.max(1, view.all)) + "%），移动 " + Math.round(cost.move / Math.max(1, cost.moves)) + " 毫秒" + (canGlide ? "，边看边移" : "")); cost = { look: 0, find: 0, sky: 0, move: 0, moves: 0 }; rounds = 0 }
          sinceBad = t; frames = 0
        }
        frames++; rounds++
        if (trial) {
          // 时间 画面时间 | 手指 | 镜头 | 锁的编号 第几帧 位置 速度 平稳 | 准心变红 血条红 白 | 各敌人
          const R = v => Math.round(v / L.u)
          if (lock && !lock.id) lock.id = ++ids
          data.push([Math.round(t - began), Math.round(got - began), "|", here.x.toFixed(1), here.y.toFixed(1), "|", R(view.x), R(view.y), "|",
            lock ? [lock.id, lock.n, R(lock.x + view.x), R(lock.y + view.y), Math.round(lock.vx / L.u * 1000), Math.round(lock.vy / L.u * 1000), calm ? 1 : 0].join(" ") : "-", "|",
            (mark || [0, 0, 0]).join(" "), "|", spots.slice(0, 14).map(p => R(p.x + view.x) + "," + R(p.y + view.y) + (p.big ? "B" : "") + (p.top ? "T" : "") + (p.ten ? "X" : "")).join(" ")].join(" "))
        }
        const n0 = Date.now()
        let goalAt = null, end, ms = 12
        if (lock) {
          empty = 0; sweep = 0
          if (canGlide) {
            // 硬锁：画面早到晚到都说还差的那部分才推，一次推到位；还可能在路上的不重复推，差一点点就不动
            const sure = lock.n > 5 && view.step < 900 && Math.hypot(lock.vx, lock.vy) < 0.45 * L.u, vx = sure ? lock.vx : 0, vy = sure ? lock.vy : 0
            const px = lock.x + view.x + vx * (got - lock.t), py = lock.y + view.y + vy * (got - lock.t)
            let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9
            for (let d = TUNE.d0; d <= TUNE.d1; d += 20) {
              const p = raw(got - d), k = n0 + d - got, x = px + vx * k + (here.x - p.x) * hand.x, y = py + vy * k + (here.y - p.y) * hand.y
              x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
            }
            let ex = x0 > 0 ? x0 : x1 < 0 ? x1 : 0, ey = y0 > 0 ? y0 : y1 < 0 ? y1 : 0
            const off = Math.hypot(ex, ey) / L.u, follow = Math.hypot(vx, vy) > 0.03 * L.u
            calm = off < TUNE.still
            if (calm) ex = ey = 0
            // 不用动就真的不动
            if (calm && !follow && !finger.run && t - finger.at < 1500) continue
            finger.run = follow
            const sx = follow ? -vx / hand.x : 0, sy = follow ? -vy / hand.y : 0
            end = { x: here.x - ex / hand.x, y: here.y - ey / hand.y }
            const ms = Math.max(12, Math.min(45, Math.hypot(end.x - here.x, end.y - here.y) / 5))
            goalAt = follow ? [[end.x + sx * ms, end.y + sy * ms, ms], [end.x + sx * 260, end.y + sy * 260, 260]] : [[end.x, end.y, ms]]
          } else {
            // 手指真正到位要等移动做完；到位之后停到下一次移动为止
            const arrive = ms + over, span = Math.max(60, round), q = hand.ease < 3 ? 0 : Math.exp(-arrive / hand.ease)
            const then = { x: here.x + (shownAt.x - here.x) * q, y: here.y + (shownAt.y - here.y) * q }
            end = push(then, spot(lock, n0 + arrive + span * 0.8), span * 0.8)
          }
        } else {
          tilt = here.y * hand.y
          // 正在转过去找，边转边看，不重复下命令
          if (canGlide && t < turning) continue
          const e = await search()
          if (!e) { if (t - finger.at < 1500) continue; end = here } else end = { x: here.x - e.x / hand.x, y: here.y - e.y / hand.y }
          ms = 40
          if (canGlide) { goalAt = [[end.x, end.y, 90]]; turning = Date.now() + 420 }
        }
        let dx = end.x - here.x, dy = end.y - here.y
        // 误差不到手指的一个像素，就没法再准了
        if (!canGlide && lock && Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && t - finger.at < 1500) continue
        const far = Math.max(1, Math.abs(dx) / (L.hand.dx * 0.7), Math.abs(dy) / (L.hand.dy * 0.7))
        dx /= far; dy /= far
        if (far > 1) goalAt = canGlide ? [[here.x + dx, here.y + dy, 60]] : null
        // 手指快滑到头了：松开，下一帧确认没弹出强化卡片，再回到中间重新按
        if (!room(L, here.x + dx - finger.sx, here.y + dy - finger.sy)) { await lift(); continue }
        // 移动和要下一帧一起发出去，少来回一趟
        const w = Date.now(), going = goalAt ? glide(goalAt) : drag(dx, dy, ms)
        if (lock || goalAt) { soon = cam.next(); soon.catch(() => 0) }
        try {
          await going; lost = 0; cost.move += Date.now() - w; cost.moves++
          if (!goalAt) over = over * 0.8 + Math.min(200, Math.max(0, Date.now() - w - ms)) * 0.2
          if (lastMove) round = round * 0.8 + Math.min(400, w - lastMove) * 0.2
          lastMove = w
        } catch (e) {
          if (!/松开/.test(e.message) || ++lost > 5) throw e
          finger.h = null; continue
        }
        log.swipes++
        // 转过去找人，等画面跟上再看
        if (!lock && !goalAt) await sleep((hand.lag + hand.ease * 1.5) / 1000)
        continue
      }

      // 下面是滑动的做法。画面还没缩回来时，离准心近的照样能瞄，只是距离偏大，少滑一点
      if (got < freed + 20) continue
      const settled = got - freed >= hand.settle
      if (shown) report()
      if (trail && settled) { correct(hand, trail.seen, seen, trail.dx, trail.dy, L); trail = null }
      let list, lead = spent + 60
      if (!settled) {
        if (near < 0 || near > 200) continue
        list = seen.map(a => ({ ...a, vx: 0, vy: 0 })); prev = null
      } else {
        if (!prev || got - prev.t > 300) { prev = { t: got, seen }; continue }
        if (got - prev.t < 60) continue
        list = withSpeed(seen, prev.seen, got - prev.t, L); prev = null
      }
      const goal = pickTarget(list, lead, L, keep)
      let e
      if (goal) { e = bend(goal, L, L.focus); empty = 0 } else e = await search()
      keep = goal ? { x: L.aim.x, y: L.aim.y } : null
      if (!e || Math.hypot(e.x, e.y) < 16 * L.u) continue
      // 敌人在右边，画面要往左移，所以位移是负的
      const k = settled ? 1 : 0.7
      const dx = clamp(-e.x * k / hand.x, L.hand.dx), dy = clamp(-e.y * k / hand.y, L.hand.dy)
      if (Math.hypot(dx, dy) < 5) continue
      const at = Date.now()
      await swipe(L.hand.x - dx / 2, L.hand.y - dy / 2, L.hand.x + dx / 2, L.hand.y + dy / 2)
      log.swipes++
      freed = Date.now()
      // 慢速滑动做完后还要等 FDS 核对约 1.4 秒，画面在那之前就转好了
      if (!quickSwipe) freed -= hand.settle
      spent = spent * 0.7 + Math.min(freed - at, 650) * 0.3
      shown = goal ? Math.round(e.x / L.u) + "," + Math.round(e.y / L.u) : null
      trail = settled ? { seen, dx, dy } : null
      tilt += dy * hand.y
      if (goal) sweep = 0
    }
  } finally { try { await lift() } catch (e) { } await cam.stop() }
  if (!began) return
  rec.total()
  if (look) { await save(); await rec.pictures(); print(canSave ? "记录存在 下载/FDS-AimAI" : "没存成文件"); return }
  say("这一局结束：移动 " + log.swipes + " 次，点霰弹 " + log.shots + " 次，" + (canHold ? "锁过 " + locked + " 个敌人，跳过残影 " + ghosts + " 次，从选中到压住一般 " + (reach.length ? Math.round(middle(reach)) : "？") + " 毫秒，误差一般 " + (bad.length ? Math.round(middle(bad)) : "？") : "最近的敌人一般差 " + (errs.length ? Math.round(middle(errs)) : "？")))
  await save()
  await saveData()
  await rec.pictures()
  say("灵敏度 横 " + hand.x.toFixed(2) + " 竖 " + hand.y.toFixed(2))
  say((heat.fires.length ? "激光一般开火 " + (middle(heat.fires) / 1000).toFixed(1) + " 秒，冷却 " + (heat.cools.length ? (middle(heat.cools) / 1000).toFixed(1) : "？") + " 秒\n" : "") + "没按上重按 " + deafs + " 次")
  await save()
  await rec.pictures()
  if (canSave) for (let i = 0; i < pictures.length; i++) try { await pictures[i].save(DIR + "/试滑" + (i + 1) + ".png") } catch (e) { print("截图没存：" + e.message); break }
  if (canSave) print("记录存在 下载/FDS-AimAI")
}
const DIR = "/sdcard/Download/FDS-AimAI"

// ---- 采数据 ----
// 只记事实，不做判断，拿去搭模拟环境。push 为真时插件自己按着乱推，量手指和画面的关系；为假时完全不碰屏幕，记人是怎么打的
// 每行开头：帧=一帧画面 推=给手指的一段路线 按/松=手指 卡=强化卡片 雷=雷达 态=血和充能
async function collect(push) {
  const name = push ? "推" : "人", stamp = String(Math.floor(Date.now() / 60000) % 100000), rec = recorder(name + stamp, () => { })
  const cam = await watch({ scale: 2 }), out = [], zero = Date.now(), T = t => Math.round(t - zero)
  let part = 0, n = 0, began = 0, gone = 0, card = false, paused0 = 0, rest0 = 0, past = [], next = 0, shot = 0, odd = 0, oddAt = 0, lost = 0, frames = 0, told = 0, bad = ""
  const put = async all => {
    let size = 0; for (const l of out) size += l.length + 1
    while (out.length && (all || size > 44000)) {
      let k = 0, c = 0
      while (k < out.length && c + out[k].length < 44000) c += out[k++].length + 1
      await fds("file write " + quote(DIR + "/采集-" + name + stamp + "-" + String(part).padStart(2, "0") + ".txt") + " " + quote(out.slice(0, k).join("\n")))
      out.splice(0, k); part++; size -= c
    }
  }
  const sizes = [8, 15, 30, 60, 110, 180, 280], rest = [350, 500, 700]
  // 一次试推：有时一下推到位，有时匀速走，有时来回划
  const nudge = async L => {
    const h = raw(Date.now()), a = Math.random() * 6.283, d = sizes[Math.floor(Math.random() * sizes.length)], kind = Math.random()
    let x = Math.cos(a) * d, y = Math.sin(a) * d * 0.5
    // 离中间远了就往回推，免得没地方走、也免得一直抬着头
    if ((finger.x - finger.sx + h.x - L.hand.x) * x > 0 && Math.abs(finger.x - finger.sx + h.x - L.hand.x) > L.hand.dx * 0.35) x = -x
    if (h.y * y > 0 && Math.abs(h.y) > 40) y = -y
    let way, wait
    if (kind < 0.6) { const ms = [12, 40, 100][Math.floor(Math.random() * 3)]; way = [[h.x + x, h.y + y, ms]]; wait = ms + rest[Math.floor(Math.random() * 3)] }
    else if (kind < 0.85) { const ms = 600 + Math.random() * 900; way = [[h.x + x, h.y + y, ms]]; wait = ms + 300 }
    else { way = [[h.x + x, h.y + y, 150], [h.x - x, h.y - y, 450], [h.x, h.y, 600]]; wait = 950 }
    // 别滑到左边的雷达和按钮上，也别滑出屏幕
    const fit = (v, now, mid, d) => { const zero = finger[now] - finger["s" + now]; return Math.max(mid - d, Math.min(mid + d, zero + v)) - zero }
    for (const p of way) { p[0] = fit(p[0], "x", L.hand.x, L.hand.dx * 0.95); p[1] = fit(p[1], "y", L.hand.y, L.hand.dy * 0.7) }
    const t0 = Date.now()
    await glide(way)
    out.push("推 " + T(t0) + " " + (Date.now() - t0) + " " + h.x.toFixed(1) + "," + h.y.toFixed(1) + " " + way.map(p => p[0].toFixed(1) + "," + p[1].toFixed(1) + "," + Math.round(p[2])).join(" "))
    next = Date.now() + wait
  }
  print(push ? "采数据：插件自己推。进游戏开始一局；弹出强化卡片时请你来选，别的时候别碰屏幕" : "采数据：你来打，插件只看不碰。进游戏照平时的打法打一局")
  try {
    while (true) {
      const f = await cam.next(), at = Date.now() - f.age
      if (f.width < f.height) { await sleep(0.3); continue }
      const L = layout(f.width, f.height); L.focus = 0.6 * L.w; n++
      // 充能环在，就是在战斗。每帧都看太慢，隔几帧看一次；看不到敌人时马上看
      const seen = await enemies(f, L)
      if (!began || card || !seen.length || n % 6 === 0) {
        const ring = readRing(await f.pixels({ area: L.ringBox }), L)
        if (!ring.on) {
          if (finger.h) { await lift(); out.push("松 " + T(Date.now())) }
          past = []
          if (await choosing(f, L)) {
            gone = 0
            if (!card && began) { card = true; paused0 = at; out.push("卡 " + T(at)); await put(false); try { out.push("卡字 " + splitCards(await fds("screen ocr"), L).join("/")) } catch (e) { } }
          } else if (began && !gone) gone = at
          if (gone && (at - gone > 5000 || (at - began - rest0 > 178000 && at - gone > 800))) break
          await sleep(0.05); continue
        }
        if (!began) { began = at; out.push("始 " + T(at) + " " + f.width + "x" + f.height + " 单位" + L.u.toFixed(4)); print("开始记录") }
        if (card) { card = false; rest0 += at - paused0; out.push("续 " + T(at)) }
        if (at - began - rest0 > 181500) break
        gone = 0
        if (n % 12 === 0) out.push("态 " + T(at) + " 血" + Math.round(readHp(await f.pixels({ area: L.hpBox })) * 1000) + " 充" + Math.round(ring.charge * 100))
        else if (n % 12 === 6) out.push("雷 " + T(at) + " " + (await f.find("#a04545", { near: 50, area: L.radar.box, min: Math.max(4, Math.round(16 * L.u * L.u)), limit: 40 })).map(a => Math.round((a.x - L.radar.x) / L.u) + "," + Math.round((a.y - L.radar.y) / L.u) + "," + Math.round(a.size / L.u / L.u)).join(" "))
      }
      frames++
      if (n % 3 === 0) { await markBig(f, L, seen); await markElite(f, L, seen); await markTen(f, L, seen) }
      const sky = (await stars(f, L)).map(a => ({ ...bend(a, L, L.focus), s: a.s })), flat = seen.map(a => bend(a, L, L.focus)), mark = await readMark(f, L)
      // 这一帧比上一帧，镜头转了多少：星星和敌人都拿来对
      let m = null, ref = null
      // 先和上一帧比；转得太快星星拖影，就和更早的清楚画面比
      for (const o of past) {
        if (at - o.at > 1200) break
        const goal = Math.min(sky.length, o.sky.length); let b = null
        const test = c => { if (!c) return; const v = agree(c, o.sky, sky, o.flat, flat, L); if ((v.n > 4 || v.k > 1) && (!b || v.score > b.score)) b = v }
        const sure = () => b && b.S > 0.55 && b.n > 6 && (!o.flat.length || b.E > 0.4)
        test({ x: 0, y: 0 })
        // 自己推的时候大概知道转了多少，按画面晚 0.1 到 0.4 秒各猜一遍
        if (push) for (const d of [150, 100, 220, 300, 400]) { if (sure()) break; const p = raw(o.at - d), q = raw(at - d); test(hop(o.sky, sky, { x: (p.x - q.x) * 3.35, y: (p.y - q.y) * 3.35 }, L, 220)) }
        if (!sure()) test(hop(o.sky, sky, { x: 0, y: 0 }, L, 300))
        if (!sure()) test(hop(o.sky, sky, { x: 0, y: 0 }, L, 1000))
        if (!sure()) herd(o.flat, flat, L).forEach(test)
        if (b && (!m || b.score > m.score + 0.15)) { m = b; m.of = goal; m.k0 = o.flat.length; ref = o }
        if (sure()) break
        if (Date.now() - at > 160) break
      }
      if (past.length && !(m && m.S > 0.55)) lost++
      const R = v => (v / L.u).toFixed(1)
      out.push("帧 " + T(at) + " " + Math.round(Date.now() - at) + " " + (m ? R(m.x) + "," + R(m.y) + "," + m.n + "/" + m.of + "," + m.k + "/" + m.k0 + "," + T(ref.at) : "-") + " " + mark.join(",") + " " + seen.map(a => Math.round((a.x - L.aim.x) / L.u) + "," + Math.round((a.y - L.aim.y) / L.u) + (a.big ? "B" : "") + (a.top ? "T" : "")).join(" "))
      past.unshift({ at, sky, flat }); past.length = Math.min(past.length, 6)
      const clock = (at - began - rest0) / 1000
      if (at > shot) { shot = at + 10000; await rec.score(f, L, "采集-" + name + stamp + "-分数-" + T(at)) }
      if (push) {
        try {
          if (!finger.h) { const t0 = Date.now(); await press(L); out.push("按 " + T(t0) + " " + (Date.now() - t0)); next = Date.now() + 600 }
          else if (Date.now() > next) await nudge(L)
        } catch (e) { if (!/松开/.test(e.message)) throw e; finger.h = null; out.push("松 " + T(Date.now()) + " 自动") }
      }
      if (out.length > 1500) await put(false)
      if (at - told > 15000) { told = at; print("已记 " + Math.round((at - began) / 1000) + " 秒，" + frames + " 帧") }
    }
  } catch (e) { bad = e.message; out.push("断 " + e.message) }
  finally { try { await lift() } catch (e) { } await cam.stop() }
  await put(true)
  await rec.pictures()
  print((bad ? "中途断了：" + bad + "\n" : "") + "采集完成：" + frames + " 帧，镜头没量准 " + lost + " 次。\n请把 下载/FDS-AimAI 里名字是「采集-" + name + stamp + "-」开头的 " + part + " 个 txt 文件发给 Claude")
}

const mode = await input("FDS-AimAI", ["采数据：我来打", "采数据：机器试推", "自动玩：火炮", "自动玩：激光"])
if (mode === "采数据：我来打") await collect(false)
else if (mode === "采数据：机器试推") await collect(true)
else if (mode && mode.startsWith("自动玩")) { MAIN = mode.endsWith("激光") ? "离子" : "火炮"; await play(false, MAIN === "火炮") }
