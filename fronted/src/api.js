// 统一的后端访问层：全部走 /api（Vite 代理到 8000），前端不出现后端地址
const BASE = '/api'

// 调试用：记录请求次数与最近结果（可视化面板会读它）
if (typeof window !== 'undefined') {
  window.__api = { n: 0, last: '', res: '', err: '', t: 0 }
}

async function request(path, params = {}) {
  const dbg = typeof window !== 'undefined' ? window.__api : null
  if (dbg) {
    dbg.n++
    dbg.last = path
    dbg.t = Date.now()
  }
  try {
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') qs.set(k, v)
    }
    const url = `${BASE}${path}${qs.toString() ? '?' + qs : ''}`
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`${path} HTTP ${res.status}`)
    const json = await res.json()
    if (json.info && json.info.code !== 200) {
      throw new Error(json.info.msg || `${path} 查询失败`)
    }
    if (dbg) dbg.res = `${path}:${json.info?.code}`
    return json.data ?? []
  } catch (e) {
    if (dbg) dbg.err = `${path} ${e.message}`
    throw e
  }
}

export const getRegion = (layer) => request('/region', { layer })

// hour 传 undefined 时后端返回当日均值；这里始终传具体小时
export const getPollution = (date, hour) => request('/pollusion', { date, hour })
export const getWind = (date, hour) => request('/wind', { date, hour })

export const getSources = () => request('/source')
export const getCurrentPollution = () => request('/current/pollusion')
export const getCurrentWind = () => request('/current/wind')

// 并发受限的批量请求，避免一次打 24 个把后端压满
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const i = cursor++
      out[i] = await fn(items[i], i)
    }
  })
  await Promise.all(workers)
  return out
}
