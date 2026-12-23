// src/charts/stats.js
// 纯计算层：不碰 DOM、不碰网络，只吃后端返回的 list[dict]，吐图表要的聚合结果
import { computeAQI } from '../aqi'

export const mean = (arr) => {
  const v = arr.filter((x) => x != null && !Number.isNaN(x))
  return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null
}

export const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10)
export const r2 = (v) => (v == null ? null : Math.round(v * 100) / 100)

/** 城市名去掉行政后缀，图上更短：武汉市→武汉，恩施土家族苗族自治州→恩施 */
export const shortCity = (c) =>
  (c || '')
    .replace(/土家族苗族自治州|蒙古族自治州|自治州|地区|市$/, '')
    .replace(/市$/, '')

/** 站点行 → { aqi, primary }，口径与地图一致（小时快照） */
export const aqiOf = (row, mode = 'hourly') => computeAQI(row, mode)

/* ---------------- 统计量 ---------------- */

/** 皮尔逊相关系数，自动剔除缺测对 */
export function pearson(xs, ys) {
  const pairs = []
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i]
    const b = ys[i]
    if (a != null && b != null && !Number.isNaN(a) && !Number.isNaN(b)) pairs.push([a, b])
  }
  const n = pairs.length
  if (n < 3) return null
  const mx = mean(pairs.map((p) => p[0]))
  const my = mean(pairs.map((p) => p[1]))
  let sxy = 0
  let sxx = 0
  let syy = 0
  for (const [a, b] of pairs) {
    sxy += (a - mx) * (b - my)
    sxx += (a - mx) ** 2
    syy += (b - my) ** 2
  }
  if (sxx === 0 || syy === 0) return null
  return Math.round((sxy / Math.sqrt(sxx * syy)) * 100) / 100
}

/** 最小二乘直线拟合，返回 { k, b, n } */
export function linreg(points) {
  const pts = points.filter((p) => p[1] != null && !Number.isNaN(p[1]))
  if (pts.length < 3) return null
  const mx = mean(pts.map((p) => p[0]))
  const my = mean(pts.map((p) => p[1]))
  let sxy = 0
  let sxx = 0
  for (const [x, y] of pts) {
    sxy += (x - mx) * (y - my)
    sxx += (x - mx) ** 2
  }
  if (sxx === 0) return null
  const k = sxy / sxx
  return { k, b: my - k * mx, n: pts.length }
}

/* ---------------- 站点 → 城市聚合 ---------------- */

/**
 * 13 个地级市的城市级指标
 * @param rows 某一时刻全部站点
 * @returns [{ city, n, mean, max, over, aqi, level, primary }] 按浓度降序
 */
export function cityAgg(rows, pollutant = 'pm25') {
  const groups = new Map()
  for (const r of rows) {
    const key = r.city || '未知'
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(r)
  }

  const out = []
  for (const [city, rs] of groups) {
    const vals = rs.map((r) => r[pollutant]).filter((v) => v != null)
    const aqis = rs.map((r) => aqiOf(r).aqi).filter((v) => v != null)
    const primaries = {}
    for (const r of rs) {
      const p = aqiOf(r).primary
      if (p) primaries[p] = (primaries[p] || 0) + 1
    }
    const primary =
      Object.keys(primaries).sort((a, b) => primaries[b] - primaries[a])[0] || null

    out.push({
      city: shortCity(city),
      raw: city,
      n: rs.length,
      mean: r1(mean(vals)),
      max: vals.length ? Math.max(...vals) : null,
      // PM2.5 国标二级日均限值 75，用来标"超标站"
      over: vals.filter((v) => v > 75).length,
      aqi: aqis.length ? Math.round(mean(aqis)) : null,
      primary,
    })
  }
  out.sort((a, b) => (b.mean ?? -1) - (a.mean ?? -1))
  return out
}

/** 24 个时刻快照 → 逐小时全省均值序列，用于日内节律 */
export function hourlySeries(snapshots, keys = ['pm25', 'pm10', 'so2', 'no2', 'o3', 'co']) {
  return snapshots.map((rows, h) => {
    const item = { hour: h, n: rows ? rows.length : 0 }
    for (const k of keys) item[k] = r1(mean((rows || []).map((r) => r[k])))
    return item
  })
}

/* ---------------- 风向 ---------------- */

export const DIRS16 = [
  'N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE',
  'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW',
]
export const DIRS_CN = [
  '北', '北东北', '东北', '东东北', '东', '东东南', '东南', '南东南',
  '南', '南西南', '西南', '西西南', '西', '西西北', '西北', '北西北',
]

