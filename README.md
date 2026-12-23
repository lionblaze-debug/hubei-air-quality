# 湖北省空气质量智能可视化平台

<p align="center">
  <img src="docs/social-preview.png" alt="湖北省空气质量智能可视化平台" width="960" />
</p>

基于 **Vue 3 + Leaflet + ECharts + FastAPI + PostgreSQL + DeepSeek** 的 WebGIS 可视化与智能分析平台。整合湖北省 13 个市州百余国测站两年逐小时空气质量数据、格点风场与污染源点位，提供多图层地图回看、时空统计图表和基于工具调用的智能问答。

## 功能特性

- **多图层地图**：行政区划、测站、污染源、污染热力图、风场五层可独立开关
- **空间插值**：污染浓度 IDW 反距离加权（`w = 1/d²`），风场最近四格点双线性插值
- **时空交互**：6 项污染物切换 + 单日 24 小时时间轴拖动；历史回看与实时数据切换
- **统计图表**：4 类 ECharts 统计图，按「平均 / 单日 × 时间 / 空间」组成 2×2 分析矩阵
- **智能问答**：DeepSeek 工具调用（7 个只读数据库工具）+ SSE 流式输出 + Markdown 渲染

## 技术栈

| 层 | 技术 |
|---|---|
| 前端 | Vue 3、Vite、Leaflet、ECharts、原生 fetch |
| 后端 | FastAPI、Pydantic、psycopg、OpenAI SDK、StreamingResponse |
| 数据库 | PostgreSQL（时间字段 BRIN 索引） |
| 智能体 | DeepSeek（`deepseek-flash`），Function Calling + SSE |
| 数据源 | quotsoft 历史空气数据、中国环境监测总站实时数据、Open-Meteo 风场、阿里 DataV 行政区划 |

## 团队成员与分工

> 四人小组，每人负责独立模块。以下标注对应本仓库代码位置。

| 成员 | 职责 | 主要代码位置 |
|---|---|---|
| A | 前端地图可视化：图层、IDW / 双线性插值、时间轴拖动 | `frontend/src/layers/`、`frontend/src/components/MapView.vue` |
| **B（本仓库所有者 / 本人）** | **前端交互与统计图表：ECharts 图表设计实现、统计口径、图表-地图状态联动、时空规律分析** | **`frontend/src/charts/`、`frontend/src/aqi.js`、`frontend/src/store.js`、`frontend/src/api.js`** |
| C | 后端数据与 API：数据采集清洗、数据库设计、REST 路由、实时查询 | `server/database.py`、`server/router.py`、`server/standardization.py` |
| D | 算法实现与系统联调 | 插值与综合污染算法模块 |

### B 负责的部分（详细说明）

| 模块 | 实现内容 |
|---|---|
| `frontend/src/charts/factories.js` | 6 个图表工厂 + 1 个可选趋势图：日内节律、城市对比、风玫瑰、风速–浓度散点、污染物相关矩阵、污染结构双环 |
| `frontend/src/charts/stats.js` | 纯计算层：城市聚合、Pearson 相关、最小二乘回归、风向 16 扇区分箱、站点-风场格点最近邻匹配 |
| `frontend/src/charts/theme.js` | 深色主题色板、六项污染物固定色、按 IAQI 插值的连续色带（复用 `aqi.js` 的国标等级） |
| `frontend/src/charts/index.js` | 图表面板编排：卡片布局、取数与缓存、ResizeObserver、图表-地图事件联动 |
| `frontend/src/aqi.js` | HJ 633-2012 AQI / IAQI 计算，小时与日均两套断点，与地图测站卡片同源 |
| `frontend/src/store.js` | 全局响应式状态：`activePollution` / `activeWind` 单一数据源，保证图表与地图时间同步 |
| `frontend/src/api.js` | 统一后端访问层与并发受限批量请求 |

**设计要点**：一次请求扇出多图（同一批站点数据供 5 张图复用）；历史日期预取 24 小时快照并缓存，时间轴拖动零请求；AQI 与色板与地图保持一致，避免口径分裂。

## 目录结构

```
.
├── server/                  # FastAPI 后端
│   ├── app.py               # 应用入口、CORS、GZip、异常规范
│   ├── router.py            # REST 路由 + 实时查询
│   ├── database.py          # PostgreSQL 访问层
│   ├── standardization.py   # Pydantic 请求/响应模型
│   └── chat.py              # DeepSeek 智能体（工具调用 + SSE）
└── frontend/                 # Vue3 前端
    └── src/
        ├── api.js / store.js / aqi.js
        ├── components/      # MapView / SidePanel / TimeBar
        ├── layers/          # heatLayer / windLayer / stationLayer / sourceLayer
        └── charts/          # ★ B 负责：ECharts 统计图表模块
```

## 快速启动

### 1. 配置环境变量

```bash
# Windows PowerShell
$env:DEEPSEEK_API_KEY = "你的 DeepSeek Key"
$env:PG_PASSWORD = "你的数据库密码"
# 可选：PG_HOST / PG_PORT / PG_DB / PG_USER
```

> 本项目不提交任何密钥，请勿将 `.env` 加入版本控制。

### 2. 启动后端

```bash
pip install fastapi uvicorn psycopg pydantic openai requests
uvicorn server.app:app --reload --port 8000
```

### 3. 启动前端

```bash
cd frontend
pnpm install
pnpm dev
```

Vite 将 `/api` 代理到 `http://127.0.0.1:8000`，前端无需硬编码后端地址。

## 主要接口

| 接口 | 说明 |
|---|---|
| `GET /region?layer=city` | 行政区划 GeoJSON |
| `GET /pollution?date=&hour=` | 指定日期/整点的六项污染物站点值 |
| `GET /wind?date=&hour=` | 指定日期/整点的格点风场（含计算后的风速风向） |
| `GET /source` | 重点污染源点位 |
| `GET /current/pollution`、`/current/wind` | 实时空气质量和实时风场 |
| `POST /chat` | SSE 流式智能体对话 |

统一响应格式：`{"info": {"code": 200, "msg": "ok"}, "data": [...]}`
