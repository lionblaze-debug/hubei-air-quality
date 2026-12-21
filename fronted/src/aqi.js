// AQI / IAQI 计算（HJ 633-2012）
// 小时快照用 1h 断点（气态）与 24h 断点（PM），日均用 24h / O3-8h

export const POLLUTANTS = [
  { key: 'pm25', label: 'PM2.5', unit: 'µg/m³', digits: 0 },
  { key: 'pm10', label: 'PM10', unit: 'µg/m³', digits: 0 },
  { key: 'so2', label: 'SO₂', unit: 'µg/m³', digits: 0 },
  { key: 'no2', label: 'NO₂', unit: 'µg/m³', digits: 0 },
  { key: 'o3', label: 'O₃', unit: 'µg/m³', digits: 0 },
  { key: 'co', label: 'CO', unit: 'mg/m³', digits: 1 },
  { key: 'aqi', label: 'AQI', unit: '综合指数', digits: 0 },
]

const IAQI = [0, 50, 100, 150, 200, 300, 400, 500]

const BREAK = {
  pm25: { '24h': [0, 35, 75, 115, 150, 250, 350, 500] },
  pm10: { '24h': [0, 50, 150, 250, 350, 420, 500, 600] },
  so2: {
    '1h': [0, 150, 500, 650, 800],
    '24h': [0, 50, 150, 475, 800, 1600, 2100, 2620],
  },
  no2: {
    '1h': [0, 100, 200, 700, 1200, 2340, 3090, 3840],
    '24h': [0, 40, 80, 180, 280, 565, 750, 940],
  },
  o3: {
    '1h': [0, 160, 200, 300, 400, 800, 1000, 1200],
    '8h': [0, 100, 160, 215, 265, 800],
  },
  co: {
    '1h': [0, 5, 10, 35, 60, 90, 120, 150],
    '24h': [0, 2, 4, 14, 24, 36, 48, 60],
  },
}

const MODE_TABLE = {
  hourly: { pm25: '24h', pm10: '24h', so2: '1h', no2: '1h', o3: '1h', co: '1h' },
  daily: { pm25: '24h', pm10: '24h', so2: '24h', no2: '24h', o3: '8h', co: '24h' },
}

export const LEVELS = [
  { max: 50, name: '优', color: '#00e400' },
  { max: 100, name: '良', color: '#ffde33' },
  { max: 150, name: '轻度污染', color: '#ff9933' },
  { max: 200, name: '中度污染', color: '#ff0000' },
  { max: 300, name: '重度污染', color: '#99004c' },
  { max: 500, name: '严重污染', color: '#7e0023' },
]

export function aqiLevel(aqi) {
  if (aqi == null) return null
  for (const l of LEVELS) {
    if (aqi <= l.max) return l
  }
  return LEVELS[LEVELS.length - 1]
}

/** 单项污染物 → IAQI */
export function iaqi(pollutant, value, mode = 'hourly') {
  if (value == null || Number.isNaN(value)) return null
  const window = MODE_TABLE[mode]?.[pollutant]
  const bp = BREAK[pollutant]?.[window]
  if (!bp) return null
  if (value <= bp[0]) return 0
  for (let i = 1; i < bp.length; i++) {
    if (value <= bp[i]) {
      const lo = IAQI[i - 1]
      const hi = IAQI[i]
      return Math.round(((hi - lo) / (bp[i] - bp[i - 1])) * (value - bp[i - 1]) + lo)
    }
  }
  return 500
}

/** 一条站点记录 → AQI 与首要污染物 */
export function computeAQI(row, mode = 'hourly') {
  let aqi = null
  let primary = null
  for (const p of Object.keys(MODE_TABLE[mode])) {
    const q = iaqi(p, row[p], mode)
    if (q == null) continue
    if (aqi == null || q > aqi) {
      aqi = q
      primary = p
    }
  }
  return { aqi, primary: aqi != null && aqi > 50 ? primary : null }
}

/** 取某条记录在指定污染物口径下的数值（aqi 口径现场计算） */
export function valueOf(row, pollutant, mode = 'hourly') {
  if (pollutant === 'aqi') return computeAQI(row, mode).aqi
  const v = row[pollutant]
  return v == null ? null : v
}

/** 浓度/指数 → 分级颜色（用于卡片） */
export function colorOf(pollutant, value, mode = 'hourly') {
  if (value == null) return null
  const a = pollutant === 'aqi' ? value : iaqi(pollutant, value, mode)
  const lv = aqiLevel(a)
  return lv ? lv.color : null
}

// 连续渐变锚点（数值 → RGB）：低值区也保留色彩过渡，避免整片同色
const RAMP = [
  [0, [110, 210, 140]],
  [40, [0, 205, 60]],
  [75, [235, 215, 70]],
  [125, [250, 150, 60]],
  [175, [240, 60, 50]],
  [250, [150, 0, 76]],
  [400, [120, 0, 35]],
]

/** 浓度/指数 → 连续渐变 RGB（用于等值面，避免分级断层） */
export function gradientRgb(pollutant, value, mode = 'hourly') {
  if (value == null) return null
  const a = pollutant === 'aqi' ? value : iaqi(pollutant, value, mode)
  if (a == null) return null
  const x = Math.max(0, Math.min(400, a))
  for (let i = 1; i < RAMP.length; i++) {
    if (x <= RAMP[i][0]) {
      const [v0, c0] = RAMP[i - 1]
      const [v1, c1] = RAMP[i]
      const t = v1 === v0 ? 0 : (x - v0) / (v1 - v0)
      return [
        Math.round(c0[0] + (c1[0] - c0[0]) * t),
        Math.round(c0[1] + (c1[1] - c0[1]) * t),
        Math.round(c0[2] + (c1[2] - c0[2]) * t),
      ]
    }
  }
  return RAMP[RAMP.length - 1][1]
}

export function formatValue(pollutant, value) {
  if (value == null) return '--'
  const digits = POLLUTANTS.find((p) => p.key === pollutant)?.digits ?? 0
  return value.toFixed(digits)
}
