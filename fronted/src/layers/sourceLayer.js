import L from 'leaflet'

// 统一使用紫红色标识污染源，与整体暗色 / 香槟金界面统一
const SOURCE_COLOR = '#41001d'
const GLOW_R = 9.5
const CORE_R = 3.4

/**
 * 污染源图层：柔光晕 + 细芯的双层圆点，统一紫红色。
 * 靠外圈的半透明光晕在深色底图上体现存在感，悬停时放大。
 */
export function createSourceLayer(paneName = 'sourcePane') {
  const group = L.layerGroup()

  function update(rows) {
    group.clearLayers()
    for (const r of rows) {
      const glow = L.circleMarker([r.lat, r.lon], {
        pane: paneName,
        radius: GLOW_R,
        stroke: false,
        fillColor: SOURCE_COLOR,
        fillOpacity: 0.15,
        interactive: false,
      })

      const core = L.circleMarker([r.lat, r.lon], {
        pane: paneName,
        radius: CORE_R,
        color: 'rgba(255, 235, 245, 0.75)',
        weight: 0.9,
        fillColor: SOURCE_COLOR,
        fillOpacity: 0.95,
        bubblingMouseEvents: false,
      })

      core.bindPopup(
        `<div class="pop-title">${r.name}</div>
         <div class="pop-sub">${r.city} · ${r.type}</div>
         <div>${r.note || '暂无备注'}</div>`,
        { maxWidth: 280 }
      )

      core.on('mouseover', () => {
        core.setStyle({ radius: CORE_R + 2, weight: 1.3 })
        glow.setStyle({ radius: GLOW_R + 4, fillOpacity: 0.26 })
      })
      core.on('mouseout', () => {
        core.setStyle({ radius: CORE_R, weight: 0.9 })
        glow.setStyle({ radius: GLOW_R, fillOpacity: 0.15 })
      })

      glow.addTo(group)
      core.addTo(group)
    }
  }

  return { group, update }
}

export { SOURCE_COLOR }
