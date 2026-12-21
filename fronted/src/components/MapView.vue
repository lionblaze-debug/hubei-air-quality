<template>
  <div class="map-wrap">
    <div ref="el" class="map-root"></div>

    <div v-if="state.loading" class="loading-mask">正在加载 {{ state.isToday ? '实时数据' : state.date + ' 全天数据' }}…</div>
    <div v-else-if="state.error" class="error-mask">{{ state.error }}</div>
  </div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import L from 'leaflet'
import { activePollution, activeWind, ensureRegion, loadDay, loadStatic, state } from '../store'
import { createHeatLayer } from '../layers/heatLayer'
import { createWindLayer } from '../layers/windLayer'
import { createStationLayer } from '../layers/stationLayer'
import { createSourceLayer } from '../layers/sourceLayer'
import { valueOf } from '../aqi'

const el = ref(null)
const HUBEI_BOUNDS = [
  [28.85, 108.15],
  [33.45, 116.35],
]

const TILE_BASE =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}'
const TILE_LABEL =
  'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}'

let map = null
let heat
let wind
let station
let source
let provinceLayer = null
let cityLayer = null
let countyLayer = null
let ro = null
let fitted = false

function fitProvince() {
  if (!map || !provinceLayer) return
  const size = map.getSize()
  // 布局未稳定时不计算，否则会把 minZoom 定在一个错误的值上
  if (size.x < 320 || size.y < 320) return
  map.fitBounds(provinceLayer.getBounds(), { padding: [18, 18] })
  fitted = true
}

function toggle(layer, on) {
  if (!map || !layer) return
  if (on) {
    if (!map.hasLayer(layer)) map.addLayer(layer)
  } else if (map.hasLayer(layer)) {
    map.removeLayer(layer)
  }
}

function syncViews() {
  toggle(heat, state.views.heat)
  toggle(wind, state.views.wind)
  toggle(station.group, state.views.station)
  toggle(source.group, state.views.source)
}

function refreshPollution() {
  if (!map) return
  const rows = activePollution.value || []
  const pol = state.pollutant
  station.update(rows, pol, 'hourly')

  const pts = []
  for (const r of rows) {
    const v = valueOf(r, pol, 'hourly')
    if (v != null) pts.push({ lon: r.lon, lat: r.lat, value: v })
  }
  heat.setData(pts, pol)
}

function drawBoundary(rows, color, weight, dash) {
  const layer = L.layerGroup()
  for (const r of rows) {
    L.geoJSON(r.geometry, {
      pane: 'borderPane',
      style: { color, weight, dashArray: dash, fill: false, opacity: 0.7 },
    }).addTo(layer)
  }
  return layer
}

onMounted(() => {
  map = L.map(el.value, {
    center: [30.98, 112.3],
    zoom: 7,
    minZoom: 7,
    maxZoom: 11,
    maxBounds: HUBEI_BOUNDS,
    maxBoundsViscosity: 0.9,
    zoomControl: false,
    attributionControl: false,
    zoomSnap: 1,
    preferCanvas: false,
  })

  // 图层 z 序（从下到上）：热力 2 < 风向 3 < 污染源 4 < 测站 1
  const panes = [
    ['heatPane', 620, true],
    ['borderPane', 635, true],
    ['windPane', 630, true],
    ['sourcePane', 640, false],
    ['stationPane', 650, false],
  ]
  for (const [name, z, noPointer] of panes) {
    const p = map.createPane(name)
    p.style.zIndex = z
    if (noPointer) p.style.pointerEvents = 'none'
  }

  L.tileLayer(TILE_BASE, { maxZoom: 16, attribution: 'Esri · 湖北省空气质量可视化' }).addTo(map)
  L.tileLayer(TILE_LABEL, { maxZoom: 16, opacity: 0.85 }).addTo(map)

  heat = createHeatLayer()
  wind = createWindLayer()
  station = createStationLayer()
  source = createSourceLayer()

  syncViews()
  refreshPollution()
  wind.setData(activeWind.value || [])

  // 布局稳定后 Leaflet 需要重新量一次尺寸，否则瓦片只铺左上角一小块。
  // ResizeObserver 能兜住首屏、侧栏折叠、窗口缩放等情况。
  ro = new ResizeObserver(() => {
    if (!map) return
    map.invalidateSize()
    fitProvince()
  })
  ro.observe(el.value)

  window.addEventListener('resize', onResize)

  // 数据装配放在这里执行（根组件的 onMounted 在本环境里没有触发）
  ;(async () => {
    try {
      await loadStatic()
    } catch (e) {
    }
    try {
      await loadDay()
    } catch (e) {
    }
  })()
})

function onResize() {
  if (map) map.invalidateSize()
}

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  if (ro) {
    ro.disconnect()
    ro = null
  }
  if (map) {
    map.remove()
    map = null
  }
})

// 省界（常驻）
watch(
  () => state.regions.province,
  (rows) => {
    if (!map || !rows || !rows.length) return
    if (provinceLayer) map.removeLayer(provinceLayer)
    provinceLayer = L.layerGroup()
    for (const r of rows) {
      L.geoJSON(r.geometry, {
        pane: 'borderPane',
        style: { color: '#cfe0f5', weight: 1.3, fill: false, opacity: 0.8 },
      }).addTo(provinceLayer)
    }
    provinceLayer.addTo(map)
    heat.setMask(rows[0].geometry)
    fitProvince()
  },
  { immediate: true }
)

// 污染源（常驻，只更新一次）
watch(
  () => state.sources,
  (rows) => {
    if (rows && rows.length) source.update(rows)
  },
  { immediate: true }
)

// 当前污染物 / 当前时刻数据变化 → 测站 + 热力
watch([activePollution, () => state.pollutant], refreshPollution, { immediate: true })

// 风场数据变化
watch(
  activeWind,
  (rows) => {
    if (wind) wind.setData(rows || [])
  },
  { immediate: true }
)

// 视图开关
watch(() => ({ ...state.views }), syncViews, { deep: true })

// 行政区划开关（按需加载）
watch(
  () => state.showCity,
  async (on) => {
    if (!map) return
    if (!on) {
      if (cityLayer) map.removeLayer(cityLayer)
      return
    }
    if (!cityLayer) {
      const rows = await ensureRegion('city')
      cityLayer = drawBoundary(rows, '#6b7d8f', 1.1, '5 4')
    }
    cityLayer.addTo(map)
  }
)

watch(
  () => state.showCounty,
  async (on) => {
    if (!map) return
    if (!on) {
      if (countyLayer) map.removeLayer(countyLayer)
      return
    }
    if (!countyLayer) {
      const rows = await ensureRegion('county')
      countyLayer = drawBoundary(rows, '#93a3b3', 0.8, '3 3')
    }
    countyLayer.addTo(map)
  }
)
</script>
