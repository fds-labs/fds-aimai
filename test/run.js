const fs = require("fs")
// node test/run.js  在假的手机和假的游戏里把 main.js 整个跑一局，查流程有没有写错。
// 游戏的手感、敌人动作、伤害都是编的，这里的命中率不代表真实成绩。
const { Img, run } = require("./fake.js"), assert = require("assert")
const W = 1288, H = 585, U = H / 1171
function rng(s) { return () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff }
async function game({ quick, gx = 0.8, gy = 0.7, F = 0.7, seed = 7, mode = "自动玩：火炮", stuck = false, zoom = 1.4, back = 300, hold = false, lag = 110, ease = 40, fast = 1, shot = 60, slow = 50, glide = false, big = 0, waves = false, memo = null, real = false, find = 0, shell = 0, rough = false, quickOnes = 0 }) {
  const R = rng(seed), base = F * W, out = [], picks = []
  let down = null, plan = null, aimYaw = 0, aimPitch = 0, late1 = [], f = base, held = false, now = 1e6, yaw = 0, pitch = 0, charge = 0, card = 0, nextCard = 20, combat = 0, shots = 0, badTouch = 0, frames = 0, on = 0, late = 0, cardTaps = 0
  const start = now + 1500, sky = Array.from({ length: 900 }, () => [(R() - 0.5) * 6.28, (R() - 0.5) * 1.6, 90 + R() * 150])
  const foes = Array.from({ length: 8 }, () => ({ a: (R() - 0.5) * 2.4, e: (R() - 0.5) * 0.5, va: (R() - 0.5) * 0.6 * fast, ve: (R() - 0.5) * 0.2 * fast, hp: 1.2 }))
  const fresh = o => { o.big = R() < big; o.hp = o.big ? 4 : 0.6 }; let score = 0, blast = 0, blastHits = 0; if (big) foes.forEach(fresh)
  // 越往后敌人越多，成群出现
  const hives = [[-0.8, 0.05], [0.1, -0.1], [0.9, 0.1]]
  const spawn = o => { const h = hives[(R() * 3) | 0]; Object.assign(o, waves ? { a: h[0] + (R() - 0.5) * 0.6, e: h[1] + (R() - 0.5) * 0.35 } : { a: (R() - 0.5) * 2.4, e: (R() - 0.5) * 0.5 }, { hp: 1.2 }); if (big) fresh(o) }
  const grow = () => { const want = combat < 60000 ? 6 : combat < 120000 ? 12 : 24; if (waves && foes.length < want) { const o = { va: (R() - 0.5) * 0.4, ve: (R() - 0.5) * 0.14 }; spawn(o); foes.push(o) } }
  // 真机数据：敌人按录像里提出来的轨迹飞，镜头反应按「测手感」量到的来
  const paths = real ? require("./tracks.json").map(g => g.p).filter(p => p.length > 24) : [], REAL = 2584
  const enter = (o, where) => { const p = paths[(R() * paths.length) | 0], i = (R() * p.length * 0.4) | 0; o.life = (o.life || 0) + 1; o.fast = quickOnes && foes.indexOf(o) < quickOnes ? 3 : 1; o.path = p; o.t0 = combat - p[i][0] / o.fast; o.oa = (where === undefined ? (R() - 0.5) * 1.1 : where) - p[i][1] / REAL; o.oe = (R() - 0.5) * 0.28 + p[i][2] / REAL; o.hp = shell ? 4 : 0.6; o.big = false; o.far = shell ? shell[0] + (shell[1] - shell[0]) * R() : 0 }
  const fly = o => { const p = o.path, T = (combat - o.t0) * o.fast; let i = 0; while (i < p.length - 2 && p[i + 1][0] < T) i++; if (T > p[p.length - 1][0]) { if (Math.abs(o.a) > 0.9 || Math.abs(o.e) > (o.fast > 1 ? 1.1 : 0.35)) enter(o)
      // 接着飞下一段：位置不断开，挑一段起步速度和现在差不多的
      else { const v = (p, i) => { const j = Math.min(p.length - 1, i + 6), d = p[j][0] - p[i][0]; return [(p[j][1] - p[i][1]) / d, (p[j][2] - p[i][2]) / d] }, now = v(p, p.length - 7); let best = null, m = 1e9
        for (let k = 0; k < 12; k++) { const c = paths[(R() * paths.length) | 0], s = R() < 0.5 ? 1 : -1, w = v(c, 0), e = Math.hypot(w[0] * s - now[0], w[1] - now[1]); if (e < m) { m = e; best = s < 0 ? c.map(z => [z[0], -z[1], z[2]]) : c } }
        o.path = best; o.t0 = combat - best[0][0] / o.fast; o.oa = o.a - best[0][1] / REAL; o.oe = o.e + best[0][2] / REAL }
      return fly(o) } const k = Math.max(0, Math.min(1, (T - p[i][0]) / (p[i + 1][0] - p[i][0]))); o.a = o.oa + (p[i][1] + (p[i + 1][1] - p[i][1]) * k) / REAL; o.e = o.oe - (p[i][2] + (p[i + 1][2] - p[i][2]) * k) / REAL }
  let icy = 0, nextIce = 1500, still = null, ghosts = [], speed = 0, lastYaw = 0, lastPitch = 0, slowTill = 0, extra = 0, lastArrive = 0; const lagAt = () => { if (!real) return now + lag; if (now > slowTill) { extra = R() < 0.12 ? 130 : R() * 40; slowTill = now + 400 } return lastArrive = Math.max(lastArrive, now + lag + extra) }
  let near0 = null, near1 = null, nearT = 0, combat0 = false, fired = 0, shells = [], hits = 0
  const at = (a, e) => { const y = a - yaw, z = Math.cos(e) * Math.cos(y); if (z < 0.1) return null
    const X = Math.cos(e) * Math.sin(y), Y = -Math.sin(e), c = Math.cos(pitch), s = Math.sin(pitch), Z2 = z * c - Y * s, Y2 = Y * c + z * s
    return Z2 < 0.1 ? null : [W / 2 + f * X / Z2, 474 * U + f * Y2 / Z2] }
  const state = () => now < start ? "menu" : card ? "card" : combat < 180000 ? "fight" : "end"
  const pass = ms => { while (ms > 0) { const d = Math.min(ms, 8); ms -= d; now += d; if ((mode === "看我打" || mode.startsWith("采")) && card && now - card > 4000) card = 0; if (plan) { const s = plan.find(p => now < p.t1), e = plan[plan.length - 1], k = s ? Math.max(0, (now - s.t0) / (s.t1 - s.t0)) : 1, p = s ? [s.a[0] + (s.b[0] - s.a[0]) * k, s.a[1] + (s.b[1] - s.a[1]) * k] : e.b; late1.push([lagAt(), (p[0] - down[0]) * gx / base, -(p[1] - down[1]) * gy / base]); down = p; if (!s) plan = null } while (late1.length && late1[0][0] <= now) { const m = late1.shift(); aimYaw += m[1]; aimPitch += m[2] } { const k = ease ? 1 - Math.exp(-d / ease) : 1; yaw += (aimYaw - yaw) * k; pitch += (aimPitch - pitch) * k } f = held ? Math.min(base * zoom, f + base * (zoom - 1) * d / 80) : Math.max(base, f - base * (zoom - 1) * d / back); if (state() !== "fight") continue
    combat += d; if (real && !combat0) { combat0 = true; foes.length = 6; foes.forEach(o => enter(o)) } if (!real) grow(); if (blast) { charge = Math.max(0, charge - d / 8000); if (!charge) blast = 0 } else charge = Math.min(1, charge + d / (waves ? 70000 : 30000))
    if (shell && combat - fired > 270) { fired = combat; for (const o of foes) if (o.path) shells.push({ at: combat + o.far, o, yaw, pitch, life: o.life }) }
    for (const o of foes) { if (real) fly(o); else { o.a += o.va * d / 1000; o.e += o.ve * d / 1000; if (Math.abs(o.a) > 1.4) o.va = -o.va; if (Math.abs(o.e) > 0.3) o.ve = -o.ve }
      const p = at(o.a, o.e); if (blast && p && Math.hypot(p[0] - W / 2, p[1] - 474 * U) < 110 * U) { o.hp -= d / 1000; blastHits += d } if (shell) { for (const s of shells) if (s.o === o && s.at <= combat && !s.done) { s.done = 1; if (s.life === o.life && Math.hypot((o.a - s.yaw) * REAL, (o.e - s.pitch) * REAL) < 45) { hits++; globalThis.HITS = hits; if (--o.hp <= 0) { score++; if (rough) ghosts.push({ a: o.a, e: o.e, till: combat + 900 }); enter(o); break } } } } else if (p && Math.hypot(p[0] - W / 2, p[1] - 474 * U) < (blast ? 0 : 22) * U || o.hp <= 0) { on += d; if ((o.hp -= d / 1000) <= 0) { score += o.big ? 2.5 : 1; if (real) enter(o); else spawn(o) } } }
    if (rough) { speed = speed * 0.8 + 0.2 * Math.hypot(yaw - lastYaw, pitch - lastPitch) * base / U / d * 1000; lastYaw = yaw; lastPitch = pitch; ghosts = ghosts.filter(g => g.till > combat); if (combat > nextIce) { const heavy = combat > 100000; icy = combat + (heavy ? 200 + 250 * R() : 100 + 150 * R()); nextIce = icy + (heavy ? 250 + 700 * R() : 2000 + 3000 * R()) } }
    if (real) { let b = null, m = 60 * U; for (const o of foes) { const p = at(o.a, o.e), k = p ? Math.hypot(p[0] - W / 2, p[1] - 474 * U) : 1e9; if (k < m) { m = k; b = { o, p, path: o.life } } }
      const G = globalThis.SH = globalThis.SH || { d: 0, t: 0, red: 0, all: 0, turn: 0 }; G.all += d; if (m < 20 * U) G.red += d
      if (!b || !near0 || near0.path !== b.path || near0.o !== b.o) { near0 = b; near1 = null; nearT = combat } else if (combat - nearT >= 48) { const v = [b.p[0] - near0.p[0], b.p[1] - near0.p[1]]; G.d += Math.hypot(...v) / U; G.t += combat - nearT; if (near1 && v[0] * near1[0] + v[1] * near1[1] < 0 && Math.hypot(...v) > 3 * U && Math.hypot(...near1) > 3 * U) G.turn++; near1 = v; near0 = b; nearT = combat } }
    if (shells.length > 200) shells = shells.filter(s => !s.done); if ((mode === "看我打" || mode.startsWith("采")) && card && now - card > 4000) card = 0; if (combat > nextCard * 1000 && !card) { card = now; nextCard += 30 } } }
  const draw = () => { if (!(rough && combat < icy && still)) globalThis.CAM = [yaw, pitch]; if (rough && state() === "fight") { if (combat < icy && still) return new Img(W, H, still); const p = paint(); still = combat < icy ? p.d || p.data || null : null; return p } return paint() }
  const paint = () => {
    const d = new Uint8ClampedArray(W * H * 4), S = state()
    const dot = (x, y, r, g, b) => { x |= 0; y |= 0; if (x >= 0 && y >= 0 && x < W && y < H) { const i = (y * W + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b } }
    const box = (l, t, r, b, c) => { for (let y = t * U; y < b * U; y++) for (let x = l; x < r; x++) dot(x, y, ...c) }
    if (S === "menu" || S === "end") return new Img(W, H, d)
    if (S === "card") { for (const x of [-590, 0, 582]) box(W / 2 + (x - 45) * U, 350, W / 2 + (x + 45) * U, 390, [230, 160, 50]); return new Img(W, H, d) }
    for (const [a, e, v] of sky) { const p = at(a, e); if (p && !(rough && speed > 900 && (a * 7919 % 1 + 1) % 1 > 0.25)) { dot(p[0], p[1], v, v, v); dot(p[0] + 1, p[1], v * 0.6, v * 0.6, v * 0.6); dot(p[0], p[1] + 1, v * 0.6, v * 0.6, v * 0.6) } }
    if (rough && foes.some(o => { const p = at(o.a, o.e); return p && Math.hypot(p[0] - W / 2, p[1] - 474 * U) < 20 * U })) for (let k = 6; k < 21; k += 0.5) for (const s of [-1, 1]) for (const r of [-1, 1]) for (let w = -2; w <= 2; w++) dot(W / 2 + (s * k + w) * U, (474 + r * k) * U, 190, 10, 10)
    for (const o of rough ? foes.concat(ghosts) : foes) { const p = at(o.a, o.e), T = o.till ? [128, 60, 60] : [155, 74, 74]; if (p) for (let k = 0; k <= 60; k++) { const t = k / 60, h = 15 * U, w = 16 * U
      for (const q of [0, 1]) { dot(p[0] - w * t, p[1] - h + 2 * h * t + q, ...T); dot(p[0] + w * t, p[1] - h + 2 * h * t + q, ...T); dot(p[0] - w + 2 * w * t, p[1] + h - q, ...T) } }
      if (o.big && p) for (let g = 0; g <= 9; g++) for (let k = -g; k <= g; k++) if (g > 6 || Math.abs(k) > g - 3) { dot(p[0] + k, p[1] - 29 + g, 235, 165, 20); dot(p[0] + k, p[1] - 11 - g, 235, 165, 20) }
      const y = o.a - yaw; if (true) for (let i = 0; i < 9; i++) dot(303 * U + 60 * U * Math.sin(y) + i % 3, 343 * U - 60 * U * Math.cos(y) + i / 3, 160, 69, 69) }
    if (mode === "自动玩：激光") {
      // 激光的准心圈、热量条、光束，敌人的红色拖尾
      const heat = Math.min(1, (combat % 10000) / 6000), cool = combat % 10000 > 6000, cx = W / 2, cy = 474 * U
      for (let g = 0; g < 360; g += 0.4) { const t = g * Math.PI / 180; for (let r = 210; r < 220; r++) dot(cx + r * U * Math.sin(t), cy + r * U * Math.cos(t), 75, 75, 78); for (let r = 28; r < 33; r++) dot(cx + r * U * Math.sin(t), cy + r * U * Math.cos(t), 240, 240, 240) }
      for (let k = -42; k <= 42; k += 0.4) for (const side of [-1, 1]) for (let r = 247; r < 266; r++) { const v = (42 - k) / 84, T = k * Math.PI / 180, on = cool ? v < 1 - (combat % 10000 - 6000) / 4000 : v < heat; const c = !on ? [80, 80, 82] : cool ? [195, 50, 50] : v > 0.5 ? [250, 200, 70] : [245, 245, 245]; dot(cx + side * r * U * Math.cos(T), cy + r * U * Math.sin(T), ...c) }
      if (!cool) for (let y = cy; y < H; y += 0.5) for (let k = -2; k <= 2; k++) dot(cx - (y - cy) * 0.35 + k, y, 190, 150, 220)
      for (const o of foes) for (let k = 1; k < 60; k++) { const p = at(o.a - o.va * k / 60, o.e - o.ve * k / 60); if (p) dot(p[0], p[1], 225 - k * 2, 120 - k, 105 - k) }
    }
    for (let g = 0; g < 360; g++) for (let r = 64; r < 77; r++) { const t = g * Math.PI / 180, c = ((g + 180) % 360) / 360 < charge ? [232, 163, 55] : [46, 46, 46]; dot((264 + r * Math.sin(t)) * U, (1034 - r * Math.cos(t)) * U, ...c) }
    box(W / 2 - 261 * U, 1096, W / 2 + 261 * U, 1112, [215, 210, 215])
    return new Img(W, H, d)
  }
  const api = {
    Date: { now: () => now }, print: (...a) => out.push(a.join(" ")), sleep: async s => pass(s * 1000), input: async () => mode,
    watch: async () => ({ next: async () => { frames++; if (frames > 30000) throw Error("停不下来"); if (!real) { pass(shot); return draw() }
      // 画面间隔忽长忽短，送到时已经是十几到三十毫秒前的了；每次找东西也要花时间
      pass(shot * (0.6 + 0.8 * R())); const g = draw(), born = now; pass(10 + 18 * R()); const f0 = g.find.bind(g), p0 = g.pixels.bind(g)
      Object.defineProperty(g, "age", { get: () => now - born }); g.find = async (...a) => { pass(find); return f0(...a) }; g.pixels = async (...a) => { pass(find * (a[0] && a[0].width > 200 ? 1.5 : 0.4)); return p0(...a) }; return g }, stop: async () => { late = 1 } }),
    tap: async (x, y) => { assert(!down, "按住时又点了别处"); held = true; pass(60); held = false; const S = state()
      if (S === "card") { cardTaps++; if (stuck && cardTaps < 4) return; const k = Math.round((x - W / 2) / (586 * U)) + 1; if (k < 0 || k > 2 || y > 940 * U) return; picks.push(k); card = 0 }
      else if (S === "fight" && Math.hypot(x - 264 * U, y - 1034 * U) < 40 * U) { if (charge >= 1) { shots++; blast = 1 } } else badTouch++ },
    quote: s => '"' + s + '"',
    fds: async c => {
      if (c.startsWith("file write ")) { pass(80); if (process.env.SAVE) { const m = /^file write "([^"]+)" /.exec(c); fs.writeFileSync(process.env.SAVE + "/" + m[1].split("/").pop(), c.slice(m[0].length + 1, -1)) } return "已写入" }
      if (c.startsWith("file cat ")) { if (!memo) throw Error("没有这个文件"); return "手感 " + memo + " " + W + "x" + H }
      if (c === "screen ocr") { pass(900); return state() === "card" ? "前台应用：x\n图上的文字：\n" + [["得分增加", -590], ["新增一门武器并跟随玩家射击 解锁", 0], ["舰船回血", 582]].map(([t, x]) => t + "  " + Math.round(W / 2 + x * U) + "," + Math.round(280 * U)).join("\n") : "总分数  600,50" }
      const m = /^screen swipe (\d+),(\d+) (\d+),(\d+)( --quick)?$/.exec(c); assert(m, "命令写错：" + c)
      if (m[5] && !quick) throw Error("screen swipe 没有 --quick 这个选项")
      if (state() !== "fight") badTouch++
      const [x1, y1, x2, y2] = m.slice(1, 5).map(Number); assert(x1 > 0.2 * W && x2 < W && y1 > 0.15 * H && y2 < 0.9 * H, "滑到不该碰的地方：" + c)
      pass(quick ? 20 : 150); held = true; const n = 8; for (let i = 0; i < n; i++) { late1.push([now + lag, (x2 - x1) * gx / base / n, -(y2 - y1) * gy / base / n]); pass((quick ? 100 : 400) / n) }
      held = false; if (!quick) pass(1350); return "已滑动" }
  }
  let lastMove = 0
  if (hold) api.hold = async (x, y) => { assert((state() === "fight" || now - card < 80) && !down, "不该按的时候按下"); down = [x, y]; lastMove = now; held = true; pass(rough ? 400 : 20)
    return { move: async (a, b, ms) => { if (!down || now - lastMove > 3000 || R() < 0.004) { down = null; held = false; throw Error("手指已经松开：测试") } lastMove = now + ms; assert(a > 0.2 * W && a < W && b > 0.05 * H && b < 0.95 * H, "滑出去了 " + a + "," + b)
      for (let i = 0; i < 5; i++) { late1.push([now + lag, (a - down[0]) * gx / base / 5, -(b - down[1]) * gy / base / 5]); pass(ms / 5) } down = [a, b]; pass(slow) }, up: async () => { down = null; plan = null; held = false; pass(5) }, ...(glide ? { glide: async l => { if (!down || R() < 0.002) { down = null; plan = null; held = false; throw Error("手指已经松开：测试") }
      pass(6); for (const p of l) assert(p[0] > 0.1 * W && p[0] < W && p[1] >= 0 && p[1] < H, "滑出去了 " + p); lastMove = now
      let f0 = down.slice(), t0 = now; plan = l.map(p => { const s = { t0, t1: now + p[2], a: f0, b: [p[0], p[1]] }; t0 = s.t1; f0 = s.b; return s }); return { x: Math.round(down[0]), y: Math.round(down[1]) } } } : {}) } }
  else api.hold = undefined
  // 真的 FDS 一件一件做，做完一件先把结果送回去，再做下一件
  let line = Promise.resolve()
  const queue = f => (...a) => { const p = line.then(() => new Promise(r => setImmediate(r))).then(() => f(...a)); line = p.catch(() => 0); return p }
  const w0 = api.watch, h0 = api.hold
  api.watch = async o => { const c = await w0(o); return { next: queue(c.next), stop: c.stop } }
  if (h0) api.hold = queue(async (...a) => { const h = await h0(...a); return { move: queue(h.move), up: queue(h.up), ...(h.glide ? { glide: queue(h.glide) } : {}) } })
  for (const k of ["tap", "fds", "sleep"]) api[k] = queue(api[k])
  await run(api)
  assert(!down, "结束时手指没松开")
  return { out, picks, shots, badTouch, on: Math.round(on / 1800), stopped: late, combat, score, blastHits }
}
; (async () => {
  const G = { hold: true, quick: true, gx: 1.7, gy: 1.65, F: 0.7 }
  for (const o of process.argv[2] ? JSON.parse(process.argv[2]) : [{ ...G }, { ...G, seed: 11, lag: 150, ease: 20 }, { ...G, glide: true }, { ...G, glide: true, seed: 11, lag: 150, ease: 20 }, { ...G, glide: true, seed: 3, fast: 2 }, { hold: true, glide: true, quick: true, seed: 5, gx: -0.8, gy: -0.7, F: 0.5, zoom: 1.8, lag: 20, ease: 0 }, { quick: true, lag: 40 }, { quick: false, stuck: true, lag: 40 }]) {
    const r = await game(o)
    assert(r.stopped && r.combat >= 180000, "没有打完一局"); assert.equal(r.badTouch, 0, "不该碰的时候碰了屏幕")
    if (o.hold && !process.env.OLD) assert(r.on >= 25, "瞄不准：" + r.on + "%"); assert(r.picks.length >= 5 && r.shots >= 1, "强化或霰弹没做"); if (!o.stuck) assert(r.picks.slice(0, 3).every(k => k === 1), "没有先选解锁")
    console.log(JSON.stringify(o), "压住敌人 " + r.on + "% 的时间，霰弹 " + r.shots + "，强化 " + r.picks.length + "，模拟得分 " + r.score + "，霰弹平均罩住 " + (r.blastHits / Math.max(1, r.shots) / 8000).toFixed(1) + " 个"); console.log("   " + r.out.filter(t => /按住时灵敏度|手感 横|量准|耗时|选完卡|Error|这一局/.test(t)).join("；"))
  }
  if (process.env.OLD) return console.log("全部通过")
  // 采数据：人打时不许碰屏幕，试推时不许点别处
  for (const mode of ["采数据：我来打", "采数据：机器试推"]) { const v = await game({ hold: true, glide: true, quick: true, real: true, rough: true, gx: 2.4, gy: 2.4, F: 0.714, lag: 140, ease: 30, mode }); assert(v.picks.length === 0 && v.badTouch === 0 && v.shots === 0, mode + "时碰了不该碰的"); assert(v.out.some(t => /采集完成/.test(t)), mode + "没采完"); assert(!v.out.some(t => /中途断了/.test(t)), mode + "中途断了"); console.log(v.out[v.out.length - 1]) }
  console.log("全部通过")
})().catch(e => { console.error(e); process.exit(1) })

process.on('exit', () => { const G = globalThis.SH; console.log('命中 ' + (globalThis.HITS || 0)); if (G) console.log('变红 ' + Math.round(100 * G.red / G.all) + '% 晃动 ' + Math.round(G.d / G.t * 1000) + ' 来回 ' + (G.turn / G.t * 1000).toFixed(1)) })
