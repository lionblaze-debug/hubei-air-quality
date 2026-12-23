import L from 'leaflet'
import { colorOf, formatValue, valueOf, POLLUTANTS } from '../aqi'

const CARD_W = 32
const CARD_H = 20

/** 弹窗内容：名称 - 城市 - 当前测站数据 */
function popupHtml(row, pollutant, mode) {
  const meta = POLLUTANTS.find((p) => p.key === pollutant)
  const v = valueOf(row, pollutant, mode)
  const unit = pollutant === 'aqi' ? '' : meta?.unit || ''
  const value = v == null ? '--' : `${formatValue(pollutant, v)}${unit ? ' ' + unit : ''}`
  return `
    <div class="pop-title">${row.station_name}</div>
    <div class="pop-sub">${row.city}</div>
    <table class="pop-table">
      <tr><td>${meta?.label || pollutant}</td><td>${value}</td></tr>
    </table>`
}

/**
 * 测站视图：每个站一个小卡片，显示当前污染物的数字（缺测显示 --），
 * 点击卡片弹出该站的当前数据。
 */
export function createStationLayer() {
  const group = L.layerGroup()
  const cache = new Map()

  function update(rows, pollutant, mode = 'hourly') {
    const seen = new Set()

    for (const r of rows) {
      const v = valueOf(r, pollutant, mode)
      const text = formatValue(pollutant, v)
      const color = colorOf(pollutant, v, mode)
      const missing = color == null

      const html = `<div class="st-card${missing ? ' missing' : ''}"${
        missing ? '' : ` style="--c:${color}"`
      }>${text}</div>`

      const icon = L.divIcon({
        className: 'st-icon',
        html,
        iconSize: [CARD_W, CARD_H],
        iconAnchor: [CARD_W / 2, CARD_H / 2],
      })

      const content = popupHtml(r, pollutant, mode)
      let marker = cache.get(r.station_code)
      if (!marker) {
        marker = L.marker([r.lat, r.lon], { icon, pane: 'stationPane' })
        marker.bindPopup(content, { closeButton: false, offset: [0, -8] })
        marker.addTo(group)
        cache.set(r.station_code, marker)
      } else {
        marker.setIcon(icon)
        marker.setLatLng([r.lat, r.lon])
        marker.setPopupContent(content)
      }
      seen.add(r.station_code)
    }

    for (const [code, marker] of cache) {
      if (!seen.has(code)) {
        group.removeLayer(marker)
        cache.delete(code)
      }
    }
  }

  return { group, update }
}
