// 快速训练场：直接跑真的 main.js，只把“看图”换成直接给坐标，一局几秒。敌人按两局真人数据来：成排、几乎不动、多在前方 60 度内
// node test/field.js 主程序路径 种子,种子 [JSON 参数]
const fs = require("fs"), path = require("path")
const AF = Object.getPrototypeOf(async function () { }).constructor
const W = 2640, H = 1200, U = 1200 / 1171, REAL = 1546
const rng = a => () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
const STUB = `
async function enemies(f, L) { return f.sim.foes() }
async function markBig(f, L, seen) { for (const a of seen) a.big = f.sim.big(a) }
async function markElite(f, L, seen) { for (const a of seen) a.top = !!(a.o && a.o.top) }
async function oddGold() { return false }
async function markTen(f, L, seen) { for (const a of seen) a.ten = !!(a.o && a.o.ten) }
async function readMark(f, L) { return f.sim.mark() }
async function radar(f, L) { return f.sim.radar() }
function readRing(p) { return p.sim.ring() }
function readHp() { return 1 }
async function choosing(f) { return f.sim.card() }
async function stars(f, L) { return f.sim.sky() }
`
async function game(file, seed, o = {}) {
  const R = rng(seed), gauss = () => Math.sqrt(-2 * Math.log(R() + 1e-9)) * Math.cos(6.283 * R())
  const P = Object.assign({ gain: 3.35, lag: 125, ease: 35, jitter: 40, spike: 0.05, spikeMs: 350, hpN: 3, hpB: 9, cadence: 270, flight: 300, press: 400 }, o)
  // 训练时每局换一种手机和游戏状况，免得只适应一种
  if (o.rand) Object.assign(P, { gain: 3.35 + gauss() * 0.12, lag: 90 + R() * 80, jitter: 20 + R() * 60, spike: 0.02 + R() * 0.12, hpN: 2 + Math.floor(R() * 3), hpB: 7 + Math.floor(R() * 7), cadence: 220 + R() * 130, flight: 200 + R() * 250, press: 250 + R() * 350 })
  let now = 1e6, combat = 0, yaw = 0, pitch = 0, aimY = 0, aimP = 0, down = null, plan = null, pos = null, late = [], lastArrive = 0, spikeTill = 0, extra = 0, spikeNext = 1e6
  let idle = 0, emptyAt = 0, bossed = false, tens = 0, deaf = false, deafs = 0, cards = 0, card = 0, nextCard = 9, score = 0, kills = 0, bigKills = 0, charge = 0, ult = 0, ults = 0, fired = 0, shells = [], red = 0, near = 0, move = 0, held = 0, flips = 0, lastV = null
  const start = now + 1500, sky = Array.from({ length: 700 }, () => [(R() - 0.5) * 6.28, (R() - 0.5) * 1.8, 60 + R() * 180]), out = []
  const foes = [], ghosts = []
  const want = () => combat < 20000 ? 4 : combat < 45000 ? 5 : combat < 90000 ? 8 : combat < 125000 ? 16 : 24
  const bigShare = () => combat < 45000 ? 0.02 : combat < 90000 ? 0.08 : combat < 125000 ? 0.28 : 0.45
  // 一次刷一排：间隔约 180，整排一起慢慢飘，偶尔有一两个快的
  const spawn = () => {
    const n = 1 + Math.floor(R() * (combat < 45000 ? 3 : 6)), a = gauss() * 0.55, e = 0.05 + gauss() * 0.13, sp = 35 * Math.exp(gauss() * 0.75) / REAL / 1000, d = R() * 6.283, B = R() < bigShare(), step = (150 + R() * 70) / REAL
    for (let i = 0; i < n; i++) { const fast = R() < 0.05 ? 6 : 1; foes.push({ a: a + (i % 4 - 1.5) * step, e: e + Math.floor(i / 4) * step * 0.6 + gauss() * 0.01, va: Math.cos(d) * sp * fast, ve: Math.sin(d) * sp * fast * 0.5, big: B, hp: B ? P.hpB : P.hpN, born: combat, id: ++spawn.id }) }
  }; spawn.id = 0
  const at = (a, e) => { let y = a - yaw; y = Math.atan2(Math.sin(y), Math.cos(y)); const z = Math.cos(e) * Math.cos(y); if (z < 0.1) return null
    const X = Math.cos(e) * Math.sin(y), Y = -Math.sin(e), c = Math.cos(pitch), s = Math.sin(pitch), Z2 = z * c - Y * s, Y2 = Y * c + z * s
    return Z2 < 0.1 ? null : [W / 2 + REAL * U * X / Z2, 474 * U + REAL * U * Y2 / Z2] }
  const off = p => p ? Math.hypot(p[0] - W / 2, p[1] - 474 * U) / U : 1e9
  const state = () => now < start ? "menu" : card ? "card" : combat < 180000 ? "fight" : "end"
  const arrive = () => { if (now > spikeTill && R() < P.spike * (combat > 90000 ? 2 : 1) * 0.02) { spikeTill = now + P.spikeMs; } return lastArrive = Math.max(lastArrive, now < spikeTill ? spikeTill + P.lag * 0.5 : now + P.lag + R() * P.jitter) }
  const kill = o => { kills++; if (o.ten || o.top) tens++; if (o.big) bigKills++; score += o.big ? 2.5 : 1; charge = Math.min(1, charge + (o.big ? 0.02 : 0.009)); ghosts.push({ a: o.a, e: o.e, till: combat + 800 }); foes.splice(foes.indexOf(o), 1) }
  const pass = ms => { while (ms > 0) { const d = Math.min(ms, 10); ms -= d; now += d
    if (plan) { let s = null; for (const p of plan) if (now < p.t1) { s = p; break } const e = plan[plan.length - 1], k = s ? Math.max(0, (now - s.t0) / (s.t1 - s.t0)) : 1, p = s ? [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k] : e.b; if (!deaf && (p[0] !== pos[0] || p[1] !== pos[1])) late.push([arrive(), (p[0] - pos[0]) * P.gain / (REAL * U), -(p[1] - pos[1]) * P.gain / (REAL * U)]); pos = p; if (!s) plan = null }
    while (late.length && late[0][0] <= now) { const m = late.shift(); aimY -= -m[1]; aimP += m[2] }
    const k = 1 - Math.exp(-d / P.ease), dy = (aimY - yaw) * k, dp = (aimP - pitch) * k; yaw += dy; pitch = Math.max(-1.2, Math.min(1.2, pitch + dp))
    if (o.player && card && now - card > 2500) { card = 0; cards++ }
    if (state() !== "fight") continue
    combat += d
    // 开局四个打完后空 6 秒，看会不会乱转
    if (o.gap && !emptyAt && kills >= 4) { emptyAt = combat; foes.length = 0 }
    const quiet = emptyAt && combat < emptyAt + 6000
    if (!quiet) while (foes.length < want()) spawn()
    if (quiet && combat > emptyAt + 400) idle += Math.hypot(dy, dp) * REAL
    if (o.boss && combat > 132000 && !bossed) { bossed = true; for (let i = 0; i < 3; i++) foes.push({ a: (i - 1) * 0.3, e: -0.05, va: 0.00001, ve: 0, big: false, ten: i === 2, top: i < 2, hp: 20, born: combat, id: ++spawn.id }) }
    if (o.boss && combat < 131000) charge = Math.min(1, combat / 100000)
    for (const o of foes.slice()) { o.a += o.va * d; o.e += o.ve * d; if (Math.abs(o.a) > 2.2 || Math.abs(o.e) > 0.7 || combat - o.born > 45000) foes.splice(foes.indexOf(o), 1) }
    for (let i = ghosts.length; i--;) if (ghosts[i].till < combat) ghosts.splice(i, 1)
    let m = 1e9, w = null; for (const o of foes) { const q = off(at(o.a, o.e)); if (q < m) { m = q; w = o } }
    if (m < 20) red += d; if (m < 45) near += d
    move += Math.hypot(dy, dp) * REAL
    if (ult > 0) { ult -= d; charge = 0; for (const o of foes.slice()) if (off(at(o.a, o.e)) < 200) { o.hp -= d / 1000 * 5; if (o.hp <= 0) kill(o) } }
    else if (combat - fired > P.cadence * Math.pow(0.9, cards)) { fired = combat; shells.push({ at: combat + P.flight, yaw, pitch }) }
    while (shells.length && shells[0].at <= combat) { const s = shells.shift(), y0 = yaw, p0 = pitch; yaw = s.yaw; pitch = s.pitch; let b = 24, h = null; for (const o of foes) { const q = off(at(o.a, o.e)); if (q < b) { b = q; h = o } } yaw = y0; pitch = p0; if (h) { h.hp--; h.hit = combat; if (h.hp <= 0) kill(h) } }
    if (combat > nextCard * 1000 && !card) { card = now; nextCard += nextCard < 30 ? 16 : 28 }
  } }
  const frame = () => { const list = foes.map(o => [o, at(o.a, o.e)]).filter(q => q[1] && q[1][0] > 20 && q[1][0] < W - 20 && q[1][1] > 20 && q[1][1] < H * 0.93), gl = ghosts.map(o => at(o.a, o.e)).filter(p => p && p[0] > 0 && p[0] < W), S = state(), rd = foes.map(o => ({ a: o.a - yaw, size: 55 * U * U })), near = list.reduce((m, q) => Math.min(m, off(q[1])), 1e9), nearO = list.find(q => off(q[1]) === near)
    const st = sky.map(([a, e, v]) => [at(a, e), v]).filter(q => q[0] && q[0][0] > W * 0.2 && q[0][0] < W * 0.97 && q[0][1] > H * 0.15 && q[0][1] < H * 0.86 && R() < 0.8).slice(0, P.dim && combat < 60000 ? 7 : 45).map(q => ({ x: q[0][0] + gauss() * 0.4, y: q[0][1] + gauss() * 0.4, s: q[1] }))
    const sim = { foes: () => S !== "fight" ? [] : list.filter(() => R() > 0.05).map(q => ({ x: Math.round(q[1][0]), y: Math.round(q[1][1]), o: q[0] })).concat(gl.map(p => ({ x: Math.round(p[0]), y: Math.round(p[1]) }))), big: a => !!(a.o && a.o.big), mark: () => near < 20 ? [420, 50, 10] : [0, 0, 0],
      radar: () => o.dot ? rd.concat([{ a: -0.384, size: 34 }]) : rd, ring: () => ({ on: S === "fight", charge: Math.min(0.875, charge), full: charge >= 0.84 }), card: () => S === "card", sky: () => S === "fight" ? st : [] }
    return { width: W, height: H, age: 0, still: false, sim, cut: async () => ({ save: async () => 0, drop: async () => 0 }), find: async () => [], pixels: async () => ({ sim, width: 1, height: 1, data: [0, 0, 0, 0] }) } }
  const api = {
    Date: { now: () => now }, print: t => out.push(t), sleep: async s => pass(s * 1000), input: async () => o.mode || "自动玩：火炮", quote: s => '"' + s + '"',
    watch: async () => ({ next: async () => { pass(18 + R() * 25); const f = frame(); f.age = 20 + R() * 25; const t0 = now; pass(f.age); pass(22 + R() * 14); return Object.assign(f, { get age() { return now - t0 } }) }, stop: async () => { } }),
    tap: async (x, y) => { pass(60); const S = state(); if (S === "card") { card = 0; cards++; pass(200) } else if (S === "fight" && Math.hypot(x - 264 * U, y - 1034 * U) < 40 * U && charge >= 1) { ult = 8000; ults++ } },
    fds: async c => { if (c === "screen ocr") { pass(700); return "" } if (c.startsWith("file cat")) throw Error("没有"); pass(40); return "" },
    hold: async (x, y) => { if (state() !== "fight") throw Error("手指已经松开：不在战斗"); pass(P.press); down = [x, y]; pos = [x, y]; held++; deaf = R() < (P.deaf || 0); if (deaf) deafs++
      return { up: async () => { down = null; plan = null; pass(15) }, move: async (a, b, ms) => { plan = [{ t0: now, t1: now + ms, a: pos.slice(), b: [a, b] }]; pass(ms + 10) },
        glide: async l => { if (!down) throw Error("手指已经松开：测试"); pass(5); const q = pos.slice(); let f0 = q, t0 = now; plan = l.map(p => { const s = { t0, t1: now + p[2], a: f0, b: [p[0], p[1]] }; t0 = s.t1; f0 = s.b; return s }); return { x: Math.round(q[0]), y: Math.round(q[1]) } } } }
  }
  const src = fs.readFileSync(file, "utf8").replace(/const TUNE = \{[^}]*\}/, m => o.tune ? "const TUNE = " + JSON.stringify(Object.assign(new Function("return (" + m.slice(13) + ")")(), o.tune)) : m), keys = Object.keys(api)
  let err = ""; try { await new AF(...keys, src + "\n" + STUB)(...keys.map(k => api[k])) } catch (e) { err = String(e.stack).split("\n").slice(0, 3).join(" ") }
  return { score: Math.round(score), kills, big: bigKills, ults, red: Math.round(100 * red / combat), near: Math.round(100 * near / combat), move: Math.round(move / combat * 1000), held, deafs, idle: Math.round(idle), tens, sec: Math.round(combat / 1000), err, out }
}
module.exports = { game }
if (require.main === module) (async () => { const T = Date.now(); let s = 0; const seeds = (process.argv[3] || "1,2,3").split(","); for (const k of seeds) { const r = await game(process.argv[2], +k, process.argv[4] ? JSON.parse(process.argv[4]) : {}); s += r.score; console.log(JSON.stringify({ ...r, out: undefined }), r.out.filter(x => /技能/.test(x)).join("；")) } console.log(path.basename(path.dirname(process.argv[2])), "平均", (s / seeds.length).toFixed(0), "每局", ((Date.now() - T) / seeds.length / 1000).toFixed(1) + "秒") })()
