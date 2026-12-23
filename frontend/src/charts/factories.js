// src/charts/factories.js
// 六个图表工厂：每个只负责"把聚合结果画出来"，不取数、不管布局
// 返回 { render(data), chart, resize(), dispose() }
import * as echarts from 'echarts/core'
import {
  LineChart,
  BarChart,
  ScatterChart,
  HeatmapChart,
  PieChart,
} from 'echarts/charts'
import {
  GridComponent,
  TooltipComponent,
  LegendComponent,
  VisualMapComponent,
  PolarComponent,
  MarkLineComponent,
  GraphicComponent,
} from 'echarts/components'
import { LabelLayout } from 'echarts/features'
import { CanvasRenderer } from 'echarts/renderers'

import { iaqi } from '../aqi'
import {
  P,
  SERIES_COLOR,
  LEVEL_COLOR,
  LEVEL_NAME,
  axis,
  tooltipBase,
  legendBase,
  rampColor,
  levelColor,
} from './theme'

echarts.use([
  LineChart, BarChart, ScatterChart, HeatmapChart, PieChart,
  GridComponent, TooltipComponent, LegendComponent, VisualMapComponent,
  PolarComponent, MarkLineComponent, GraphicComponent, LabelLayout,
  CanvasRenderer,
])

const LABEL = {
  pm25: 'PM2.5', pm10: 'PM10', so2: 'SO₂', no2: 'NO₂', o3: 'O₃', co: 'CO',
}
const UNIT = {
  pm25: 'µg/m³', pm10: 'µg/m³', so2: 'µg/m³', no2: 'µg/m³', o3: 'µg/m³', co: 'mg/m³',
}

function mount(el) {
  const chart = echarts.init(el, null, { renderer: 'canvas' })
  return {
    chart,
    resize: () => chart.resize(),
    dispose: () => chart.dispose(),
    set: (option) => chart.setOption(option, true),
  }
}

/* ==================================================================
   1. 日内节律：24 小时 × 六项污染物，CO 走右轴
   ================================================================== */
export function createDiurnal(el) {
  const c = mount(el)
  const keys = ['pm25', 'pm10', 'o3', 'no2', 'so2', 'co']

  return {
    ...c,
    render(series) {
      const empty = !series || !series.length || !series.some((s) => s.pm25 != null)
      if (empty) {
        c.set({
          graphic: {
            type: 'text', left: 'center', top: 'middle',
            style: { text: '该日无逐小时数据', fill: P.faint, fontSize: 11 },
          },
        })
        return
      }

      const hours = series.map((s) => `${s.hour}时`)
      const line = (key, extra = {}) => ({
        name: LABEL[key],
        type: 'line',
        smooth: true,
        symbol: 'none',
        yAxisIndex: key === 'co' ? 1 : 0,
        data: series.map((s) => s[key]),
        lineStyle: { width: key === 'pm25' ? 2.2 : 1.4, color: SERIES_COLOR[key] },
        emphasis: { focus: 'series' },
        ...extra,
      })

      c.set({
        grid: { left: 40, right: 44, top: 30, bottom: 22 },
        tooltip: {
          ...tooltipBase,
          trigger: 'axis',
          axisPointer: { type: 'line', lineStyle: { color: P.line, type: 'dashed' } },
          formatter: (ps) => {
            const head = `<div style="color:${P.sub};margin-bottom:4px">${ps[0].axisValue}</div>`
            const body = ps
              .filter((p) => p.value != null)
              .map(
                (p) =>
                  `<div style="display:flex;gap:14px;line-height:1.7">
                     ${p.marker}<span>${p.seriesName}</span>
                     <b style="margin-left:auto">${p.value}</b>
                   </div>`,
              )
              .join('')
            return head + body
          },
        },
        legend: { ...legendBase, top: 0, left: 0 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: hours,
          ...axis,
          axisLabel: { ...axis.axisLabel, interval: 2 },
        },
        yAxis: [
          {
            type: 'value',
            name: 'µg/m³',
            nameTextStyle: { color: P.faint, fontSize: 9 },
            ...axis,
          },
          {
            type: 'value',
            name: 'mg/m³',
            nameTextStyle: { color: P.faint, fontSize: 9 },
            ...axis,
            splitLine: { show: false },
          },
        ],
        series: [
          line('pm25', {
            areaStyle: {
              color: {
                type: 'linear',
                x: 0, y: 0, x2: 0, y2: 1,
                colorStops: [
                  { offset: 0, color: 'rgba(255,107,94,0.22)' },
                  { offset: 1, color: 'rgba(255,107,94,0)' },
                ],
              },
            },
          }),
          line('pm10'),
          line('o3'),
          line('no2'),
          line('so2'),
          line('co', { lineStyle: { width: 1.3, color: SERIES_COLOR.co, type: 'dashed' } }),
        ],
      })
    },
  }
}