export const dirIndex16 = (deg) => Math.floor((((deg % 360) + 360 + 11.25) % 360) / 22.5)

/**
 * 站点匹配最近的 0.5° 风场格点
 * 经度按 cos(30°)≈0.866 压缩，否则东西向距离会被高估
 */
export function nearestWind(wind, lon, lat) {
  if (!wind || !wind.length || lon == null || lat == null) return null
  let best = null
  let bestD = Infinity
  for (const w of wind) {
    const dx = (w.lon - lon) * 0.866
    const dy = w.lat - lat
    const d = dx * dx + dy * dy
    if (d < bestD) {
      bestD = d
      best = w
    }
  }
  // 超过约 60km 视为无效匹配
  return bestD <= 0.35 ? best : null
}

/**
 * 风玫瑰：16 扇区的出现频率 + 该扇区站点平均浓度
 * 频率按"格点数"统计，浓度按"匹配到该扇区的站点"统计，两者独立更贴近气象习惯
 */
export function windRose(wind, rows, pollutant = 'pm25') {
  const freqCount = new Array(16).fill(0)
  for (const w of wind || []) freqCount[dirIndex16(w.direction_deg)]++

  const concSum = new Array(16).fill(0)
  const concN = new Array(16).fill(0)
  let matched = 0
  for (const r of rows || []) {
    const v = r[pollutant]
    if (v == null) continue
    const w = nearestWind(wind, r.lon, r.lat)
    if (!w) continue
    matched++
    const i = dirIndex16(w.direction_deg)
    concSum[i] += v
    concN[i]++
  }

  const totalGrid = (wind || []).length || 1
  return {
    matched,
    bins: DIRS16.map((dir, i) => ({
      dir,
      dirCn: DIRS_CN[i],
      count: freqCount[i],
      freq: Math.round((freqCount[i] / totalGrid) * 1000) / 10, // %
      conc: concN[i] ? r1(concSum[i] / concN[i]) : null,
      n: concN[i],
    })),
  }
}

/** 风速 < 2 m/s 的静稳占比，是个很好讲的结论指标 */
export function calmShare(wind) {
  if (!wind || !wind.length) return null
  const calm = wind.filter((w) => w.speed_ms < 2).length
  return Math.round((calm / wind.length) * 1000) / 10
}

/* ---------------- AQI 结构 ---------------- */

/** 首要污染物构成（只统计 AQI>50 的站点，否则"优"没有首要污染物） */
export function primaryShare(rows) {
  const cnt = {}
  let valid = 0
  for (const r of rows || []) {
    const { aqi, primary } = aqiOf(r)
    if (aqi == null) continue
    valid++
    if (primary) cnt[primary] = (cnt[primary] || 0) + 1
  }
  return {
    total: valid,
    items: Object.keys(cnt)
      .map((k) => ({ key: k, name: k.toUpperCase().replace('PM25', 'PM2.5'), value: cnt[k] }))
      .sort((a, b) => b.value - a.value),
  }
}

/** AQI 等级分布 */
export function levelShare(rows) {
  const cnt = new Array(6).fill(0)
  let valid = 0
  for (const r of rows || []) {
    const { aqi } = aqiOf(r)
    if (aqi == null) continue
    valid++
    let idx = 5
    for (let i = 0; i < 6; i++) {
      if (aqi <= [50, 100, 150, 200, 300, 500][i]) {
        idx = i
        break
      }
    }
    cnt[idx]++
  }
  return { total: valid, counts: cnt }
}

/** 六项污染物两两相关，供热力图 */
export function corrMatrix(rows, keys = ['pm25', 'pm10', 'so2', 'no2', 'o3', 'co']) {
  const m = keys.map((a) =>
    keys.map((b) => {
      if (a === b) return 1
      return pearson(
        (rows || []).map((r) => r[a]),
        (rows || []).map((r) => r[b]),
      )
    }),
  )
  return { keys, matrix: m }
}

/** 站点浓度 vs 所在格点风速，供散点图 */
export function windScatter(wind, rows, pollutant = 'pm25') {
  const pts = []
  for (const r of rows || []) {
    const v = r[pollutant]
    if (v == null) continue
    const w = nearestWind(wind, r.lon, r.lat)
    if (!w || w.speed_ms == null) continue
    pts.push([w.speed_ms, v, r.station_name || '', shortCity(r.city)])
  }
  return pts
}
