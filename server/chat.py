
#大模型
import os
import json
from decimal import Decimal

import openai
from fastapi.responses import StreamingResponse
import math
import time

import psycopg
from fastapi import APIRouter, Depends
import server.standardization as std
import server.database as db
from server.router import current_pollution,current_wind

router = APIRouter()

MODEL = "deepseek-flash"
MAX_ROUNDS = 6          # 一次请求内最多几轮工具调用，防止死循环

SYSTEM_PROMPT = (
    "你是湖北省空气质量分析专家。你可以调用工具查询真实监测数据后再回答。\n"
    "规则：\n"
    "1. 涉及具体数值、城市、日期的问题，必须先调用工具，禁止凭空编造数据。\n"
    "2. 浓度单位：PM2.5/PM10/SO2/NO2/O3 为 µg/m³，CO 为 mg/m³。\n"
    "3. 回答要简洁简单，不要说废话和无用的客套语句，给出关键数字；可以用表格体现数据。\n"
    "4. 与空气质量无关的问题，简短回应并说明你能做什么。\n"
)

TOOL = [
    {
        "type": "function",
        "name": "list_regions",
        "description": "列出湖北省行政区划名称与编码（不含边界几何）。需要确认有哪些城市/县区时调用。",
        "parameters": {
            "type": "object",
            "properties": {
                "layer": {"type": "string", "enum": ["province", "city", "county"],
                          "description": "层级，默认 city"}
            },
            "required": []
        }
    },
    {
        "type": "function",
        "name": "query_pollution",
        "description": "查询某日期（可选某个整点）各监测站的六项污染物浓度。不传 hour 返回当日日均。可按城市过滤。",
        "parameters": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "日期 YYYY-MM-DD，范围 2024-12-03 ~ 2026-12-02"},
                "hour": {"type": "integer", "description": "0-23 的整点，不传则为日均"},
                "city": {"type": "string", "description": "城市名，如 武汉"}
            },
            "required": ["date"]
        }
    },
    {
        "type": "function",
        "name": "city_pollution_stats",
        "description": "查询某日 13 个地级市的污染统计（PM2.5 均值、最大值、超标站点数等）。城市间对比、找最脏城市时用。",
        "parameters": {
            "type": "object",
            "properties": {"date": {"type": "string", "description": "日期 YYYY-MM-DD"}},
            "required": ["date"]
        }
    },
    {
        "type": "function",
        "name": "pollution_trend",
        "description": "查询某城市某时间段的逐日 PM2.5/PM10/O3 序列，用于分析变化趋势与幅度。",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "城市名，如 武汉"},
                "start_date": {"type": "string", "description": "起始日期 YYYY-MM-DD"},
                "end_date": {"type": "string", "description": "结束日期 YYYY-MM-DD"}
            },
            "required": ["city", "start_date", "end_date"]
        }
    },
    {
        "type": "function",
        "name": "query_wind",
        "description": "查询某日期（可选整点）的风场统计：平均风速、最大风速、主导风向、各方位占比。",
        "parameters": {
            "type": "object",
            "properties": {
                "date": {"type": "string", "description": "日期 YYYY-MM-DD"},
                "hour": {"type": "integer", "description": "0-23，不传为矢量日均"}
            },
            "required": ["date"]
        }
    },
    {
        "type": "function",
        "name": "query_sources",
        "description": "查询重点污染源清单（钢厂、电厂、化工、园区、机场、港口等）。可按城市或类型过滤。",
        "parameters": {
            "type": "object",
            "properties": {
                "city": {"type": "string", "description": "城市名，如 武汉"},
                "type": {"type": "string", "description": "类型，如 电力、化工、钢铁冶金、工业园区、机场、港口"}
            },
            "required": []
        }
    },
    {
        "type": "function",
        "name": "current_pollution",
        "description": "获取当前实时空气质量（国家环境监测总站），返回各城市均值与污染最重的站点。用户问“现在/实时/当前”时用。",
        "parameters": {"type": "object", "properties": {}, "required": []}
    },
]


def _filter_city(rows, city):
    """城市名宽松匹配：传 武汉 或 武汉市 都能命中"""
    if not city:
        return rows
    key = city.replace("市", "")
    return [r for r in rows if key in r["city"]]


def _mean(vals):
    vals = [v for v in vals if v is not None]
    return round(sum(vals) / len(vals), 1) if vals else None


#工具：都只返回裁剪后的摘要，避免把全量数据灌进上下文

def _tool_list_regions(layer="city"):
    rows = db.get_region(layer)
    return {"count": len(rows), "regions": [{"adcode": r["adcode"], "name": r["name"]} for r in rows]}

def _tool_query_pollution(date, hour=None, city=None):
    rows = _filter_city(db.get_pollution(date, hour), city)
    return {
        "date": date, "hour": hour, "count": len(rows),
        "unit": {"pm25": "µg/m³", "pm10": "µg/m³", "so2": "µg/m³",
                 "no2": "µg/m³", "o3": "µg/m³", "co": "mg/m³"},
        "stations": [{"station": r["station_name"], "city": r["city"],
                      "pm25": r["pm25"], "pm10": r["pm10"], "so2": r["so2"],
                      "no2": r["no2"], "o3": r["o3"], "co": r["co"]} for r in rows],
    }