/* ==================================================================
   2. 城市对比：13 市横向条，颜色 = AQI 等级
   ================================================================== */
export function createRank(el) {
  const c = mount(el)

  return {
    ...c,
    render(cities, pollutant = 'pm25') {
      if (!cities || !cities.length) {
        c.chart.clear()
        return
      }
      // ECharts 类目轴自下而上，反转后最差的城市落在顶部
      const list = [...cities].reverse()
      const unit = UNIT[pollutant]

      c.set({
        grid: { left: 46, right: 58, top: 8, bottom: 20 },
        tooltip: {
          ...tooltipBase,
          formatter: (p) => {
            const d = list[p.dataIndex]
            return `<b>${d.city}</b>
              <div style="color:${P.sub};margin:2px 0 5px">${d.n} 个站 · 首要 ${LABEL[d.primary] || '—'}</div>
              <div style="display:flex;gap:16px"><span>均值</span><b style="margin-left:auto">${d.mean ?? '--'} ${unit}</b></div>
              <div style="display:flex;gap:16px"><span>最高</span><b style="margin-left:auto">${d.max ?? '--'} ${unit}</b></div>
              <div style="display:flex;gap:16px"><span>超标站</span><b style="margin-left:auto;color:${d.over ? LEVEL_COLOR[3] : P.text}">${d.over}</b></div>`
          },
        },
        xAxis: { type: 'value', ...axis, axisLabel: { ...axis.axisLabel, formatter: (v) => v } },
        yAxis: {
          type: 'category',
          data: list.map((d) => d.city),
          ...axis,
          axisLabel: { color: P.text, fontSize: 10.5 },
        },
        series: [
          {
            type: 'bar',
            barWidth: '58%',
            data: list.map((d) => ({
              value: d.mean,
              itemStyle: { color: levelColor(d.aqi), borderRadius: [0, 3, 3, 0], opacity: 0.9 },
            })),
            showBackground: true,
            backgroundStyle: { color: '#171b21', borderRadius: [0, 3, 3, 0] },
            label: {
              show: true,
              position: 'right',
              distance: 6,
              color: P.sub,
              fontSize: 9.5,
              formatter: (p) => (p.value == null ? '' : `${p.value}`),
            },
          },
        ],
      })
    },
  }
}

/* ==================================================================
   3. 风玫瑰：柱高 = 风向频率，柱色 = 该风向平均浓度（按 IAQI 上色）
   ================================================================== */
export function createWindRose(el) {
  const c = mount(el)

  return {
    ...c,
    render(rose, pollutant = 'pm25') {
      const bins = rose?.bins || []
      if (!bins.length) {
        c.chart.clear()
        return
      }
      const maxFreq = Math.max(...bins.map((b) => b.freq), 1)

      c.set({
        tooltip: {
          ...tooltipBase,
          formatter: (p) => {
            const b = bins[p.dataIndex]
            return `<b>${b.dirCn}风</b>
              <div style="color:${P.sub};margin:2px 0 5px">出现频率 ${b.freq}%</div>
              <div style="display:flex;gap:16px"><span>平均 ${LABEL[pollutant]}</span>
              <b style="margin-left:auto">${b.conc ?? '--'} ${UNIT[pollutant]}</b></div>
              <div style="display:flex;gap:16px"><span>匹配站点</span>
              <b style="margin-left:auto">${b.n}</b></div>`
          },
        },
        polar: { center: ['50%', '52%'], radius: ['14%', '76%'] },
        angleAxis: {
          type: 'category',
          data: bins.map((b) => b.dir),
          startAngle: 90,
          boundaryGap: true,
          axisLabel: { color: P.sub, fontSize: 8.5 },
          axisTick: { show: false },
          axisLine: { lineStyle: { color: P.line } },
          splitLine: { lineStyle: { color: P.lineSoft } },
        },
        radiusAxis: {
          max: Math.ceil(maxFreq / 5) * 5 || 10,
          axisLine: { show: false },
          axisTick: { show: false },
          axisLabel: { show: false },
          splitLine: { lineStyle: { color: P.lineSoft } },
        },
        series: [
          {
            type: 'bar',
            coordinateSystem: 'polar',
            barWidth: '68%',
            data: bins.map((b) => {
              const a = b.conc == null ? null : iaqi(pollutant, b.conc, 'hourly')
              return {
                value: b.freq,
                itemStyle: { color: a == null ? P.faint : rampColor(a), opacity: 0.92 },
              }
            }),
          },
        ],
      })
    },
  }
}

