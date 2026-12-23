// src/charts/index.js
// 图表面板：负责"排卡片 + 取数 + 调工厂"，对外只暴露 createDashboard
//
//   const dash = createDashboard(el, { onCityClick: (city) => {...} })
//   await dash.refresh({ date, hour, isToday })
//   dash.dispose()
//
// rows / wind 如果调用方已经有了（store 里），直接传进来可以零请求渲染：
//   dash.refresh({ date, hour, isToday, rows, wind, hourlyRows })
import { getPollution, getWind, getCurrentPollution, getCurrentWind, mapLimit } from '../api'
import {
  createDiurnal,
  createRank,
  createWindRose,
  createScatter,
  createCorr,
  createDonut,
} from './factories'
import {
  cityAgg,
  windRose,
  windScatter,
  calmShare,
  linreg,
  corrMatrix,
  primaryShare,
  levelShare,
  hourlySeries,
} from './stats'

const CSS_ID = 'aq-dash-style'
const CSS = `
.aq-dash{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px}
.aq-card{background:var(--panel,#101216);border:1px solid var(--line,#1e2228);border-radius:10px;
  padding:12px 14px 6px;min-width:0;overflow:hidden}
.aq-card-head{display:flex;align-items:center;gap:8px}
.aq-card-head::before{content:'';width:2px;height:12px;border-radius:2px;background:var(--accent,#d9b26a);opacity:.9}
.aq-card h4{margin:0;font-size:12.5px;font-weight:600;letter-spacing:.6px;color:var(--text,#e7e9ec)}
.aq-sub{margin:5px 0 4px;font-size:10px;letter-spacing:.4px;color:var(--muted,#7d8590)}
.aq-chart{width:100%;height:216px}
.aq-dash.is-loading{opacity:.55;transition:opacity .2s}
@media (max-width:1180px){.aq-dash{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:760px){.aq-dash{grid-template-columns:1fr}}
`

function injectCSS() {
  if (document.getElementById(CSS_ID)) return
  const s = document.createElement('style')
  s.id = CSS_ID
  s.textContent = CSS
  document.head.appendChild(s)
}

const CARDS = [
  { key: 'diurnal', title: '日内节律', sub: '24 小时 · 全省站点均值', make: createDiurnal },
  { key: 'rank', title: '城市对比', sub: '13 市 PM2.5 均值', make: createRank },
  { key: 'wind', title: '风玫瑰', sub: '风向频率 × 该风向平均浓度', make: createWindRose },
  { key: 'scatter', title: '风速 – 浓度', sub: '站点配对最近格点风速', make: createScatter },
  { key: 'corr', title: '污染物相关', sub: '当前时刻全部站点', make: createCorr },
  { key: 'donut', title: '污染结构', sub: '首要污染物 / AQI 等级', make: createDonut },
]

/** 历史日期的一次性 24 小时缓存，避免来回拖时间轴时反复打接口 */
const hourlyCache = new Map()

function build(el) {
  el.classList.add('aq-dash')
  const charts = {}
  const subs = {}

  for (const c of CARDS) {
    const card = document.createElement('section')
    card.className = 'aq-card'

    const head = document.createElement('div')
    head.className = 'aq-card-head'
    const h4 = document.createElement('h4')
    h4.textContent = c.title
    head.appendChild(h4)

    const sub = document.createElement('div')
    sub.className = 'aq-sub'
    sub.textContent = c.sub
    subs[c.key] = sub

    const box = document.createElement('div')
    box.className = 'aq-chart'

    card.appendChild(head)
    card.appendChild(sub)
    card.appendChild(box)
    el.appendChild(card)

    charts[c.key] = { ...c.make(box), el: box }
  }
  return { charts, subs }
}

/**
 * 创建图表面板
 * @param {HTMLElement} el 挂载容器
 * @param {{ onCityClick?: (city:string)=>void, pollutant?: string }} opts
 */
