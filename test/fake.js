// 测试用：按 FDS 的 Frame.kt 写的画面接口，不参与插件运行
class Img {
  constructor(w, h, d) { Object.assign(this, { width: w, height: h, d, age: 0, still: false }) }
  async find(c, o = {}) {
    const [r, g, b] = [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)), near = o.near ?? 24, w = this.width, d = this.d
    const [x0, y0, x1, y1] = (o.area || [0, 0, w, this.height]).map((v, i) => Math.max(0, Math.min(i % 2 ? this.height : w, Math.trunc(v))))
    const done = new Uint8Array(w * this.height), out = []
    const ok = i => Math.abs(d[i * 4] - r) <= near && Math.abs(d[i * 4 + 1] - g) <= near && Math.abs(d[i * 4 + 2] - b) <= near
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
      const s = y * w + x; if (done[s] || !ok(s)) continue
      done[s] = 1; const q = [s]; let l = x, t = y, rr = x, bb = y, n = 0
      while (q.length) { const i = q.pop(), xx = i % w, yy = (i / w) | 0; n++; l = Math.min(l, xx); rr = Math.max(rr, xx); t = Math.min(t, yy); bb = Math.max(bb, yy)
        for (let j = -1; j <= 1; j++) for (let k = -1; k <= 1; k++) { const a = xx + k, e = yy + j; if (a < x0 || e < y0 || a >= x1 || e >= y1) continue; const m = e * w + a; if (!done[m] && ok(m)) { done[m] = 1; q.push(m) } } }
      if (n >= (o.min ?? 16)) out.push({ x: (l + rr + 1) >> 1, y: (t + bb + 1) >> 1, left: l, top: t, right: rr + 1, bottom: bb + 1, size: n })
    }
    return out.sort((a, b) => b.size - a.size).slice(0, o.limit ?? 100)
  }
  async cut() { return { save: async () => null, drop: async () => null } }
  async pixels(o = {}) {
    const a = o.area || [0, 0, this.width, this.height], sw = a[2] - a[0], sh = a[3] - a[1], W = o.width || sw, H = o.height || sh, data = new Uint8ClampedArray(W * H * 4)
    for (let y = 0; y < H; y++) { const p = a[1] + Math.floor(y * sh / H), q = Math.max(p + 1, a[1] + Math.floor((y + 1) * sh / H))
      for (let x = 0; x < W; x++) { const c = a[0] + Math.floor(x * sw / W), e = Math.max(c + 1, a[0] + Math.floor((x + 1) * sw / W)); let r = 0, g = 0, b = 0, n = 0
        for (let yy = p; yy < q; yy++) for (let xx = c; xx < e; xx++) { const i = (yy * this.width + xx) * 4; r += this.d[i]; g += this.d[i + 1]; b += this.d[i + 2]; n++ }
        const i = (y * W + x) * 4; data[i] = r / n; data[i + 1] = g / n; data[i + 2] = b / n; data[i + 3] = 255 } }
    return { width: W, height: H, data }
  }
}
const fs = require("fs"), path = require("path")
const source = fs.readFileSync(path.join(__dirname, "..", "main.js"), "utf8")
const AF = Object.getPrototypeOf(async function () { }).constructor
// 把 main.js 整个跑起来；tail 可以换掉最后的菜单，拿到里面的函数
const run = (api, tail) => { const k = Object.keys(api); return new AF(...k, tail ? source.slice(0, source.indexOf("const mode = await input")) + tail : source)(...k.map(i => api[i])) }
module.exports = { Img, run }
