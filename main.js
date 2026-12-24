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
  const hits = await f.find("#9b4a4a", { near: 38, min: Math.round(60 * L.u * L.u), limit: 200 })
  return hits.filter(a => isMarker(L, a)).map(a => ({ x: a.x, y: a.y }))
}
// 雷达上的敌人，给出偏离正前方的角度（弧度，右边为正）
async function radar(f, L) {
  const hits = await f.find("#a04545", { near: 45, area: L.radar.box, min: Math.max(4, Math.round(16 * L.u * L.u)), limit: 40 })
  return hits.map(a => ({ a: Math.atan2(a.x - L.radar.x, L.radar.y - a.y), size: a.size }))
    .filter(a => Math.abs(a.a) < 1.75)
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

// ---- 转了多少：比较滑动前后的星星 ----
async function stars(f, L) {
  const k = 4 * L.u
  const box = [L.w * 0.2, L.h * 0.15, L.w * 0.97, L.h * 0.86].map(Math.round)
  const w = Math.round((box[2] - box[0]) / k), h = Math.round((box[3] - box[1]) / k)
  const p = await f.pixels({ area: box, width: w, height: h })
  const v = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const r = p.data[i * 4], g = p.data[i * 4 + 1], b = p.data[i * 4 + 2]
    v[i] = r - b > 40 ? 0 : Math.min(r, g, b)
  }
  const found = []
  const cx = (L.aim.x - box[0]) / k, cy = (L.aim.y - box[1]) / k
  for (let y = 3; y < h - 3; y++) for (let x = 3; x < w - 3; x++) {
    const i = y * w + x, c = v[i]
    if (c < 45 || (Math.abs(x - cx) < 28 && Math.abs(y - cy) < 28)) continue
    if (c < v[i - 1] || c < v[i - w] || c <= v[i + 1] || c <= v[i + w]) continue
    const around = (v[i - 3] + v[i + 3] + v[i - 3 * w] + v[i + 3 * w]) / 4
    if (c - around > 18) found.push({ x: x * k, y: y * k, s: c - around })
  }
  found.sort((a, b) => b.s - a.s)
  // 每一小块最多留 3 个，免得都挤在船身上
  const cell = new Map(), out = []
  for (const p of found) {
    const c = Math.floor(p.x / (160 * L.u)) * 100 + Math.floor(p.y / (160 * L.u)), n = cell.get(c) || 0
    if (n < 3) { cell.set(c, n + 1); out.push({ x: p.x + box[0], y: p.y + box[1], s: p.s }) }
    if (out.length >= 140) break
  }
  return out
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
  for (const k of [0.4, 0.5, 0.6, 0.75, 1]) {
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
// 伤害只加在伴随武器上，所以一门都没有时先解锁；血够时回血没有用
function cardScore(text, s) {
  if (/回血|修复|维修|恢复/.test(text)) return s.hp < 0.3 ? 200 : s.hp < 0.5 ? 80 : 3
  if (/解锁|新增|部署/.test(text)) return (s.left < 15 ? 40 : 100) + (/离子/.test(text) ? 4 : /导弹/.test(text) ? 2 : 0)
  if (/得分/.test(text)) return s.left < 45 ? 95 : 45
  if (/伴随/.test(text) && s.weapons === 0) return 20
  if (/伤害|射速|攻速|冷却|暴击|数量|充能/.test(text)) return 75 + 5 * Math.min(4, s.weapons)
  return 50
}
// 「文字  x,y」一行一个，按离哪张卡近分成三份
function splitCards(ocr, L) {
  const out = ["", "", ""]
  for (const line of ocr.split("\n")) {
    const m = /^(.*?)\s+(\d+),(\d+)$/.exec(line)
    if (!m || +m[3] < 230 * L.u || +m[3] > 940 * L.u) continue
    const k = L.cards.findIndex(x => Math.abs(+m[2] - x) < 280 * L.u)
    if (k >= 0) out[k] += m[1] + " "
  }
  return out.map(t => t.replace(/\s+/g, ""))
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

// ---- 一直按住 ----
// 按住时画面保持放大，不用每次等它恢复。要 FDS 有 hold，没有就用滑动
const canHold = typeof hold === "function"
const finger = { h: null, x: 0, y: 0, at: 0 }
async function press(L) {
  finger.x = L.hand.x; finger.y = L.hand.y
  finger.h = await hold(Math.round(finger.x), Math.round(finger.y))
  finger.at = Date.now()
}
async function lift() { const h = finger.h; finger.h = null; if (h) await h.up() }
// 手指还能不能再走这么远
const room = (L, dx, dy) => Math.abs(finger.x + dx - L.hand.x) <= L.hand.dx * 0.8 && Math.abs(finger.y + dy - L.hand.y) <= L.hand.dy * 0.8
async function drag(dx, dy, ms) {
  finger.x += dx; finger.y += dy
  await finger.h.move(Math.round(finger.x), Math.round(finger.y), ms)
  finger.at = Date.now()
}
async function calibrateHold(cam, hand, say) {
  const got = { x: [], y: [] }
  const look = async () => { const f = await cam.next(), L = layout(f.width, f.height); return { L, p: await stars(f, L) } }
  let v = await look()
  await press(v.L)
  await sleep(0.6)
  for (const [sx, sy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    v = await look()
    const dx = sx * 160 * v.L.u, dy = sy * 120 * v.L.u
    await drag(dx, dy, 60)
    await sleep(0.12)
    await cam.next()
    const n = await look(), m = shift(v.p, n.p, v.L)
    say("按住试移 " + Math.round(dx) + "," + Math.round(dy) + " → " + (m ? "画面动了 " + Math.round(m.x) + "," + Math.round(m.y) + "（对上 " + m.best + "，次好 " + m.second + "）" : "没量出来"))
    if (m) { hand.focus = m.k; got[sx ? "x" : "y"].push(sx ? m.x / dx : m.y / dy) }
  }
  const ok = k => got[k].length && got[k].every(a => a * got[k][0] > 0 && Math.abs(a) > 0.05 && Math.abs(a) < 10)
  for (const k of ["x", "y"]) if (ok(k)) hand[k] = got[k].reduce((a, b) => a + b) / got[k].length
  if (ok("x") && !ok("y")) hand.y = hand.x
  if (ok("y") && !ok("x")) hand.x = hand.y
  say("按住时灵敏度 横 " + hand.x.toFixed(2) + " 竖 " + hand.y.toFixed(2))
}

async function play(look) {
  // x、y：手指每滑 1 像素画面移动多少。往右滑是往右看，画面往左走，所以是负的
  const hand = { x: -0.8, y: -0.8, settle: 300, focus: 0.6 }
  const s = { hp: 1, weapons: 0, left: 180 }
  const log = { swipes: 0, shots: 0, cards: [] }, notes = []
  const say = t => { print(t); notes.push(t) }
  const cam = await watch({ scale: 1 })
  let began = 0, paused = 0, gone = 0, prev = null, keep = null, lastShot = 0, readyAt = 0, spent = 160, told = 0, empty = 0, sweep = 0, tilt = 0, tries = 0, pictures = [], shown = null, errs = [], trail = null, freed = 0, lost = 0, loops = 0, savedAt = 0
  print("切到游戏，进入射击演练。想停就点通知栏里的「停止」。")
  // 记录存成文件，方便事后找原因。没开「手机文件」就只显示
  let canSave = true
  const save = async () => {
    if (!canSave) return
    try { await fds("file write " + quote(DIR + "/记录.txt") + " " + quote(notes.join("\n"))) }
    catch (e) { canSave = false; print("记录没存成文件：" + e.message) }
  }
  say("AimAI 第 3 版，" + (canHold ? "一直按住" : "滑动"))
  await save()
  try {
    while (true) {
      const f = await cam.next()
      const got = Date.now() - f.age
      if (f.width < f.height) { await sleep(0.3); continue }
      const L = layout(f.width, f.height), t = Date.now()
      L.focus = hand.focus * L.w

      const ring = readRing(await f.pixels({ area: L.ringBox }), L)
      // 战斗画面里不会有强化卡片，看到充能环就不用再找
      if (!ring.on && await choosing(f, L)) {
        prev = null; shown = null; gone = 0
        if (look) { print("看到强化选择"); await sleep(2); continue }
        await lift(); trail = null
        const from = Date.now()
        await sleep(0.4)
        let cards = ["", "", ""]
        try { cards = splitCards(await fds("screen ocr"), L) } catch (e) { say("没认出卡片文字：" + e.message) }
        const score = cards.map(c => cardScore(c, s))
        // 点了没反应就依次换一张，不在同一张上卡住
        const order = [0, 1, 2].sort((a, b) => score[b] - score[a])
        const k = order[Math.floor(tries / 2) % 3]
        // 战斗暂停着，趁这时候存记录
        if (tries === 0) await save()
        await tap(L.cards[k], L.cardTap)
        await sleep(0.8)
        if (!(await choosing(await cam.next(), L))) {
          tries = 0
          if (/解锁|新增|部署/.test(cards[k])) s.weapons++
          log.cards.push(cards[k] || "没认出的卡")
          say("强化：" + cards.map((c, i) => (i === k ? "【" + c + "】" : c)).join(" / "))
        } else tries++
        if (began) paused += Date.now() - from
        continue
      }

      if (!ring.on) {
        await lift()
        prev = null; shown = null; trail = null
        if (!began) { await sleep(0.3); continue }
        gone = gone || t
        if (t - gone > 5000) break
        await sleep(0.2)
        continue
      }
      gone = 0
      if (!began) {
        began = t; say("开始，画面 " + f.width + "x" + f.height)
        if (!look) {
          if (canHold) try { await calibrateHold(cam, hand, say) } catch (e) {
            if (!/松开/.test(e.message)) throw e
            finger.h = null; say("校准时手指松开了，先用估计的灵敏度：" + e.message)
          }
          else { say("这个版本的 FDS 不能一直按住，用滑动代替"); pictures = await calibrate(cam, hand, say) }
          continue
        }
      }
      s.left = Math.max(0, 180 - (t - began - paused) / 1000)
      loops++
      if (loops % 10 === 1) s.hp = readHp(await f.pixels({ area: L.hpBox }))
      if (!look && t - savedAt > 20000) { savedAt = t; await save(); continue }
      const seen = await enemies(f, L)

      if (look) {
        if (t - told > 1000) {
          told = t
          const r = await radar(f, L)
          print("敌人 " + seen.length + "，雷达 " + r.length + "，充能 " + Math.round(ring.charge * 100) + "%，血 " + Math.round(s.hp * 100) + "%，延迟 " + f.age + " 毫秒")
        }
        continue
      }

      // 充能满了：准心附近有敌人就放，等 3 秒还没有也放，免得浪费
      if (ring.full) {
        readyAt = readyAt || t
        const close = seen.some(a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y) < 130 * L.u)
        if (t - lastShot > 1500 && (close || t - readyAt > 3000)) {
          await lift()
          await tap(L.ring.x, L.ring.y)
          lastShot = Date.now(); log.shots++; prev = null; shown = null; trail = null
          if (!canHold) await sleep(hand.settle / 1000)
          continue
        }
      } else readyAt = 0

      const near = seen.length ? Math.min(...seen.map(a => Math.hypot(a.x - L.aim.x, a.y - L.aim.y))) / L.u : -1
      const report = () => {
        if (near >= 0) errs.push(near)
        if (t - told > 1500) { told = t; say(Math.round(180 - s.left) + "秒 敌人" + seen.length + " 上次目标偏 " + (shown || "无") + " 现在最近差 " + Math.round(near) + " 延迟" + f.age + " 每轮" + Math.round((t - began - paused) / loops) + "毫秒 灵敏度 " + hand.x.toFixed(2) + "/" + hand.y.toFixed(2)) }
      }
      // 看不到敌人时往哪转：先按雷达左右转，雷达说就在前面就上下找
      const search = async () => {
        if (++empty < 3) return null
        const r = (await radar(f, L)).sort((a, b) => Math.abs(a.a) - Math.abs(b.a))
        if (!r.length) return null
        // 敌人大多在开局时的高度附近，转过去的同时把上下也摆回来
        if (Math.abs(r[0].a) > 0.2) { sweep = 0; return { x: clamp(r[0].a, 0.6) * L.focus, y: tilt } }
        const to = [0, 0.45, -0.45, 0.8, -0.8][sweep++ % 5] * L.h
        return { x: r[0].a * L.focus, y: tilt - to }
      }

      if (canHold) {
        if (!finger.h) { await press(L); trail = null; await sleep(0.15); continue }
        // 只用移动之后才拍到的画面
        if (got < finger.at + 20) continue
        const mx = trail ? trail.dx * hand.x : 0, my = trail ? trail.dy * hand.y : 0
        if (trail && (trail.dx || trail.dy)) correct(hand, trail.seen, seen, trail.dx, trail.dy, L)
        const list = withSpeed(seen, trail ? trail.seen : [], trail ? got - trail.t : 0, L, mx, my)
        report()
        const goal = pickTarget(list, 80, L, keep)
        let e
        if (goal) { e = { x: goal.x - L.aim.x, y: goal.y - L.aim.y }; empty = 0; keep = { x: L.aim.x, y: L.aim.y } }
        else { e = await search(); keep = null }
        trail = { t: got, seen, dx: 0, dy: 0 }
        if (!e || Math.hypot(e.x, e.y) < 9 * L.u) {
          // 3 秒不动 FDS 会自动松手，原地动一下
          if (t - finger.at > 1500) try { await drag(0, 0, 20) } catch (x) { if (!/松开/.test(x.message)) throw x; finger.h = null }
          continue
        }
        shown = Math.round(e.x / L.u) + "," + Math.round(e.y / L.u)
        const dx = clamp(-e.x * 0.9 / hand.x, L.hand.dx * 0.7), dy = clamp(-e.y * 0.9 / hand.y, L.hand.dy * 0.7)
        if (Math.hypot(dx, dy) < 2) continue
        // 手指快滑到头了：松开，回到中间重新按
        if (!room(L, dx, dy)) { await lift(); await press(L); trail = null; await sleep(0.08); continue }
        try { await drag(dx, dy, Math.hypot(dx, dy) > 150 * L.u ? 60 : 25); lost = 0 } catch (e) {
          if (!/松开/.test(e.message) || ++lost > 5) throw e
          finger.h = null; trail = null; continue
        }
        log.swipes++
        trail.dx = dx; trail.dy = dy; tilt += dy * hand.y
        if (goal) sweep = 0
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
  if (look || !began) return
  say("这一局结束：移动 " + log.swipes + " 次，点霰弹 " + log.shots + " 次，最近的敌人一般差 " + (errs.length ? Math.round(middle(errs)) : "？"))
  say("灵敏度 横 " + hand.x.toFixed(2) + " 竖 " + hand.y.toFixed(2))
  say("强化：" + (log.cards.join("，") || "没有"))
  try { say("结算画面：\n" + await fds("screen ocr")) } catch (e) { say("没读到结算画面：" + e.message) }
  await save()
  if (canSave) for (let i = 0; i < pictures.length; i++) try { await pictures[i].save(DIR + "/试滑" + (i + 1) + ".png") } catch (e) { print("截图没存：" + e.message); break }
  if (canSave) print("记录存在 下载/FDS-AimAI")
}
const DIR = "/sdcard/Download/FDS-AimAI"

const mode = await input("FDS-AimAI", ["自动玩一局", "只看不动", "退出"])
if (mode === "自动玩一局") await play(false)
else if (mode === "只看不动") await play(true)