export function createDashboard(el, opts = {}) {
  injectCSS()
  const { charts, subs } = build(el)
  let pollutant = opts.pollutant || 'pm25'
  let disposed = false
  let last = null

  const ro = new ResizeObserver(() => {
    if (disposed) return
    for (const k in charts) charts[k].resize()
  })
  ro.observe(el)

  // 城市对比点击 → 回调 + 自定义事件（方便地图那边直接听）
  charts.rank.chart.on('click', (p) => {
    const city = p.name
    opts.onCityClick?.(city)
    el.dispatchEvent(new CustomEvent('aq:city', { detail: { city }, bubbles: true }))
  })

  /** 取某一天的 24 小时快照 */
  async function loadHourly(date) {
    if (hourlyCache.has(date)) return hourlyCache.get(date)
    const hours = Array.from({ length: 24 }, (_, i) => i)
    const snaps = await mapLimit(hours, 6, (h) => getPollution(date, h).catch(() => []))
    hourlyCache.set(date, snaps)
    return snaps
  }

  /** yyyy-mm-dd 往前推 n 天 */
  function shiftDate(date, n) {
    const d = new Date(`${date}T00:00:00`)
    d.setDate(d.getDate() + n)
    const p = (x) => String(x).padStart(2, '0')
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  }

  /**
   * 刷新全部图表：没传 rows/wind 就自己去接口取，传了就直接用（零请求）
   * @param {{date:string, hour?:number, isToday?:boolean, rows?:array, wind?:array, hourlyRows?:array}} ctx
   */
  async function refresh(ctx = {}) {
    const { date, isToday = false } = ctx
    // hour 约定 0..23（与后端一致）；传入 1..24 也兼容，避免把 24 传给接口触发 422
    const hour = ctx.hour == null ? undefined : ctx.hour > 23 ? ctx.hour - 1 : ctx.hour
    el.classList.add('is-loading')

    let rows = ctx.rows
    let wind = ctx.wind

    if (!rows || !wind) {
      const [r, w] = isToday
        ? await Promise.all([getCurrentPollution(), getCurrentWind()])
        : await Promise.all([getPollution(date, hour), getWind(date, hour)])
      rows = rows || r || []
      wind = wind || w || []
    }

    // 日内节律：今天用昨天整天做参考（当天还没观测完）
    const diurnalDate = isToday ? shiftDate(date, -1) : date
    let hourly = ctx.hourlyRows
    if (!hourly) {
      try {
        hourly = await loadHourly(diurnalDate)
      } catch {
        hourly = []
      }
    }

    last = { rows, wind, hourly, date, diurnalDate }
    paint()
    el.classList.remove('is-loading')
    return { rows, wind }
  }

  /** 只重画，不取数 */
  function paint() {
    if (!last) return
    const { rows, wind, hourly, diurnalDate } = last

    // 1) 日内节律
    charts.diurnal.render(hourlySeries(hourly || []))
    subs.diurnal.textContent = `${diurnalDate} · 24 小时 · 全省站点均值`

    // 2) 城市对比
    const cities = cityAgg(rows, pollutant)
    charts.rank.render(cities, pollutant)
    const over = cities.reduce((s, c) => s + c.over, 0)
    subs.rank.textContent = `${cities.length} 市 · ${over} 个站 PM2.5 超 75`

    // 3) 风玫瑰
    const rose = windRose(wind, rows, pollutant)
    charts.wind.render(rose, pollutant)
    const topDir = [...rose.bins].sort((a, b) => b.freq - a.freq)[0]
    subs.wind.textContent = topDir
      ? `主导 ${topDir.dirCn}风 ${topDir.freq}% · 柱色按 IAQI`
      : '无风场数据'

    // 4) 风速散点
    const pts = windScatter(wind, rows, pollutant)
    const reg = linreg(pts.map((p) => [p[0], p[1]]))
    const calm = calmShare(wind)
    charts.scatter.render(pts, reg, pollutant, calm)
    subs.scatter.textContent = reg
      ? `y = ${Math.round(reg.b)} ${reg.k < 0 ? '−' : '+'} ${Math.abs(reg.k).toFixed(1)}x · n=${pts.length}`
      : '配对样本不足'

    // 5) 相关性
    charts.corr.render(corrMatrix(rows))

    // 6) 结构环
    const primary = primaryShare(rows)
    const levels = levelShare(rows)
    charts.donut.render({ primary, levels })
    const good = levels.counts[0] + levels.counts[1]
    subs.donut.textContent = `${levels.total} 站 · 优良 ${good} 站（${
      levels.total ? Math.round((good / levels.total) * 100) : 0
    }%）`
  }

  /** 切换污染物口径后立即重画（不重新请求） */
  function setPollutant(p) {
    pollutant = p
    paint()
  }

  function dispose() {
    disposed = true
    ro.disconnect()
    for (const k in charts) charts[k].dispose()
    el.classList.remove('aq-dash', 'is-loading')
    el.innerHTML = ''
  }

  return { refresh, setPollutant, dispose, charts }
}
