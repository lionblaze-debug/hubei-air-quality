import L from 'leaflet'
import { gradientRgb } from '../aqi'

// 湖北外包框（等值面计算范围）
const BOUNDS = [
  [28.95, 108.3],
  [33.3, 116.15],
]

/**
 * 等值面图层：站点浓度 → IDW 插值 → 生成栅格图 → 作为 ImageOverlay 贴图。
 * 用省界做 destination-in 遮罩，让等值面止于行政边界，而不是露出方块。
 * 缩放层级变化时按当前 zoom 重算网格分辨率（而不是放大旧图）。
 */
export function createHeatLayer(paneName = 'heatPane') {
  const HeatLayer = L.Layer.extend({
    initialize() {
      this._points = []
      this._pollutant = 'pm25'
      this._overlay = null
      this._mask = null
    },

    onAdd(map) {
      this._map = map
      this._overlay = L.imageOverlay(this._blank(), BOUNDS, {
        pane: paneName,
        interactive: false,
        opacity: 0.95,
      })
      this._overlay.addTo(map)
      map.on('zoomend', this._draw, this)
      this._draw()
      return this
    },

    onRemove(map) {
      map.off('zoomend', this._draw, this)
      if (this._overlay) {
        map.removeLayer(this._overlay)
        this._overlay = null
      }
      this._canvas = null
      return this
    },

    setMask(geometry) {
      this._mask = geometry || null
      this._draw()
    },

    setData(points, pollutant) {
      this._points = points || []
      this._pollutant = pollutant
      this._draw()
    },

    _blank() {
      const c = document.createElement('canvas')
      c.width = 1
      c.height = 1
      return c.toDataURL()
    },

    _draw() {
      if (!this._map || !this._overlay) return
      const pts = this._points
      if (!pts.length) {
        this._overlay.setUrl(this._blank())
        return
      }

      const zoom = this._map.getZoom()
      const W = Math.max(220, Math.min(760, Math.round(260 * Math.pow(1.4, zoom - 7))))
      const latSpan = BOUNDS[1][0] - BOUNDS[0][0]
      const lonSpan = BOUNDS[1][1] - BOUNDS[0][1]
      const H = Math.max(40, Math.round((W * latSpan) / lonSpan))

      if (!this._canvas) this._canvas = document.createElement('canvas')
      const canvas = this._canvas
      canvas.width = W
      canvas.height = H
      const ctx = canvas.getContext('2d')

      const lonW = BOUNDS[0][1]
      const lonE = BOUNDS[1][1]
      const latS = BOUNDS[0][0]
      const latN = BOUNDS[1][0]
      const cosLat = Math.cos((((latN + latS) / 2) * Math.PI) / 180)

      const img = ctx.createImageData(W, H)
      const data = img.data
      const n = pts.length

      for (let j = 0; j < H; j++) {
        const lat = latN + ((latS - latN) * j) / (H - 1)
        for (let i = 0; i < W; i++) {
          const lon = lonW + ((lonE - lonW) * i) / (W - 1)
          let num = 0
          let den = 0
          for (let k = 0; k < n; k++) {
            const p = pts[k]
            const dx = (p.lon - lon) * cosLat
            const dy = p.lat - lat
            const d2 = dx * dx + dy * dy
            if (d2 < 1e-10) {
              num = p.value
              den = 1
              break
            }
            const w = 1 / d2 // IDW，幂次 2
            num += w * p.value
            den += w
          }
          const idx = (j * W + i) * 4
          if (!den) {
            data[idx + 3] = 0
            continue
          }
          const rgb = gradientRgb(this._pollutant, num / den, 'hourly')
          if (!rgb) {
            data[idx + 3] = 0
            continue
          }
          data[idx] = rgb[0]
          data[idx + 1] = rgb[1]
          data[idx + 2] = rgb[2]
          data[idx + 3] = 170
        }
      }

      ctx.putImageData(img, 0, 0)

      // 省界遮罩：只保留省内的像素
      if (this._mask) {
        const polys = this._mask.type === 'Polygon' ? [this._mask.coordinates] : this._mask.coordinates
        ctx.globalCompositeOperation = 'destination-in'
        ctx.beginPath()
        for (const poly of polys) {
          for (const ring of poly) {
            for (let k = 0; k < ring.length; k++) {
              const x = ((ring[k][0] - lonW) / (lonE - lonW)) * (W - 1)
              const y = ((latN - ring[k][1]) / (latN - latS)) * (H - 1)
              if (k === 0) ctx.moveTo(x, y)
              else ctx.lineTo(x, y)
            }
            ctx.closePath()
          }
        }
        ctx.fill()
        ctx.globalCompositeOperation = 'source-over'
      }

      this._overlay.setUrl(canvas.toDataURL())
    },
  })

  return new HeatLayer()
}

export { BOUNDS as HEAT_BOUNDS }
