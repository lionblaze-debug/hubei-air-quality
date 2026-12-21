import math
import time

import psycopg
from fastapi import APIRouter, Depends
import server.standardization as std
import server.database as db

router = APIRouter()


@router.get('/region', response_model=std.region_response)
def region(rec: std.region_receive = Depends(std.region_receive)):
    """湖北行政区划。?layer=city取地级市"""
    try:
        return std.region_response(info=std.inf(code=200, msg="ok"),
                                   data=db.get_region(rec.layer))
    except Exception as e:
        return std.region_response(info=std.inf(code=400, msg=str(e)))


@router.get('/pollusion', response_model=std.pollusion_response)
def pollusion(rec: std.pollusion_receive = Depends(std.pollusion_receive)):
    """指定日期的污染数据。?date=2025-01-15&hour=14"""
    try:
        return std.pollusion_response(info=std.inf(code=200, msg="ok"),
                                      data=db.get_pollusion(rec.date, rec.hour))
    except Exception as e:
        return std.pollusion_response(info=std.inf(code=400, msg=str(e)))


@router.get('/wind', response_model=std.wind_response)
def wind(rec: std.wind_receive = Depends(std.wind_receive)):
    """指定日期的风场数据。?date=2025-01-15&hour=14"""
    try:
        return std.wind_response(info=std.inf(code=200, msg="ok"),
                                 data=db.get_wind(rec.date, rec.hour))
    except Exception as e:
        return std.wind_response(info=std.inf(code=400, msg=str(e)))


@router.get('/source', response_model=std.source_response)
def source(rec: std.source_receive = Depends(std.source_receive)):
    try:
        return std.source_response(info=std.inf(code=200, msg="ok"),
                                   data=db.get_source())
    except Exception as e:
        return std.source_response(info=std.inf(code=400, msg=str(e)))
    
@router.get('/')
def index():
    return {"code":200,"msg":"connection ok"}


import requests

def send(url:str,method:str,param:dict={},json_body:dict={})->list:
    return requests.request(
        method=method.upper(),
        url=url,
        params=param,
        json=json_body
    ).json()

def tofloat(s:str):
    try: 
        return float(s)
    except Exception:
        return None

HUBEI_CITIES = [
    "武汉市", "黄石市", "十堰市", "宜昌市", "襄阳市", "鄂州市",
    "荆门市", "孝感市", "荆州市", "黄冈市", "咸宁市", "随州市",
    "恩施土家族苗族自治州"
]
@router.get('/current/pollusion',response_model=std.pollusion_response)
def current_pollusion():
    r:list[std.pollusion_item]=[]
    try:
        for city in HUBEI_CITIES:
            l = send(url = "https://air.cnemc.cn:18007/CityData/GetAQIDataPublishLive",
                    method="get",
                    param={"cityName":city})
            for d in l:
                r.append(
                    std.pollusion_item(
                        station_code=d["StationCode"],
                        station_name=d["PositionName"],
                        city=d["Area"],
                        lon=d["Longitude"],
                        lat=d["Latitude"],
                        pm25=tofloat(d["PM2_5"]),
                        pm10=tofloat(d["PM10"]),
                        so2=tofloat(d["SO2"]),
                        no2=tofloat(d["NO2"]),
                        o3=tofloat(d["O3"]),
                        co=tofloat(d["CO"])
                    )
                )
        return {"info":{"code":200,"msg":"OK"},"data":r}
    except Exception as e:

        return {"info":{"code":400,"msg":f"current wrong:{e}"},"data":r}



# 0.5° 网格
GRID_LAT = [29.0, 29.5, 30.0, 30.5, 31.0, 31.5, 32.0, 32.5, 33.0]
GRID_LON = [108.5, 109.0, 109.5, 110.0, 110.5, 111.0, 111.5, 112.0,
            112.5, 113.0, 113.5, 114.0, 114.5, 115.0, 115.5, 116.0]

_wind_cache = {"ts": 0.0, "data": []}
WIND_TTL = 600# Open-Meteo 的 current 每 15 分钟更新一次，缓存 10 分钟足够


def fetch_current_wind() -> list:
    pts = [(la, lo) for la in GRID_LAT for lo in GRID_LON]
    lat = ",".join(f"{a:g}" for a, _ in pts)
    lon = ",".join(f"{b:g}" for _, b in pts)
    res = send(url="https://api.open-meteo.com/v1/forecast",
               method="get",
               param={"latitude": lat, "longitude": lon,
                      "current": "wind_speed_10m,wind_direction_10m,wind_gusts_10m",
                      "timezone": "Asia/Shanghai"})

    out = []
    for i, d in enumerate(res):
        if i >= len(pts):
            break
        cur = d.get("current") or {}
        speed = tofloat(cur.get("wind_speed_10m"))       # 单位 km/h
        degree = tofloat(cur.get("wind_direction_10m"))  # 气象来向
        gust = tofloat(cur.get("wind_gusts_10m"))
        if speed is None or degree is None:
            continue
        speed_ms = speed / 3.6 
        rad = math.radians(degree)
        la, lo = pts[i]
        out.append(std.wind_item(
            lon=lo, lat=la,
            u_ms=round(-speed_ms * math.sin(rad), 3),
            v_ms=round(-speed_ms * math.cos(rad), 3),
            speed_ms=round(speed_ms, 3),
            direction_deg=int(round(degree)) % 360,
            gust_ms=None if gust is None else round(gust / 3.6, 3),
        ))
    return out


@router.get('/current/wind',response_model=std.wind_response)
def current_wind():
    now = time.time()
    if _wind_cache["data"] and now - _wind_cache["ts"] < WIND_TTL:
        return {"info":{"code":200,"msg":"OK(cache)"},"data":_wind_cache["data"]}
    r = []
    try:
        r = fetch_current_wind()
        _wind_cache["ts"] = now
        _wind_cache["data"] = r
        return {"info":{"code":200,"msg":"OK"},"data":r}
    except Exception as e:
        return {"info":{"code":400,"msg":f"current wind wrong:{e}"},"data":r}
