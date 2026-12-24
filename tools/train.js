// 训练打法：每一代生成一批参数，各打若干局，好的留下。node tools/train.js 代数 输出文件 [起点文件]
const { fork } = require("child_process"), fs = require("fs"), path = require("path")
const MAIN = path.join(__dirname, "../main.js")
// 名字: [起点, 步子, 最小, 最大]
const SPACE = { still: [9, 3, 5, 18], lead: [60, 60, -60, 300], early: [0.9, 0.3, 0, 1.3], stuck: [1500, 500, 500, 4000], blur: [12, 5, 3, 40], miss: [1, 0.7, 0, 3], fresh: [60, 40, 0, 250], patience: [350, 120, 100, 800], keepB: [0, 25, 0, 76] }
if (process.argv[2] === "work") { const { game } = require("../test/range.js"); process.on("message", async m => { const s = []; for (const k of m.seeds) { const r = await game(MAIN, k, { rand: true, player: true, dot: true, boss: true, tune: m.tune }); s.push(r.err ? 0 : r.score) } process.send({ id: m.id, s }) }) }
else (async () => {
  const names = Object.keys(SPACE), n = names.length, gens = +process.argv[2], file = process.argv[3], g = () => Math.sqrt(-2 * Math.log(Math.random() + 1e-12)) * Math.cos(6.2832 * Math.random())
  let mean = names.map(k => SPACE[k][0]), sig = names.map(k => SPACE[k][1])
  if (process.argv[4]) { const o = JSON.parse(fs.readFileSync(process.argv[4])); mean = names.map((k, i) => o.tune[k] ?? mean[i]); if (o.sig) sig = names.map(k => o.sig[k]) }
  const W = [0, 1].map(() => fork(__filename, ["work"])), idle = W.slice(), jobs = [], wait = new Map(); let id = 0
  const pump = () => { while (idle.length && jobs.length) { const w = idle.pop(), j = jobs.shift(); w.once("message", m => { idle.push(w); wait.get(m.id)(m.s); pump() }); w.send(j) } }
  const run = (tune, seeds) => new Promise(r => { wait.set(++id, r); jobs.push({ id, tune, seeds }); pump() })
  const obj = v => Object.fromEntries(names.map((k, i) => [k, +Math.max(SPACE[k][2], Math.min(SPACE[k][3], v[i])).toFixed(3)])), avg = l => l.reduce((a, b) => a + b, 0) / l.length
  for (let t = 1; t <= gens; t++) {
    const seeds = Array.from({ length: 10 }, (_, i) => t * 1000 + i), pop = Array.from({ length: 16 }, (_, i) => i ? mean.map((m, j) => m + sig[j] * g()) : mean.slice())
    const sc = await Promise.all(pop.map(async v => ({ v, s: avg(await run(obj(v), seeds)) })))
    const base = sc[0].s; sc.sort((a, b) => b.s - a.s); const top = sc.slice(0, 5), w = [0.36, 0.25, 0.18, 0.12, 0.09]
    const next = mean.map((_, j) => top.reduce((a, q, i) => a + w[i] * q.v[j], 0))
    sig = sig.map((s, j) => Math.max(SPACE[names[j]][1] * 0.12, 0.7 * s + 0.3 * Math.sqrt(top.reduce((a, q, i) => a + w[i] * (q.v[j] - mean[j]) ** 2, 0)) * 1.1)); mean = next
    console.log("第", t, "代 中心", base.toFixed(0), "最好", top[0].s.toFixed(0)); fs.writeFileSync(file, JSON.stringify({ t, tune: obj(mean), sig: Object.fromEntries(names.map((k, i) => [k, sig[i]])) }))
  }
  W.forEach(w => w.kill())
})()
