import L from 'leaflet'

const V = 0.15 // 速度整体缩放
const T = 3000 //存留时间
const TRAIL_FADE = 0.95 // 每帧残留比例（拖尾长度）
const TRAIL_KEEP = 32 // 每个粒子保留的历史点数，消失时据此擦除尾迹（至少 2，否则擦不到东西）

export function createWindLayer(paneName = 'windPane') {
  const WindLayer = L.Layer.extend({
    initialize() {
      this._rows = []
      this._raf = null
    },

    onAdd(map) {
      this._map = map
      this._canvas = L.DomUtil.create('canvas', 'wind-canvas')
      this._canvas.style.position = 'absolute'
      this._canvas.style.pointerEvents = 'none'
      const pane = map.getPane(paneName) || map.getPanes().overlayPane
      pane.appendChild(this._canvas)
      map.on('moveend zoomend resize', this._reset, this)
      this._reset()
      return this
    },

    onRemove(map) {
      map.off('moveend zoomend resize', this._reset, this)
      if (this._raf) cancelAnimationFrame(this._raf)
      this._raf = null
      if (this._canvas) this._canvas.remove()
      this._canvas = null
      this._ctx = null
      return this
    },

    setData(rows) {
      this._rows = rows || []
      this._buildGrid()
      this._reset()
    },

    _buildGrid() {
      const rows = this._rows
      if (!rows.length) {
        this._grid = null
        return
      }
      const round = (v) => Math.round(v * 1e5) / 1e5
      const lons = [...new Set(rows.map((r) => round(r.lon)))].sort((a, b) => a - b)
      const lats = [...new Set(rows.map((r) => round(r.lat)))].sort((a, b) => a - b)
      const nx = lons.length
      const ny = lats.length
      const u = new Float32Array(nx * ny)
      const v = new Float32Array(nx * ny)
      const lonIdx = new Map(lons.map((x, i) => [x, i]))
      const latIdx = new Map(lats.map((y, j) => [y, j]))
      for (const r of rows) {
        const i = lonIdx.get(round(r.lon))
        const j = latIdx.get(round(r.lat))
        if (i == null || j == null) continue
        u[j * nx + i] = r.u_ms * V
        v[j * nx + i] = r.v_ms * V
      }
      this._grid = { lons, lats, nx, ny, u, v }
    },

    _sample(lon, lat) {
      const g = this._grid
      if (!g) return null
      const { lons, lats, nx, ny, u, v } = g
      if (nx < 2 || ny < 2) return null
      const fx = ((lon - lons[0]) / (lons[nx - 1] - lons[0])) * (nx - 1)
      const fy = ((lat - lats[0]) / (lats[ny - 1] - lats[0])) * (ny - 1)
      if (fx < 0 || fy < 0 || fx > nx - 1 || fy > ny - 1) return null
      const i0 = Math.floor(fx)
      const j0 = Math.floor(fy)
      const i1 = Math.min(i0 + 1, nx - 1)
      const j1 = Math.min(j0 + 1, ny - 1)
      const tx = fx - i0
      const ty = fy - j0
      const w00 = (1 - tx) * (1 - ty)
      const w10 = tx * (1 - ty)
      const w01 = (1 - tx) * ty
      const w11 = tx * ty
      return {
        u: u[j0 * nx + i0] * w00 + u[j0 * nx + i1] * w10 + u[j1 * nx + i0] * w01 + u[j1 * nx + i1] * w11,
        v: v[j0 * nx + i0] * w00 + v[j0 * nx + i1] * w10 + v[j1 * nx + i0] * w01 + v[j1 * nx + i1] * w11,
      }
    },

    _spawn(size) {
      return {
        x: Math.random() * size.x,
        y: Math.random() * size.y,
        // 出生时间往前随机错开，避免所有粒子同时消失
        bornAt: performance.now() - Math.random() * T,
        trail: [],
      }
    },

    _reset() {
      const map = this._map
      if (!map || !this._canvas) return
      const size = map.getSize()
      if (!size.x || !size.y) return

      L.DomUtil.setPosition(this._canvas, map.containerPointToLayerPoint([0, 0]))
      this._canvas.width = size.x
      this._canvas.height = size.y
      this._ctx = this._canvas.getContext('2d')
      this._ctx.lineCap = 'round'
      this._ctx.lineJoin = 'round'

      const b = map.getBounds()
      this._bounds = { lonW: b.getWest(), lonE: b.getEast(), latN: b.getNorth(), latS: b.getSouth() }
      this._speedFactor = 0.3 * Math.pow(2, (map.getZoom() - 7) * 0.3)

      const count = Math.min(2600, Math.max(600, Math.round((size.x * size.y) / 900)))
      this._particles = Array.from({ length: count }, () => this._spawn(size))

      if (this._raf) cancelAnimationFrame(this._raf)
      this._tick = this._tick.bind(this)
      this._raf = requestAnimationFrame(this._tick)
    },

    /** 粒子消失：沿它走过的路径反向擦除一次，清掉自己的残留 */
    _eraseTrail(p) {
      const t = p.trail
      const ctx = this._ctx
      if (!ctx || t.length < 4) {
        p.trail.length = 0
        return
      }
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.globalAlpha = 0.9
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.moveTo(t[0], t[1])
      for (let i = 2; i < t.length; i += 2) ctx.lineTo(t[i], t[i + 1])
      ctx.stroke()
      ctx.restore()
      p.trail.length = 0
    },

    _tick() {
      const map = this._map
      const ctx = this._ctx
      if (!map || !this._canvas || !ctx) return
      const size = map.getSize()
      const { lonW, lonE, latN, latS } = this._bounds
      const k = this._speedFactor
      const particles = this._particles || []

      // 拖尾衰减（乘以 TRAIL_FADE）
      ctx.globalCompositeOperation = 'destination-in'
      ctx.fillStyle = `rgba(0,0,0,${TRAIL_FADE})`
      ctx.fillRect(0, 0, size.x, size.y)
      ctx.globalCompositeOperation = 'source-over'

      ctx.strokeStyle = 'rgba(200, 224, 255, 0.62)'
      ctx.lineWidth = 1.05

      for (let idx = 0; idx < particles.length; idx++) {
        const p = particles[idx]

        // 存活超过 T 毫秒即重生（与帧率无关）
        if (performance.now() - p.bornAt >= T) {
          this._eraseTrail(p)
          Object.assign(p, this._spawn(size))
          continue
        }

        const lon = lonW + (p.x / size.x) * (lonE - lonW)
        const lat = latN - (p.y / size.y) * (latN - latS)
        const s = this._sample(lon, lat)
        if (!s) {
          this._eraseTrail(p)
          Object.assign(p, this._spawn(size))
          continue
        }

        const nx = p.x + s.u * k
        const ny = p.y - s.v * k
        if (nx < -20 || ny < -20 || nx > size.x + 20 || ny > size.y + 20) {
          this._eraseTrail(p)
          Object.assign(p, this._spawn(size))
          continue
        }

        ctx.globalAlpha = Math.min(0.55, 0.22 + Math.hypot(s.u, s.v) * 0.05)
        ctx.beginPath()
        ctx.moveTo(p.x, p.y)
        ctx.lineTo(nx, ny)
        ctx.stroke()
        p.x = nx
        p.y = ny

        p.trail.push(nx, ny)
        if (p.trail.length > TRAIL_KEEP * 2) p.trail.splice(0, p.trail.length - TRAIL_KEEP * 2)
      }

      ctx.globalAlpha = 1
      this._raf = requestAnimationFrame(this._tick)
    },
  })

  return new WindLayer()
}