/* ==================================================================
   4. 风速 – 浓度散点：静稳阈值线 + 最小二乘拟合
   ================================================================== */
export function createScatter(el) {
  const c = mount(el)

  return {
    ...c,
    render(points, reg, pollutant = 'pm25', calm = null) {
      if (!points || !points.length) {
        c.chart.clear()
        return
      }
      const unit = UNIT[pollutant]
      const xs = points.map((p) => p[0])
      const xMax = Math.max(...xs, 4)

      const fit = reg && isFinite(reg.k)
        ? [[0, reg.b], [Math.ceil(xMax), reg.k * Math.ceil(xMax) + reg.b]]
        : []

      c.set({
        grid: { left: 40, right: 14, top: 16, bottom: 28 },
        tooltip: {
          ...tooltipBase,
          formatter: (p) => {
            if (p.seriesName === '拟合') return ''
            return `<b>${p.value[2] || '测站'}</b>
              <div style="color:${P.sub};margin:2px 0 4px">${p.value[3]}</div>
              <div style="display:flex;gap:16px"><span>风速</span>
              <b style="margin-left:auto">${p.value[0]} m/s</b></div>
              <div style="display:flex;gap:16px"><span>${LABEL[pollutant]}</span>
              <b style="margin-left:auto">${p.value[1]} ${unit}</b></div>`
          },
        },
        xAxis: {
          type: 'value',
          name: 'm/s',
          nameTextStyle: { color: P.faint, fontSize: 9 },
          min: 0,
          max: Math.ceil(xMax * 1.1),
          ...axis,
        },
        yAxis: {
          type: 'value',
          name: unit,
          nameTextStyle: { color: P.faint, fontSize: 9 },
          ...axis,
        },
        series: [
          {
            name: '测站',
            type: 'scatter',
            data: points.map((p) => ({
              value: p,
              itemStyle: {
                color: rampColor(iaqi(pollutant, p[1], 'hourly')),
                opacity: 0.6,
                borderColor: 'rgba(0,0,0,0.35)',
                borderWidth: 0.4,
              },
            })),
            symbolSize: 5.5,
          },
          {
            name: '拟合',
            type: 'line',
            data: fit,
            showSymbol: false,
            silent: true,
            lineStyle: { width: 1.4, color: P.gold, type: 'dashed', opacity: 0.85 },
            markLine: {
              silent: true,
              symbol: 'none',
              label: {
                formatter: '静稳 2 m/s',
                fontSize: 9,
                color: P.faint,
                position: 'insideEndTop',
              },
              lineStyle: { color: '#8a7b52', width: 1, type: 'dotted' },
              data: [{ xAxis: 2 }],
            },
          },
        ],
        graphic: calm == null ? [] : [
          {
            type: 'text',
            right: 14,
            top: 14,
            style: {
              text: `静稳风占比 ${calm}%`,
              fill: P.faint,
              fontSize: 9.5,
            },
          },
        ],
      })
    },
  }
}

/* ==================================================================
   5. 污染物相关性矩阵
   ================================================================== */
export function createCorr(el) {
  const c = mount(el)

  return {
    ...c,
    render({ keys, matrix }) {
      const names = keys.map((k) => LABEL[k])
      const data = []
      matrix.forEach((row, i) =>
        row.forEach((v, j) => data.push([j, i, v == null ? '-' : v])),
      )

      c.set({
        grid: { left: 52, right: 12, top: 8, bottom: 40 },
        tooltip: {
          ...tooltipBase,
          formatter: (p) =>
            p.value[2] === '-'
              ? '样本不足'
              : `${names[p.value[1]]} × ${names[p.value[0]]}<br/>r = <b>${p.value[2]}</b>`,
        },
        xAxis: {
          type: 'category',
          data: names,
          ...axis,
          splitArea: { show: false },
          axisLabel: { color: P.sub, fontSize: 9.5 },
        },
        yAxis: {
          type: 'category',
          data: names,
          ...axis,
          splitArea: { show: false },
          axisLabel: { color: P.sub, fontSize: 9.5 },
        },
        visualMap: {
          min: -1,
          max: 1,
          orient: 'horizontal',
          left: 'center',
          bottom: 0,
          itemWidth: 10,
          itemHeight: 72,
          textStyle: { color: P.faint, fontSize: 8.5 },
          inRange: { color: ['#4d7fe0', '#1a1e24', '#e5534b'] },
        },
        series: [
          {
            type: 'heatmap',
            data,
            itemStyle: { borderRadius: 2 },
            label: {
              show: true,
              fontSize: 8.5,
              color: P.text,
              formatter: (p) => (p.value[2] === '-' || p.value[2] === 1 ? '' : p.value[2]),
            },
            emphasis: { itemStyle: { borderColor: P.gold, borderWidth: 1 } },
          },
        ],
      })
    },
  }
}