def _city_stats(rows):
    groups = {}
    for r in rows:
        groups.setdefault(r["city"], []).append(r)
    out = []
    for city, rs in groups.items():
        pm25 = [r["pm25"] for r in rs if r["pm25"] is not None]
        out.append({
            "city": city,
            "n_station": len(rs),
            "pm25_mean": _mean(pm25),
            "pm25_max": max(pm25) if pm25 else None,
            "pm25_over75": sum(1 for v in pm25 if v > 75),   # 国标二级日均限值
            "pm10_mean": _mean([r["pm10"] for r in rs]),
            "o3_mean": _mean([r["o3"] for r in rs]),
        })
    out.sort(key=lambda x: (x["pm25_mean"] is None, -(x["pm25_mean"] or 0)))
    return out

def _tool_city_stats(date):
    return {"date": date, "cities": _city_stats(db.get_pollution(date))}

def _tool_pollution_trend(city, start_date, end_date):
    rows = db.get_pollution_range(city, start_date, end_date)
    return {"city": city, "start": start_date, "end": end_date,
            "n_days": len(rows), "daily": rows}

WIND_LABELS = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"]

def _tool_query_wind(date, hour=None):
    rows = db.get_wind(date, hour)
    if not rows:
        return {"date": date, "hour": hour, "count": 0}
    speeds = [r["speed_ms"] for r in rows]
    sectors = [0] * 8
    for r in rows:
        sectors[int((r["direction_deg"] + 22.5) % 360 // 45)] += 1
    top = max(range(8), key=lambda i: sectors[i])
    return {
        "date": date, "hour": hour, "count": len(rows),
        "speed_mean_ms": round(sum(speeds) / len(speeds), 2),
        "speed_max_ms": round(max(speeds), 2),
        "dominant_direction": WIND_LABELS[top],
        "direction_note": "风向为气象来向，表示风从该方向吹来",
        "sector_counts": {WIND_LABELS[i]: sectors[i] for i in range(8)},
    }

def _tool_query_sources(city=None, type=None):
    rows = _filter_city(db.get_source(), city)
    if type:
        rows = [r for r in rows if type in r["type"]]
    return {"count": len(rows),
            "sources": [{"name": r["name"], "type": r["type"], "city": r["city"],
                         "lon": r["lon"], "lat": r["lat"]} for r in rows]}

def _tool_current_pollution():
    resp = current_pollution()
    rows = [r.model_dump() for r in resp["data"]]
    worst = sorted([r for r in rows if r["pm25"] is not None],
                   key=lambda r: -r["pm25"])[:5]
    return {"count": len(rows), "cities": _city_stats(rows),
            "worst_stations": [{"station": r["station_name"], "city": r["city"],
                                "pm25": r["pm25"], "pm10": r["pm10"]} for r in worst]}

ToolName = {
    "list_regions": _tool_list_regions,
    "query_pollution": _tool_query_pollution,
    "city_pollution_stats": _tool_city_stats,
    "pollution_trend": _tool_pollution_trend,
    "query_wind": _tool_query_wind,
    "query_sources": _tool_query_sources,
    "current_pollution": _tool_current_pollution,
}

client = openai.OpenAI(
    base_url="https://api.deepseek.com",
    api_key=os.getenv("DEEPSEEK_API_KEY", ""),
)


def _json_default(o):
    """psycopg 的 NUMERIC 会变成 Decimal，SDK 返回的项是 pydantic 对象"""
    if isinstance(o, Decimal):
        return float(o)
    if hasattr(o, "model_dump"):
        return o.model_dump()
    return str(o)


def _json(o) -> str:
    return json.dumps(o, ensure_ascii=False, default=_json_default)


def sse(data: str, event: str) -> str:
    """SSE 帧：event 在前，data 可以多行"""
    body = "".join(f"data: {line}\n" for line in data.split("\n"))
    return f"event: {event}\n{body}\n"


def agent_stream(history: list):
    for _ in range(MAX_ROUNDS):
        calls = []
        try:
            stream = client.responses.create(
                stream=True,
                input=history,
                model=MODEL,
                instructions=SYSTEM_PROMPT,
                tools=TOOL,
            )
            for ev in stream:
                if ev.type == "response.output_text.delta":
                    yield sse(_json({"content": ev.delta}), "message")
                elif ev.type == "response.output_item.done" \
                        and getattr(ev.item, "type", None) == "function_call":
                    calls.append(ev.item)
                elif ev.type == "response.completed":
                    history.extend(ev.response.output)      # 会话历史累积
        except Exception as e:
            yield sse(_json({"msg": f"模型调用失败: {e}"}), "error")
            return

        if not calls:                    # 没有工具调用即这轮就是最终回答
            break

        for fc in calls:
            fn = ToolName.get(fc.name)
            if fn is None:
                out = {"error": f"工具 {fc.name} 不存在"}
            else:
                try:
                    out = fn(**json.loads(fc.arguments or "{}"))
                except Exception as e:
                    out = {"error": f"{type(e).__name__}: {e}"}
            yield sse(_json({"tool": fc.name, "arguments": fc.arguments}), "tool")
            history.append({
                "type": "function_call_output",
                "call_id": fc.call_id,
                "output": _json(out),
            })

    yield sse(_json(history), "done")     # 把最新会话列表交还前端保存


@router.post('/chat')
def chat(msg: std.chat_recieve):
    err = None
    try:
        history = json.loads(msg.msg)
        if not isinstance(history, list):
            err = "msg 必须是会话列表的 JSON 数组"
    except Exception as e:
        err = f"参数错误: {e}"

    if err is not None:
        def bad():
            yield sse(_json({"msg": err}), "error")
        return StreamingResponse(bad(), media_type="text/event-stream")

    return StreamingResponse(
        agent_stream(history),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )