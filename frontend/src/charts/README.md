# ECharts 图表面板 · 接入说明

> **Owner：B（前端交互与统计图表）** — 本目录全部代码由 B 负责设计与实现。


给「湖北省空气污染可视化」前端（Vue3 + Vite + Leaflet）加一组分析图表，**不改动现有页面结构**，按需挂到任意容器上。

---

## 1. 文件放哪

```
frontend/src/charts/
  theme.js       深色主题、六项污染物配色、AQI 色带（复用 aqi.js 的 LEVELS）
  stats.js       纯计算：城市聚合、风玫瑰、相关性、线性回归（无 DOM、无网络，可单测）
  factories.js   六个（+1 个可选）图表工厂，只负责 setOption
  index.js       createDashboard：排卡片 + 取数 + 调工厂
```

`stats.js` 里 `import { computeAQI } from '../aqi'`，所以 **charts 目录必须和 aqi.js 同级**（放在 `src/charts/`）。

## 2. 装依赖

```bash
pnpm add echarts@^5.5.1
```

`factories.js` 用的是按需引入（`echarts/core` + 只注册用到的图表和组件），打包后比全量引入小一半。
如果按需引入报 `xxx is not a function`，把 `import * as echarts from 'echarts/core'` 换成 `import * as echarts from 'echarts'` 即可，其余不用改。

## 3. 挂上去（最小改动）

新建 `src/components/AnalysisDock.vue`：

```vue
<template>
  <div ref="el" class="dock"></div>
</template>

<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { createDashboard } from '../charts'
import { activePollution, activeWind, state } from '../store'

const el = ref(null)
let dash = null

// rows/wind 直接从 store 拿 → 不额外发请求
const ctx = () => ({
  date: state.date,
  hour: state.hour - 1, // store 里是 1..24，接口要 0..23
  isToday: state.isToday,
  rows: activePollution.value,
  wind: activeWind.value,
  // 历史日期时 store 里已经有 24 小时数据，直接复用，日内图零请求
  hourlyRows: state.isToday ? undefined : state.pollutionByHour,
})

onMounted(async () => {
  dash = createDashboard(el.value, {
    onCityClick: (city) => console.log('联动地图：', city),
  })
  await dash.refresh(ctx())
})

watch([activePollution, activeWind], () => dash?.refresh(ctx()))
watch(() => state.pollutant, (p) => dash?.setPollutant(p))

onBeforeUnmount(() => dash?.dispose())
</script>

<style scoped>
.dock { padding: 0 18px 18px; }
</style>
```

然后 `App.vue` 里放一行：

```vue
<template>
  <div class="app-body">
    <MapView />
    <SidePanel />
  </div>
  <TimeBar />
</template>
```

地图已经占满高度，图表要么做成可折叠抽屉，要么单独开一个「分析」视图。**推荐**：在 `SidePanel` 顶部加一个 tab，切到「分析」时把 `AnalysisDock` 盖在地图上方，或做成底部抽屉——三列布局需要至少 1100px 宽，侧栏 268px 放不下。

### 单独用某一张图

```js
import { createRank } from './charts/factories'
import { cityAgg } from './charts/stats'

const rank = createRank(el)
rank.render(cityAgg(rows, 'pm25'), 'pm25')
```

---

## 4. 六张图分别回答什么问题

| 卡片 | 图型 | 结论 | 数据来源 / 请求量 |
|---|---|---|---|
| **日内节律** | 折线（CO 走右轴） | 早 7–9、晚 19–21 双峰＝车流＋边界层塌陷；O₃ 14–16 单峰，与其余五项反相 | store 已有 24h，**0 请求**；今天则取昨天整天（24 次并发 6） |
| **城市对比** | 横向条 + AQI 等级色 | 谁最脏、几个站超 75、首要污染物是什么 | `/pollution`，**1 请求** |
| **风玫瑰** | 极坐标柱 | 柱高＝风向频率，柱色＝该风向平均浓度；偏北风来向浓度高 = 传输通道 | `/wind` + `/pollution`，**2 请求** |
| **风速–浓度** | 散点 + 拟合 | 风速每 +1 m/s，PM2.5 降多少；2 m/s 以下离散度爆炸＝静稳阈值 | 同上，**0 额外请求** |
| **污染物相关** | 6×6 热力图 | PM2.5–PM10 强正相关（同源）；O₃ 与 NO₂/PM₂.₅ 负相关 | **0 额外请求** |
| **污染结构** | 双环（外环首要污染物，内环 AQI 等级） | 当天是 PM 型还是 O₃ 型污染，优良站占比 | **0 额外请求** |

关键设计：**同一批站点数据喂给 5 张图**，切时间轴时只多一次 `/pollution` + `/wind`。

细节说明：
- 站点与风场格点（0.5°）按经纬度最近邻匹配，经度乘 cos30°≈0.866 校正，超 60km 判为无效；
- 风玫瑰柱色不是原始浓度，而是换算成 IAQI 后上色，这样 PM2.5(75µg/m³) 和 CO(1.5mg/m³) 才能同色带比较；
- 相关系数自动剔除缺测对，样本 <3 返回 `-`。

---

## 5. 可以加进答辩的分析报告（都能用现有接口算）

**一、现状快报**
1. 全省污染态势一句话：最脏 3 市 + 超标站点数 + 主导污染物（`/pollution`）
2. 空间不均衡度：13 市浓度极差比（最脏/最净）、变异系数
3. 优良率与等级构成（结构环内圈）