/* ==================================================================
   7. 可选：多日趋势（需要后端 /trend 接口，见 README）
      在 index.js 的 CARDS 里加一行即可启用
   ================================================================== */
export function createTrend(el) {
  const c = mount(el)
  const keys = ['pm25', 'pm10', 'o3']

  return {
    ...c,
    render(daily) {
      if (!daily || !daily.length) {
        c.set({
          graphic: {
            type: 'text', left: 'center', top: 'middle',
            style: { text: '需后端 /trend 接口', fill: P.faint, fontSize: 11 },
          },
        })
        return
      }
      const dates = daily.map((d) => String(d.obs_date).slice(5))

      c.set({
        grid: { left: 40, right: 14, top: 26, bottom: 24 },
        tooltip: { ...tooltipBase, trigger: 'axis' },
        legend: { ...legendBase, top: 0, left: 0 },
        xAxis: {
          type: 'category',
          boundaryGap: false,
          data: dates,
          ...axis,
          axisLabel: { ...axis.axisLabel, interval: Math.ceil(dates.length / 6) },
        },
        yAxis: { type: 'value', name: 'µg/m³', nameTextStyle: { color: P.faint, fontSize: 9 }, ...axis },
        series: keys.map((k) => ({
          name: LABEL[k],
          type: 'line',
          smooth: true,
          symbol: 'none',
          data: daily.map((d) => d[k]),
          lineStyle: { width: k === 'pm25' ? 2 : 1.3, color: SERIES_COLOR[k] },
          areaStyle:
            k === 'pm25'
              ? {
                  color: {
                    type: 'linear',
                    x: 0, y: 0, x2: 0, y2: 1,
                    colorStops: [
                      { offset: 0, color: 'rgba(255,107,94,0.18)' },
                      { offset: 1, color: 'rgba(255,107,94,0)' },
                    ],
                  },
                }
              : undefined,
        })),
      })
    },
  }
}

/* ==================================================================
   6. 结构环：外环首要污染物，内环 AQI 等级
   ================================================================== */
export function createDonut(el) {
  const c = mount(el)
  const PRIM_COLOR = {
    'PM2.5': SERIES_COLOR.pm25,
    'PM10': SERIES_COLOR.pm10,
    'O3': SERIES_COLOR.o3,
    'NO2': SERIES_COLOR.no2,
    'SO2': SERIES_COLOR.so2,
    'CO': SERIES_COLOR.co,
  }

  return {
    ...c,
    render({ primary, levels }) {
      const outer = (primary?.items || []).map((d) => ({
        name: d.name,
        value: d.value,
        itemStyle: { color: PRIM_COLOR[d.name] || P.faint },
      }))
      const inner = (levels?.counts || [])
        .map((v, i) => ({ name: LEVEL_NAME[i], value: v, itemStyle: { color: LEVEL_COLOR[i] } }))
        .filter((d) => d.value > 0)

      if (!outer.length && !inner.length) {
        c.chart.clear()
        return
      }

      c.set({
        tooltip: {
          ...tooltipBase,
          formatter: (p) =>
            `${p.seriesName}<br/><b>${p.name}</b> ${p.value} 站 · ${p.percent}%`,
        },
        series: [
          {
            name: '首要污染物',
            type: 'pie',
            radius: ['54%', '76%'],
            center: ['50%', '52%'],
            avoidLabelOverlap: true,
            padAngle: 1.2,
            itemStyle: { borderColor: P.panel, borderWidth: 1.5, borderRadius: 2 },
            label: {
              color: P.sub,
              fontSize: 9.5,
              formatter: '{b} {d}%',
            },
            labelLine: { length: 8, length2: 8, lineStyle: { color: P.line } },
            data: outer,
          },
          {
            name: 'AQI 等级',
            type: 'pie',
            radius: ['36%', '48%'],
            center: ['50%', '52%'],
            padAngle: 1,
            itemStyle: { borderColor: P.panel, borderWidth: 1, borderRadius: 2 },
            label: { show: false },
            labelLine: { show: false },
            silent: false,
            data: inner,
          },
        ],
      })
    },
  }
}
