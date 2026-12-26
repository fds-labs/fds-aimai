// 模拟靶场：直接跑真的 main.js，一局几秒。手感、敌人轨迹、命中范围、火力、画面间隔都来自真机采集（tools/plant.py、tools/tracks.py）
// node test/range.js 主程序路径 种子,种子 [JSON 参数]
const fs = require("fs"), path = require("path")
const AF = Object.getPrototypeOf(async function () { }).constructor
const W = 2640, H = 1200, U = 1200 / 1171, REAL = 2124, SCRIPT = JSON.parse(fs.readFileSync(path.join(__dirname, "script.json"))), LEVELS = { 1: JSON.parse(fs.readFileSync(path.join(__dirname, "spawns.json"))), 4: JSON.parse(fs.readFileSync(path.join(__dirname, "spawns4.json"))) }, TENP = JSON.parse(fs.readFileSync(path.join(__dirname, "tens.json"))), DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "real.json")))
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const STUB = `
async function enemies(f, L) { return f.sim.foes() }
async function markAll(f, L, seen, clock, first) { if (seen.length) f.sim.spend(8); for (const a of seen.slice().sort((x, y) => first(x) - first(y)).slice(0, 7)) { a.big = f.sim.big(a); a.ten = !!(a.o && a.o.ten) && (!f.sim.flick || f.sim.flick()) } }
async function markBig(f, L, seen) { for (const a of seen) a.big = f.sim.big(a) }
async function eagles(f, L) { f.sim.spend(25); return f.sim.icons(L) }
async function markTops(f, L, seen) { f.sim.spend(22); for (const a of seen) a.top = f.sim.label(a) }
async function markElite(f, L, seen) { for (const a of seen) a.top = !!(a.o && a.o.top) }
async function oddGold() { return false }
async function markTen(f, L, seen) { f.sim.spend(12); for (const a of seen) { a.ten = !!(a.o && a.o.ten); a.bolt = !!(a.o && a.o.bolt) } }
async function readMark(f, L) { return f.sim.mark() }
async function radar(f, L) { return f.sim.radar() }
function readRing(p) { return p.sim.ring() }
function readDial(p) { return p.sim.head() }
function firingNow(p) { return p.sim.ult() }
function readTime(p) { return p.sim.left() }
function readHp() { return 1 }
function readExp(p) { return p.sim.exp() }
async function squadBar(f, L, q) { f.sim.spend(6); return f.sim.squad(q) }
function golden(p) { return Array.from({ length: 1400 }, (_, i) => i % 4) }
async function choosing(f) { return f.sim.card() }
async function stars(f, L) { return f.sim.sky() }
`
async function game(file, seed, o = {}) {
  const START = o.real ? 42 * 3.305 / 2124 : 0
  const o0 = o, four = o.level === 4, SPAWNS = LEVELS[o.level || 1]
  const R = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(6.283 * R())
  const P = Object.assign({ gain: 3.387, lag: 72, ease: 41, jitter: 26, spike: 0.05, spikeMs: 200, hpN: 3, hpB: 8, cadence: 850, flight: 150, press: 85, hit: 26, slow: 0.78, dead: 0 }, o)
  // 第 28 版真机：锁上约 0.5 秒后第一炮命中，之后每 0.22 秒一炮；开局 2 炮一个，舰船多一半，越往后越硬
  if (o.boss) Object.assign(P, { flight: 480, cadence: 220, hpN: 2, hpB: 7 })
  // 训练时每局换一种手机和游戏状况，免得只适应一种
  if (o.rand) Object.assign(P, { gain: 3.387 + gauss() * 0.05, lag: 60 + R() * 60, jitter: 15 + R() * 45, spike: 0.02 + R() * 0.12, hpN: 2 + Math.floor(R() * 2), hpB: 6 + Math.floor(R() * 6), cadence: 700 + R() * 300, flight: 80 + R() * 250, press: 70 + R() * 120, slow: 0.65 + R() * 0.35 }, o.boss ? { flight: 380 + R() * 180, cadence: 190 + R() * 70, hpN: 1.5 + R() * 0.5, hpB: 6 + R() * 3 } : {}, o.fix || {})
  if (o.lagAdd) P.lag += o.lagAdd
  let now = 1e6, combat = 0, yaw = 0, pitch = START, aimY = 0, aimP = START, down = null, plan = null, pos = null, late = [], lastArrive = 0, spikeTill = 0, extra = 0, spikeNext = 1e6
  const tenPos = [[-0.1, -0.036, 0], [0.75, -0.146, -0.00004], [0.5, 0, 0], [0.2, -0.062, 0], [0.49, -0.14, 0]], tenAt = [46.5, 84, 90, 138, 160].map(v => v + gauss() * 0.6); // 第 26 版真机那局录到的 ×10
   let tenN = 0, tenK = 0, shipK = 0, jump = 0, ultAt = 0, bumped = false, topK = 0, wild = 1, vis = 0, visN = 0, topP = 0, slip = [0, 0], slipAt = 0, idle = 0, emptyAt = 0, bossed = false, tens = 0, deaf = false, deafs = 0, cards = 0, card = 0, nextCard = 9, score = 0, kills = 0, bigKills = 0, charge = 0, ult = 0, ults = 0, fired = 0, shells = [], red = 0, near = 0, move = 0, held = 0, flips = 0, lastV = null
  const beams = [], ULT = { fly: 250 + R() * 150, dps: 0.6 * (60 + R() * 25) }; let flash = 0, topWas = 0, popAt = null
  const start = now + 1500, sky = Array.from({ length: 700 }, () => [(R() - 0.5) * 6.28, (R() - 0.5) * 1.8, 60 + R() * 180]), out = []
  const foes = [], ghosts = [], bits = [], turnsLog = []; let tops = 0, topD = 0, hurtT = 0, swings = 0, tiny = 0, tinyLog = null; const plot = o.boss ? SCRIPT.slice().sort((a, b) => a[0] - b[0]) : []; let early = 0
  // 怪越往后越硬
  const grow = () => o.boss ? 1 + combat / 170000 : 1
  // 敌人：从真机录到的轨迹里，抽当时前后 12 秒内一起出现的一批，照它们走过的路飞；录到头以后按最后的速度接着飘
  const want = () => { const c = DATA.count.filter(q => q[0] <= combat / 1000).pop() || DATA.count[0]; return Math.max(1, Math.round(c[3] * 1.25)) }
  let nextSpawn = 0, wave = 0, presses = 0
  const spawn = () => {
    const c = combat / 1000, pool = DATA.tracks.filter(q => Math.abs(q.t - c) < 12), lead = pool[Math.floor(R() * pool.length)] || DATA.tracks[0]
    const group = DATA.tracks.filter(q => Math.abs(q.t - lead.t) < 0.35 && Math.hypot(q.p[0][1] - lead.p[0][1], q.p[0][2] - lead.p[0][2]) < 0.45), side = R() < 0.5 ? 1 : -1
    for (const q of group) { const n = q.p.length, still = Math.hypot(q.p[n - 1][1] - q.p[0][1], q.p[n - 1][2] - q.p[0][2]) / Math.max(0.3, q.p[n - 1][0] - q.p[0][0]) < 0.006, thick = !q.big && o.boss ? still ? (1.3 + combat / 70000) / grow() : (1 + combat / 600000) / grow() : 1, ship = !q.big && still, u = q.p[n - 1], w = q.p[Math.max(0, n - 3)], dt = Math.max(0.2, u[0] - w[0]), cap = v => Math.max(-0.06, Math.min(0.06, v))
      foes.push({ a: side * q.p[0][1], e: q.p[0][2], path: q.p, side, tail: [cap((u[1] - w[1]) / dt), cap((u[2] - w[2]) / dt)], big: q.big, ship, hp: (q.big ? P.hpB : P.hpN) * thick * grow(), max: (q.big ? P.hpB : P.hpN) * thick * grow(), born: combat, id: ++spawn.id }) }
    nextSpawn = combat + 500 + R() * 900
  }; spawn.id = 0
  const fly = (o, d) => {
    if (o.way) {
      const p = o.way, t = (combat - o.shift - (p === TENP[5] ? Math.max(0, Math.min(TENHOLD, combat - 139300)) : 0)) / 100, T = 3.305 / 2124; let i = 1; while (i < p.length - 1 && p[i][0] < t) i++
      const a = p[i - 1], b = p[i], k = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0]))); o.a = (a[1] + (b[1] - a[1]) * k) * T; o.e = -(a[2] + (b[2] - a[2]) * k) * T; return
    }
    if (o.sharp) {
      if (combat > o.turnAt) { o.turnAt = combat + 600 + R() * 1400; const v = (0.15 + R() * R() * 0.8) / REAL, w = R() * 6.28; o.va = v * Math.cos(w) - Math.sign(o.a - o.a0) * v * 0.5; o.ve = v * Math.sin(w) * 0.6 - Math.sign(o.e - o.e0) * v * 0.4 }
      o.a += o.va * d; o.e = Math.max(-0.3, Math.min(0.3, o.e + o.ve * d)); return
    }
    if (o.fast) { o.a += o.fast * Math.cos((combat - o.born) / 2600) * d; o.e += 0.00005 * Math.sin((combat - o.born) / 900 + o.ph) * d; return }
    if (four) { o.e += o.ve * d; if (o.ve < 0 ? o.e < o.stop : o.e > o.stop) o.ve = 0; return }
    if (!o.path) { o.a += o.va * d; o.e += o.ve * d; return }
    const t = (combat - o.born) / 1000, p = o.path, z = p[p.length - 1]
    if (t >= z[0]) { const k = Math.min(20, t - z[0]); o.a = o.side * (z[1] + o.tail[0] * k); o.e = z[2] + o.tail[1] * k; return }
    let i = 1; while (p[i][0] < t) i++; const k = (t - p[i - 1][0]) / Math.max(0.01, p[i][0] - p[i - 1][0])
    o.a = o.side * (p[i - 1][1] + (p[i][1] - p[i - 1][1]) * k); o.e = p[i - 1][2] + (p[i][2] - p[i - 1][2]) * k
  }
  const at = (a, e) => { let y = a - yaw; y = Math.atan2(Math.sin(y), Math.cos(y)); const z = Math.cos(e) * Math.cos(y); if (z < 0.1) return null
    const X = Math.cos(e) * Math.sin(y), Y = -Math.sin(e), c = Math.cos(pitch), s = Math.sin(pitch), Z2 = z * c - Y * s, Y2 = Y * c + z * s
    return Z2 < 0.1 ? null : [W / 2 + REAL * U * X / Z2, 474 * U + REAL * U * Y2 / Z2] }
  const off = p => p ? Math.hypot(p[0] - W / 2, p[1] - 474 * U) / U : 1e9
  const SL = () => plan && wild > 1 ? wild : Math.hypot(slip[0], slip[1]) < 0.9 ? P.slow : 1
  const KC = [5, 10, 20, 40, 80, 120, 160, 200, 240, 280]
  // 经验条：累计到数就弹卡。照真机弹卡时刻和经验读数对过
  const XC = o.xc || [5, 10.5, 20.5, 43, 75.5, 118, 170.5, 233, 305]; let xp = 0, xp0 = 0, lastS = 0; const pops = [], gains = []
  let upN = 0, upK = 0, JUNK = [[-693, 60], [-852, 45], [-900, 80], [-645, 118], [-718, 20]], boltK = 0, kicked = false, wasX = false, wasY = false, errN = 0, errX = 0, errY = 0
  let lurch = 0; const LURCH = R() * 900
  const TENHOLD = R() < 0.7 ? 700 + R() * 900 : 0
  const fireP = 0.35 + R() * 0.5, luck = Array.from({ length: 30 }, () => R() < fireP), guns = () => luck.slice(0, cards).filter(Boolean).length
  let scene = 0, scened = false, lastW = null, jam = 0
  const AIMY = 474 * U, iconAt = 124.4 + R() * 1.6, glow = [126000 + R() * 30000, 0]; glow[1] = glow[0] + 12000; const JAM = R() < 0.3
  const state = () => now < start ? "menu" : scene ? "scene" : card ? "card" : combat < 180000 ? "fight" : "end"
  const arrive = () => { if (now > spikeTill && R() < P.spike * (combat > 90000 ? 2 : 1) * 0.02) { spikeTill = now + P.spikeMs; } return lastArrive = Math.max(lastArrive, now < spikeTill ? spikeTill + P.lag * 0.5 : now + P.lag + R() * P.jitter) }
  const kill = o => { kills++; xp += o.top ? 4.5 : o.big ? 3 : o.ten || o.bolt ? 1 : o.ship ? 2 : 1; if (four && o.top) { flash = combat + 900; popAt = R() < 0.3 ? [o.a, o.e, combat + 900] : null } if (o.ship) shipK++; if (o.up) upK++; if (combat < 30000) early++; if (o.ten || o.top) tens++; if (o.ten) { tenK++; score += 19 } if (o.bolt) { boltK++; score -= 1; charge = Math.min(1, charge + (P.fastUp ? 0.45 : 0.14)) } if (o.top) topK++; if (o.big) bigKills++; score += o.big ? 3 : o.ship ? 2 : 1; charge = Math.min(1, charge + (P.fastUp ? 3 : 1) * (P.boss ? (o.big ? 0.014 : four ? 0.0078 : 0.007) : o.big ? 0.02 : 0.009)); ghosts.push({ a: o.a, e: o.e, till: combat + 800 }); if (P.boss && R() < 0.6) for (let i = 0; i < 2; i++) { const g = R() * 6.28, d = (35 + R() * 80) / REAL; bits.push({ a: o.a + d * Math.cos(g), e: o.e + d * Math.sin(g), from: combat + R() * 300, till: combat + 350 + R() * 450 }) } foes.splice(foes.indexOf(o), 1) }
  const pass = ms => { while (ms > 0) { const d = Math.min(ms, 10); ms -= d; now += d
    if (plan) { let s = null; for (const p of plan) if (now < p.t1) { s = p; break } const e = plan[plan.length - 1], k = s ? Math.max(0, (now - s.t0) / (s.t1 - s.t0)) : 1, p = s ? [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k] : e.b; if (!deaf) { slip[0] += p[0] - pos[0]; slip[1] += p[1] - pos[1]; if (now - slipAt >= 20) { slipAt = now; if (Math.hypot(slip[0], slip[1]) >= P.dead) late.push([arrive(), slip[0] * SL() * P.gain / (REAL * U), -slip[1] * SL() * P.gain / (REAL * U)]); slip = [0, 0] } }; pos = p; if (!s) { plan = null; wild = 1 } }
    else if (slip[0] || slip[1]) { if (now - slipAt >= 20) { slipAt = now; if (Math.hypot(slip[0], slip[1]) >= P.dead) late.push([arrive(), slip[0] * SL() * P.gain / (REAL * U), -slip[1] * SL() * P.gain / (REAL * U)]); slip = [0, 0] } }
    if ((card || scene) && !o.nofreeze) { late.length = 0; aimY = yaw; aimP = pitch }
    // 中队出场动画：画面切走，圆还亮半秒，之后也没了，推了全不算
    if (o.real && !o.noscene && !scened && combat > 119500) { scened = true; scene = now }
    if (scene && now - scene > 1900) scene = 0
    while (late.length && late[0][0] <= now) { const m = late.shift(); aimY -= -m[1]; aimP += m[2] }
    const k = 1 - Math.exp(-d / P.ease), dy = (aimY - yaw) * k, dp = (aimP - pitch) * k; yaw += dy; pitch = Math.max(-1.2, Math.min(1.2, pitch + dp))
    if (o.player && card && now - card > 2500) { card = 0; cards++ }
    if (state() !== "fight") continue
    if (four && JAM && combat > 126000 && jam < 2800) { jam += d; continue }
    combat += d
    // 复现 70310 局：第 73 秒账错了一大截，左右上下都歪
    if (o.kick && combat > 73000 && !kicked) { kicked = true; const T = 3.305 / 2124; aimY += 253 * T; yaw += 253 * T; aimP -= 285 * T; pitch -= 285 * T }
    // 模拟玩家碰了一下屏幕，镜头被转走
    if (o.bump && combat > 133000 && !bumped) { bumped = true; aimY += 1.6; yaw += 1.6 }
    // 开局四个打完后空 6 秒，看会不会乱转
    if (o.gap && !emptyAt && kills >= 4) { emptyAt = combat; foes.length = 0 }
    const quiet = emptyAt && combat < emptyAt + 6000
    while (o.real && wave < SPAWNS.length && combat > SPAWNS[wave][0] * 1000) {
      const s = SPAWNS[wave++], k = s[5], still = !!s[7], ship = s[7] === "m", hp = k === 4 ? P.hpB * grow() : k === 2 ? (four ? 24 : 22) : k === 1 ? 1 + Math.floor(R() * 2) : P.hpN * grow() * (ship ? 2.2 + combat / 250000 : 1 + combat / 600000)
      if (k === 1) tenN++
      foes.push({ a: s[1] + gauss() * 0.008, e: s[2] + gauss() * 0.008, va: s[3], ve: s[4], big: k === 4, top: k === 2, ten: k === 1 && [2, 3, 6].includes(tenN), bolt: k === 1 && ![2, 3, 6].includes(tenN), ship, hp, max: hp, born: combat, sharp: k < 3 && !four, stop: s[8], a0: s[1], e0: s[2], turnAt: 0, up: k === 3 && !ship && s[2] / (3.305 / 2124) > 75 && [26, 66, 96, 136, 163].some(z => s[0] > z - 1 && s[0] < z + 8) && ++upN, way: k === 1 ? TENP[tenN - 1] : null, shift: four && k === 1 && tenN === 6 && !TENHOLD ? -R() * 600 : 0, life: s[6], id: ++spawn.id })
    }
    while (!o.real && plot.length && combat > plot[0][0] * 1000) { const s = plot.shift(); foes.push({ a: s[1] + gauss() * 0.008, e: s[2] + gauss() * 0.008, va: s[3], ve: s[4], big: false, hp: P.hpN * grow(), max: P.hpN * grow(), born: combat, id: ++spawn.id }) }
    if (!o.real && !quiet && (!o.boss || combat > 47000) && (!foes.length || combat > nextSpawn) && foes.filter(q => !q.top && !q.ten).length < want()) spawn()
    if (four && !lurch && combat > 122300 + LURCH) { lurch = 1; const T = 3.305 / 2124, z = (R() < 0.7 ? 1 : 0) * (50 + R() * 60) * T; aimP -= z; pitch -= z }
    if (quiet && combat > emptyAt + 400) idle += Math.hypot(dy, dp) * REAL
    if (!o.real && o.boss && combat > 118000 && tops < 4 && combat > (bossed || 0)) { bossed = combat + 1500; tops++; const w = R() < 0.5 ? 1 : -1; foes.push({ a: gauss() * 0.45, e: 0.05 + gauss() * 0.05, fast: w * (0.00006 + R() * 0.00005), ph: R() * 6, big: false, top: true, hp: P.topHp || 22, max: P.topHp || 22, born: combat, id: ++spawn.id }) }
    while (!o.real && o.boss && tenAt.length && combat > tenAt[0] * 1000) { tenAt.shift(); tenN++; const z = tenPos[tenN - 1]; foes.push({ a: z[0] + gauss() * 0.05, e: z[1] + gauss() * 0.02, va: z[2], ve: 0, big: false, ten: true, hp: P.hpN * 2, born: combat - 38000, id: ++spawn.id }) }
    if (o.boss && !o.real && ult <= 0) { if (combat > 24000 && !jump) { jump = 1; charge = Math.min(1, charge + 0.28) } if (combat > 101000 && jump === 1) { jump = 2; charge = Math.min(1, charge + 0.18) } }
    for (const o of foes.slice()) { fly(o, d); if (Math.abs(o.a) > 2.2 || Math.abs(o.e) > 0.7 || combat - o.born > (o.life || (o.top ? 1e9 : 45000))) foes.splice(foes.indexOf(o), 1) }
    for (let i = ghosts.length; i--;) if (ghosts[i].till < combat) ghosts.splice(i, 1)
    let m = 1e9, w = null; for (const o of foes) { const p = at(o.a, o.e), q = o.top && p && p[1] > AIMY ? Math.hypot(p[0] - W / 2, (p[1] - AIMY) * 0.45) / U : off(p); if (q < m) { m = q; w = o } }
    for (const o of foes) if (!o.top && !o.big && o.hp < o.max - 0.01 && combat - (o.hit || 0) > 2500) hurtT += d
    if (four && w && w.top && m < 90) { const g = foes.find(b => b.big && Math.abs(b.a - w.a) < 0.023); if (w.cover === undefined) w.cover = R() < 0.5 ? -99 : 4 + R() * (P.coverH || 44); if (g) { const p = at(w.a, w.e); if (p && p[1] - AIMY < w.cover * U) w = g } } lastW = m < P.hit ? w : null
    if (m < P.hit) red += d; if (m < 45) near += d
    topP = Math.max(topP, Math.abs(pitch)); move += Math.hypot(dy, dp) * REAL
    if (four && ult > 0 && ult <= d && R() < 0.4) { const z = (60 + R() * 60) * 3.305 / 2124; aimP -= z; pitch -= z }
    if (four && ult > 0) { ult -= d; charge = 0; if (w && m < 90) beams.push([combat + ULT.fly, w, d / 1000 * (w.top ? ULT.dps : 7.5 * grow()) * Math.pow(1.15, guns() - 4)]) }
    else if (ult > 0) { ult -= d; charge = 0; for (const o of foes.slice()) if (off(at(o.a, o.e)) < 90) { { const q = d / 1000 * (o.top ? (four ? 60 : 13) : 7.5 * grow()); o.hp -= q; if (o.top) { if (!four) score += q * 1.76; topD += q } } if (o.hp <= 0) kill(o) } }
    else if (combat - fired > P.cadence * (four ? Math.pow(0.89, guns()) : Math.pow(o.boss ? 0.93 : 0.77, cards)) && (!o.boss || m < P.hit)) { fired = combat; shells.push({ at: combat + P.flight, yaw, pitch, w: o.boss ? w : null }) }
    while (beams.length && beams[0][0] <= combat) { const [, h, q] = beams.shift(); if (foes.includes(h)) { h.hp -= q; h.hit = combat; if (h.top) { topD += q; score += Math.max(0, Math.min(q, h.hp + q)) / h.max * 39 } if (h.hp <= 0) kill(h) } }
    while (shells.length && shells[0].at <= combat) { const s = shells.shift(); if (s.w) { const h = s.w; if (foes.includes(h) && !(o0.leftMiss && off(at(h.a, h.e)) > 60 && R() < o0.leftMiss)) { h.hit = combat; const q = four ? Math.pow(1.15, guns()) : Math.pow(1.1, cards); h.hp -= q; if (h.top) { score += four ? Math.max(0, Math.min(q, h.hp + q)) / h.max * 39 : q * 1.76; topD += q } if (h.hp <= 0) kill(h) } continue } const y0 = yaw, p0 = pitch; yaw = s.yaw; pitch = s.pitch; let b = P.hit, h = null; for (const o of foes) { const q = off(at(o.a, o.e)); if (q < b) { b = q; h = o } } yaw = y0; pitch = p0; if (h) { h.hp -= o.boss ? Math.pow(1.1, cards) : 1; h.hit = combat; if (h.hp <= 0) kill(h) } }
    // 用户测的：第 5、10、20、40 个击杀给强化；后面的还在测，先按 40 个一次
    if (score !== lastS) { gains.push([combat, score - lastS]); lastS = score }
    if (four ? xp >= XC[0] && !card : kills >= KC[0] && !card) { card = now; if (four) { xp0 = XC.shift(); pops.push(Math.round(combat / 100) / 10) } else KC.shift() }
  } }
  const barOf = q => q && !q[0].top ? Math.max(0, Math.round(76 * q[0].hp / (q[0].max || P.hpN))) : 0
  const frame = () => { const list = foes.map(o => [o, at(o.a, o.e)]).filter(q => q[1] && q[1][0] > 20 && q[1][0] < W - 20 && q[1][1] > 20 && q[1][1] < H * 0.93), bl = bits.filter(b => combat > b.from && combat < b.till && R() < 0.45).map(o => at(o.a, o.e)).filter(p => p && p[0] > 0 && p[0] < W), gl = ghosts.map(o => at(o.a, o.e)).filter(p => p && p[0] > 0 && p[0] < W), S = card && now - card < 350 && !o.nofreeze ? "fight" : state(), _ = S === "fight" && (vis += list.length, visN++), rd = foes.map(o => ({ a: o.a - yaw, size: 55 * U * U })), near = list.reduce((m, q) => Math.min(m, off(q[1])), 1e9), nearO = list.find(q => off(q[1]) === near)
    const st = sky.map(([a, e, v]) => [at(a, e), v]).filter(q => q[0] && q[0][0] > W * 0.2 && q[0][0] < W * 0.97 && q[0][1] > H * 0.15 && q[0][1] < H * 0.86 && R() < 0.8).slice(0, P.dim && combat < 60000 ? 7 : 45).map(q => ({ x: q[0][0] + gauss() * 0.4, y: q[0][1] + gauss() * 0.4, s: q[1] }))
    const sim = { exp: () => XC.length ? Math.min(0.99, Math.max(0, (xp - xp0) / (XC[0] - xp0))) : null, squad: q => { let b = null, m = 40 * U; for (const z of list) if (z[0].top) { const d = Math.hypot(z[1][0] - 110 * U - q.x, z[1][1] - 137 * U - q.y); if (d < m) { m = d; b = z[0] } } if (!b || R() < 0.08) return null; const v = Math.max(0, b.hp / b.max * 5), k = Math.max(1, Math.ceil(v)), n = Math.round((v - k + 1) * 39), c = k % 2 ? "R" : "O"; const w = combat - (b.hit || 0) < 160 ? Math.min(39 - n, 4 + Math.floor(R() * 10)) : 0; return c.repeat(n) + "W".repeat(w) + (k > 1 ? (c === "R" ? "O" : "R") : ".").repeat(39 - n - w) + "." }, foes: () => S !== "fight" ? [] : list.filter(q => o0.split || !four || Math.hypot(q[1][0] - W / 2, q[1][1] - 474 * U) < 34 * U || !list.some(z => z !== q && Math.abs(z[1][0] - q[1][0]) < 28 * U && Math.abs(z[1][1] - q[1][1]) < 31 * U && Math.hypot(z[1][0] - q[1][0], z[1][1] - q[1][1]) > 5 * U)).filter(() => R() > 0.022).map(q => { const n = R() < 0.06 ? 3 : 0.45; return { x: Math.round(q[1][0] + gauss() * n), y: Math.round(q[1][1] + gauss() * n), o: q[0] } }).concat((o.junk && S === "fight" ? JUNK.map(j => at(j[0] * 3.305 / 2124, -j[1] * 3.305 / 2124)).filter(q => q && q[0] > 60 && q[0] < W - 60 && q[1] > 60 && q[1] < H * 0.9 && R() < 0.8) : []).map(p => ({ x: Math.round(p[0]), y: Math.round(p[1]) }))).concat(gl.concat(bl).map(p => ({ x: Math.round(p[0]), y: Math.round(p[1]) }))), big: a => !!(a.o && a.o.big), label: a => a.x < 150 || a.y < 180 ? undefined : !!(a.o && a.o.top) && R() < 0.95, mark: () => four && combat > 121500 && lastW && near < P.hit && (lastW.top || lastW.big) && foes.includes(lastW) ? [290 + R() * 190, lastW.big ? barOf([lastW]) : foes.some(b => b.big && Math.abs(b.a - lastW.a) < 0.023) ? 74 : 0, 0] : four && ult > 0 && !(near < P.hit) ? [100 + R() * 118, 30, 0] : ult > 0 ? (near < P.hit ? [340, 40, 0] : [160, 30, 0]) : near < P.hit ? [420, barOf(nearO), 10] : gl.some(g => off(g) < 30) ? [R() < 0.4 ? 90 + R() * 60 : 0, 33, 0] : [0, 0, 0],
      ten: () => foes.filter(o => o.ten).map(o => Math.round(o.a / (3.305 / 2124)) + "," + Math.round(-o.e / (3.305 / 2124)) + ":" + o.hp.toFixed(0)).join(" ") + " 头 " + Math.round(yaw / (3.305 / 2124)) + "," + Math.round(-pitch / (3.305 / 2124)), under: () => near < P.hit && lastW ? lastW.top ? "Boss" : lastW.big ? "B级" : "小船" : "空", gunsN: () => guns(), flick: () => !four || combat < 130000 || R() < 0.55, yaw: () => Math.round(yaw / (3.305 / 2124)), small: () => foes.filter(o => !o.top && !o.big).map(o => Math.round(o.a / (3.305 / 2124)) + "," + Math.round(-o.e / (3.305 / 2124))).join("/"), tops: () => foes.filter(o => o.top).map(o => Math.round(o.a / (3.305 / 2124)) + "," + Math.round(-o.e / (3.305 / 2124)) + ":" + o.hp.toFixed(0)).join(" "), icons: L => list.filter(q => q[0].top && combat > iconAt * 1000 && !(q[0].dimA === undefined ? (q[0].dimA = R() < 0.4 ? 143000 + R() * 24000 : 1e9, q[0].dimB = q[0].dimA + 800 + R() * 1800, false) : combat > q[0].dimA && combat < q[0].dimB)).map(q => ({ x: q[1][0] - 110 * L.u + gauss(), y: q[1][1] - 137 * L.u + gauss(), size: (R() < 0.75 ? 300 : R() < 0.6 ? 60 : 0) * L.u * L.u })).concat(four ? list.filter(q => q[0].big).map(q => ({ x: q[1][0] + gauss(), y: q[1][1] - 39 * L.u + gauss(), size: (o0.oldEagle ? 65 + R() * 100 : 0) * L.u * L.u, star: 1 })) : []).filter(a => a.size && a.x > 0 && a.y > 0).concat(R() < 0.6 ? [{ x: L.w / 2, y: 265 * L.u, size: 6500 * L.u * L.u }] : []).concat(popAt && combat < popAt[2] ? (p => p ? [{ x: p[0] - 110 * L.u, y: p[1] - 137 * L.u, size: 320 * L.u * L.u }] : [])(at(popAt[0], popAt[1])) : []).concat(four && combat > glow[0] && combat < glow[1] ? [{ x: L.w * 0.527, y: 50 * L.u, size: 1100 * L.u * L.u }] : []).concat(R() < (!four ? 0.03 : ult > 0 ? 0.72 : combat < flash ? 0.85 : 0.03) ? [{ x: L.w * 0.4, y: L.h * 0.5, size: 9000 * L.u * L.u }] : []), radar: () => o.dot ? rd.concat([{ a: -0.384, size: 34 }]) : rd, ring: () => ({ on: (S === "fight" || S === "scene" && now - scene < 500) && !(ult > 0 && ult < 4000) && !(o.boss && charge >= 1 && ult <= 0 && R() < 0.3), charge: Math.min(0.875, charge), full: charge >= 1 || ult > 6500 }), card: () => S === "card", ult: () => ult > 0 && R() > 0.05, left: () => R() < 0.15 ? null : Math.round(180 - combat / 1000), err: e => { if (state() !== "fight") return; const T = 3.305 / 2124; { const by = Math.abs(-e.y - pitch / T) > 60, bx = Math.abs(e.x - yaw / T) > 60; if (o.trace && (by !== wasY || bx !== wasX)) out.push('#### ' + (combat / 1000).toFixed(1) + ' 左右差' + Math.round(e.x - yaw / T) + ' 上下差' + Math.round(e.y + pitch / T)); wasY = by; wasX = bx } errN++; if (Math.abs(e.x - yaw / T) > 60) errX++; if (Math.abs(-e.y - pitch / T) > 60) errY++ }, spend: ms => o.real && pass(ms), head: () => S !== "fight" || R() < 0.1 ? null : yaw * 180 / Math.PI + gauss() * 1.2, sky: () => S === "fight" ? st : [] }
    return { width: W, height: H, age: 0, still: false, sim, cut: async () => ({ save: async () => 0, drop: async () => 0 }), find: async () => [], pixels: async () => ({ sim, width: 1, height: 1, data: [0, 0, 0, 0] }) } }
  const api = {
    Date: { now: () => now }, print: t => out.push(t), sleep: async s => pass(s * 1000), input: async (q, l) => l.includes(o.mode) ? o.mode : l[0] === "自动玩" ? l[0] : four ? l[1] : l[0], quote: s => '"' + s + '"',
    watch: async () => ({ next: async () => { const quick = four && combat < 121000; pass((quick ? R() * 14 : 18 + R() * 25) + (o.slow || 0) + (o.boss && combat > 90000 && !o.real ? 25 : 0) + (ult > 0 ? four ? 8 : 50 : 0)); const f = frame(); f.age = quick ? 10 + R() * 13 : 20 + R() * 25; const t0 = now; pass(f.age); pass(22 + R() * 14); if (R() < 0.05) pass(60 + R() * 60); return Object.assign(f, { get age() { return now - t0 } }) }, stop: async () => { } }),
    tap: async (x, y) => { pass(60); const S = state(); if (S === "card") { card = 0; cards++; pass(200) } else if (S === "fight" && Math.hypot(x - 264 * U, y - 1034 * U) < 40 * U && charge >= 1 && R() < 0.4) { ult = 10000; ults++; ultAt = ultAt || Math.round(combat / 1000) } },
    fds: async c => { if (c === "screen ocr") { pass(1200); return "" } if (c.startsWith("file cat")) throw Error("没有"); pass(c.startsWith("file write") ? 1200 : 40); return "" },
    hold: async (x, y) => { if (state() === "fight" && Math.hypot(x - 264 * U, y - 1034 * U) < 40 * U) { pass(80); presses++; if (charge >= 1 && ult <= 0 && (presses > 1 ? R() < 0.8 : R() < 0.4)) { ult = 10000; ults++; ultAt = ultAt || Math.round(combat / 1000) } return { stay: async ms => pass(ms), up: async () => pass(15) } } if (state() !== "fight") throw Error("手指已经松开：不在战斗"); pass(P.press); down = [x, y]; pos = [x, y]; held++; deaf = R() < (P.deaf || 0); if (deaf) deafs++
      return { up: async () => { down = null; plan = null; pass(15) }, move: async (a, b, ms) => { plan = [{ t0: now, t1: now + ms, a: pos.slice(), b: [a, b] }]; pass(ms + 10) },
        glide: async l => { const over = l.length === 1 && l[0][2] > 14 && l[0][2] < 90 && R() < 0.15 ? 1.2 : 1; over > 1 && (wild = over); if (!down) throw Error("手指已经松开：测试"); pass(5); const q = pos.slice(); { const dx = l[l.length - 1][0] - q[0], dy = l[l.length - 1][1] - q[1], n = Math.hypot(dx, dy), z = turnsLog[turnsLog.length - 1]; if (n > 2 && n <= 18) { const z = tinyLog; if (z && now - z[0] < 500 && dx * z[1] + dy * z[2] < -0.5 * n * z[3]) tiny++; tinyLog = [now, dx, dy, n] } if (n > 18) { if (z && now - z[0] < 400 && dx * z[1] + dy * z[2] < -0.5 * n * z[3]) swings++; turnsLog.push([now, dx, dy, n]) } } let f0 = q, t0 = now; plan = l.map(p => { const s = { t0, t1: now + p[2], a: f0, b: [p[0], p[1]] }; t0 = s.t1; f0 = s.b; return s }); return { x: Math.round(q[0]), y: Math.round(q[1]) } } } }
  }
  const raw = fs.readFileSync(file, "utf8"); o0.oldEagle = !raw.includes("f4d818"); o0.split = raw.includes("function splitMark")
  const src = raw.replace("      const R = v => Math.round(v / NEAR)\n", m => m + "      if (f.sim.err) f.sim.err(eye)\n").replace(/const TUNE = \{[^}]*\}/, m => o.tune ? "const TUNE = " + JSON.stringify(Object.assign(new Function("return (" + m.slice(13) + ")")(), o.tune)) : m), keys = Object.keys(api)
  let err = ""; try { await new AF(...keys, src + "\n" + STUB)(...keys.map(k => api[k])) } catch (e) { err = String(e.stack).split("\n").slice(0, 3).join(" ") }
  // 每次弹卡后 20 秒里拿了多少分：碰上加分卡就是按这个数加成
  const wins = pops.map(z => [z, Math.round(1.25 * gains.filter(g => g[0] >= z * 1000 && g[0] < z * 1000 + 20000).reduce((n, g) => n + g[1], 0))])
  return { wins, pops, jumps: turnsLog.filter(z => z[3] > 230).length, boltK, upN, upK, score: Math.round(score), errX: 100 * errX / Math.max(1, errN), errY: 100 * errY / Math.max(1, errN), early, ultAt, shipK, topD: Math.round(topD), swings, tiny, hurt: Math.round(10 * hurtT / combat) / 10, kills, big: bigKills, ults, tenN, tenK, topK, seenN: Math.round(10 * vis / Math.max(1, visN)) / 10, red: Math.round(100 * red / combat), near: Math.round(100 * near / combat), move: Math.round(move / combat * 1000), held, deafs, top: Math.round(topP * 100) / 100, idle: Math.round(idle), tens, sec: Math.round(combat / 1000), err, out }
}
module.exports = { game }
if (require.main === module) (async () => { const T = Date.now(); let s = 0; const seeds = (process.argv[3] || "1,2,3").split(","); for (const k of seeds) { const r = await game(process.argv[2], +k, process.argv[4] ? JSON.parse(process.argv[4]) : {}); s += r.score; console.log(JSON.stringify({ ...r, out: undefined }), r.out.filter(x => /技能/.test(x)).join("；")) } console.log(path.basename(path.dirname(process.argv[2])), "平均", (s / seeds.length).toFixed(0), "每局", ((Date.now() - T) / seeds.length / 1000).toFixed(1) + "秒") })()
