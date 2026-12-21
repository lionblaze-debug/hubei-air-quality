// src/charts/theme.js
// 深色主题：与 style.css 的 CSS 变量保持一致，避免图表和界面两张皮
import { LEVELS } from '../aqi'

export const P = {
  gold: '#d9b26a',
  text: '#e7e9ec',
  sub: '#7d8590',
  faint: '#5f6771',
  line: '#262b33',
  lineSoft: '#1e2228',
  panel: '#14171c',
}

/** 六项污染物固定色：PM 暖色、气态冷色，全站统一，图例可跨图识别 */
export const SERIES_COLOR = {
  pm25: '#ff6b5e',
  pm10: '#c792ea',
  o3: '#4fc3f7',
  no2: '#4ade80',
  so2: '#f7c948',
  co: '#94a3b8',
}

/** 国标六色，和 stationLayer / 测站卡片同源 */
export const LEVEL_COLOR = LEVELS.map((l) => l.color)
export const LEVEL_NAME = LEVELS.map((l) => l.name)

export function levelIndex(aqi) {
  if (aqi == null) return -1
  for (let i = 0; i < LEVELS.length; i++) if (aqi <= LEVELS[i].max) return i
  return LEVELS.length - 1
}

export const levelColor = (aqi) => (aqi == null ? P.faint : LEVEL_COLOR[levelIndex(aqi)])

/* ---------------- 连续色带：低值偏冷、高值偏紫红，深色背景不刺眼 ---------------- */
const RAMP = [
  [0, '#2f6b46'],
  [50, '#46bd6a'],
  [100, '#c8c93c'],
  [150, '#f0982f'],
  [200, '#e5534b'],
  [300, '#a13a86'],
  [500, '#7e0023'],
]

const hex2rgb = (h) => [
  parseInt(h.slice(1, 3), 16),
  parseInt(h.slice(3, 5), 16),
  parseInt(h.slice(5, 7), 16),
]

export function rampColor(v) {
  if (v == null || Number.isNaN(v)) return P.faint
  const x = Math.max(0, Math.min(500, v))
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [v0, c0] = RAMP[i - 1]
      const [v1, c1] = RAMP[i]
      const t = v1 === v0 ? 0 : (x - v0) / (v1 - v0)
      const a = hex2rgb(c0)
      const b = hex2rgb(c1)
      return `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(
        a[1] + (b[1] - a[1]) * t,
      )},${Math.round(a[2] + (b[2] - a[2]) * t)})`
    }
  }
  return RAMP[RAMP.length - 1][1]
}

/* ---------------- 通用样式 ---------------- */
export const axis = {
  axisLine: { lineStyle: { color: P.line } },
  axisTick: { show: false },
  axisLabel: { color: P.sub, fontSize: 10 },
  splitLine: { lineStyle: { color: P.lineSoft } },
}

export const tooltipBase = {
  backgroundColor: 'rgba(20,23,28,0.96)',
  borderColor: P.line,
  borderWidth: 1,
  padding: [8, 10],
  textStyle: { color: P.text, fontSize: 11.5 },
  extraCssText: 'box-shadow:0 10px 28px rgba(0,0,0,.62);border-radius:8px;',
}

export const legendBase = {
  itemWidth: 8,
  itemHeight: 8,
  itemGap: 12,
  icon: 'roundRect',
  textStyle: { color: P.sub, fontSize: 10.5 },
}
