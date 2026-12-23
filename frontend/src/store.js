import { computed, reactive } from 'vue'
import * as api from './api'

const pad = (n) => String(n).padStart(2, '0')

export function todayStr() {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

// 数据库覆盖范围：2024-12-03 ~ 2026-12-02；之后到今天由实时接口提供
export const DATA_MIN_DATE = '2024-12-03'

export const state = reactive({
  date: todayStr(),
  isToday: true,
  hour: new Date().getHours() + 1, // 1..24，对应 hour-1 时的观测

  pollutant: 'pm25',
  views: { station: true, heat: true, wind: true, source: true },
  showCity: false,
  showCounty: false,

  loading: false,
  error: '',

  pollutionByHour: [],
  windByHour: [],
  currentPollution: [],
  currentWind: [],

  sources: [],
  regions: { province: null, city: null, county: null },
})

export const activePollution = computed(() =>
  state.isToday ? state.currentPollution : state.pollutionByHour[state.hour - 1] || []
)

export const activeWind = computed(() =>
  state.isToday ? state.currentWind : state.windByHour[state.hour - 1] || []
)

export const clockLabel = computed(() => {
  if (state.isToday) {
    const h = new Date().getHours()
    return `${pad(h)}:00`
  }
  return `${pad(state.hour - 1)}:00`
})

/** 首次进入：常驻数据（省界 + 污染源） */
export async function loadStatic() {
  try {
    state.regions.province = await api.getRegion('province')
  } catch (e) {
    state.error = e.message
  }
  try {
    state.sources = await api.getSources()
  } catch (e) {
    state.error = e.message
  }
}

/** 行政区划按需加载（市/县数据量大，首次勾选时才取） */
export async function ensureRegion(layer) {
  if (state.regions[layer]) return state.regions[layer]
  const rows = await api.getRegion(layer)
  state.regions[layer] = rows
  return rows
}

/**
 * 加载一天的数据：
 *  - 今天 → 实时接口（时间轴锁定）
 *  - 其他日期 → 一次性把 24 个小时都取回来，拖时间轴时不再发请求
 */
export async function loadDay() {
  state.loading = true
  try {
    if (state.isToday) {
      const [p, w] = await Promise.all([api.getCurrentPollution(), api.getCurrentWind()])
      state.currentPollution = p
      state.currentWind = w
      if (!p.length) state.error = '实时数据暂时获取失败'
    } else {
      const hours = Array.from({ length: 24 }, (_, i) => i)
      const [p, w] = await Promise.all([
        api.mapLimit(hours, 6, (h) => api.getPollution(state.date, h)),
        api.mapLimit(hours, 4, (h) => api.getWind(state.date, h)),
      ])
      state.pollutionByHour = p
      state.windByHour = w
      if (!p.some((rows) => rows.length)) {
        state.error = `${state.date} 无监测数据（库内数据截至 2026-12-02，之后请用「实时」）`
      }
    }
  } catch (e) {
    state.error = e.message
    state.pollutionByHour = []
    state.windByHour = []
  } finally {
    state.loading = false
  }
}

export async function setDate(date) {
  state.date = date
  state.isToday = date === todayStr()
  if (!state.isToday) state.hour = 1
  await loadDay()
}

export function setPollutant(key) {
  state.pollutant = key
}

export function setHour(h) {
  if (state.isToday) return
  state.hour = Math.min(24, Math.max(1, h))
}