**二、气象耦合（最有说服力）**
4. 分风向浓度对比：主导风向上风侧 vs 下风侧城市的浓度差 → 传输证据（`/wind` + `/pollution`）
5. 静稳日判定：风速 <2 m/s 的格点占比；静稳 / 非静稳两组的平均浓度对比
6. 风速–浓度弹性系数：拟合斜率 k，表述为「风速每增加 1 m/s，PM2.5 平均下降 |k| µg/m³」

**三、污染物协同**
7. 相关矩阵：PM2.5–PM10 同源、O₃ 反相
8. 比值诊断（不需要额外数据，纯四则运算）：
   - `PM2.5/PM10 < 0.5` → 扬尘/沙尘主导；`> 0.7` → 二次生成或燃煤
   - `NO₂/SO₂` 高 → 机动车主导；低 → 燃煤工业主导
   - `O₃/NO₂`（午后）高 → 光化学活跃
9. 首要污染物的时空分异：O₃ 型集中在夏季午后、PM 型集中在冬季夜间（用昨天 24h 数据即可演示）

**四、源与传输**
10. **源邻近性**：`/source` 每个源 20km 缓冲区内站点浓度 vs 全省均值，算「影响增量」——这是"源贡献计算"的轻量版，答辩很好讲（D 的高斯/反距离权重模型可以在这张图上对比验证）
11. 城市同步性：相邻城市浓度时序相关系数（需要 `/trend`，见第 6 节）

**五、时间演变**
12. 日内双峰 → 已做
13. 污染过程识别：AQI≥100 连续 ≥24h 记为一次过程，出「事件表 + 起止时间」

**暂缺、需要补数据的**：组分（SO₄²⁻/NO₃⁻）算 SOR/NOR、后向轨迹（需要 GDAS 气象场）、排放清单。这些不要硬做，答辩时说"数据受限"比编一个更安全。

---

## 6. 可选：让后端多一个接口（趋势图）

`server/database.py` 里 `get_pollution_range()` 已经写好了，只是没挂路由。加三行就能出趋势图（365 天只需要 1 个请求、365 行数据）：

```python
# server/router.py
@router.get('/trend')
def trend(city: str, start: str, end: str):
    """某城市逐日 PM2.5/PM10/O3 序列。?city=武汉&start=2025-01-01&end=2025-12-31"""
    try:
        return {"info": {"code": 200, "msg": "ok"},
                "data": db.get_pollution_range(city, start, end)}
    except Exception as e:
        return {"info": {"code": 400, "msg": str(e)}, "data": []}
```

`obs_date` 是 `date` 对象，没写 response_model 时 FastAPI 会自动转成 `"2025-01-01"`，前端直接 `String(d.obs_date).slice(5)`。

启用第 7 张图：`factories.js` 里已有 `createTrend`，在 `index.js` 的 `CARDS` 末尾加一行，并在 `paint()` 里补一段取数即可：

```js
// index.js
import { createTrend } from './factories'
{ key: 'trend', title: '逐日趋势', sub: 'PM2.5 / PM10 / O₃', make: createTrend },

// paint() 内
if (charts.trend) {
  const { getTrend } = opts   // 或自己 fetch('/api/trend?...')
  // charts.trend.render(daily)
}
```

---

## 7. 和 AI 大模型怎么配合

你的 `/chat` 已经是完整 agent（7 个 tool + SSE），图表刚好补它的短板：**AI 会算不会看，图会看不会说**。

三种接法，从轻到重：

1. **图表下方一句话解读**（最实用）
   把 `cityAgg()` 的结果塞进 prompt，问「用一句话指出当前污染特征，不超过 40 字」，SSE 流式显示在卡片底部。注意 `/chat` 入参是 `{"msg": "<history 数组的 JSON 字符串>"}`，前端要维护 history。

2. **AI 直接给结论，图表只做证据**
   用户问「武汉和襄阳哪个更脏、为什么」→ AI 调 `city_pollution_stats` / `query_wind` → 回答里带表格；旁边的城市对比图 + 风玫瑰就是这句话的图形证据。答辩时这样配合最自然。

3. **AI 产出图表配置**（不推荐）
   让模型吐 ECharts option 再渲染，容易出非法配置。有图表工厂就别走这条路。

另外 `_tool_query_wind` 里已经算了 `dominant_direction` 和 `sector_counts`——它和风玫瑰图是同一份统计，可以让 AI 的结论和图形严格对齐，这是加分项。

---

## 8. 几个坑

- **深色主题**：图表色板直接对齐 `style.css` 的 `--panel / --line / --muted / --accent`，别用 ECharts 默认白底，否则和地图两张皮。
- **AQI 口径**：图里全部用 `computeAQI(row, 'hourly')`（1h 断点），和地图测站卡片一致；用 24h 断点会出现「地图上是轻度、图上显示良」的矛盾。
- **风场只到 0.5°**：一个格点覆盖多个站点，所以风玫瑰的 `n` 会接近站点总数，不是"每格一个站"。
- **今天没有全天数据**：日内图在实时模式下自动切到昨天，副标题会写明日期，别让老师以为数据错了。
- **`hour` 的取值范围**：前端 store 用 1..24 表示 0..23 时，`getPollution(date, hour)` 传进去要减 1——你现在的 store 里 `pollutionByHour[state.hour - 1]` 已经处理了，图表拿到的 `rows` 是现成的，不用再管。
