import math
import os

import psycopg
from psycopg.rows import dict_row

"""
数据库读写层：只负责取数据，返回 list[dict]
查询失败直接抛异常
"""

class connection:
    """
        数据库操作管理类。with 语句自动管理数据库连接与释放
    """
    def __init__(self):
        pass

    def __enter__(self):
        self.con = psycopg.connect(
            host=os.getenv("PG_HOST", "localhost"),
            dbname=os.getenv("PG_DB", "air_quality"),
            user=os.getenv("PG_USER", "postgres"),
            password=os.getenv("PG_PASSWORD", ""),
            port=int(os.getenv("PG_PORT", "1566")),
            client_encoding="UTF8",
        )
        self.cur = self.con.cursor(row_factory=dict_row)  #统一返回列表字典 list[dict] pydantic可以自动推导类型
        return self.cur

    def __exit__(self, exc_type, exc, tb):
        if exc_type is None:
            self.con.commit()
        self.cur.close()
        self.con.close()


def get_region(layer=None):
    """行政区划。layer 可选 province / city / county，为空返回全部"""
    sql = ("SELECT adcode, name, layer, parent_adcode, center_lon, center_lat, geometry "
           "FROM region")
    params = None
    if layer:
        sql += " WHERE layer = %s"
        params = (layer,)
    sql += " ORDER BY adcode"

    with connection() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def get_pollution(date, hour=None):
    """空气质量。hour 为空返回当日各站均值，否则返回该整点快照"""
    with connection() as cur:
        if hour is None:
            cur.execute(
                """
                SELECT station_code, station_name, city, lon, lat,
                       round(avg(pm25)::numeric, 1)::float8 AS pm25,
                       round(avg(pm10)::numeric, 1)::float8 AS pm10,
                       round(avg(so2)::numeric, 1)::float8  AS so2,
                       round(avg(no2)::numeric, 1)::float8  AS no2,
                       round(avg(o3)::numeric, 1)::float8   AS o3,
                       round(avg(co)::numeric, 2)::float8   AS co
                FROM air_quality_hourly
                WHERE obs_date = %s::date
                GROUP BY station_code, station_name, city, lon, lat
                ORDER BY station_code
                """,
                (date,),
            )
        else:
            cur.execute(
                """
                SELECT station_code, station_name, city, lon, lat,
                       pm25, pm10, so2, no2, o3, co
                FROM air_quality_hourly
                WHERE obs_time = %s::timestamp
                ORDER BY station_code
                """,
                (f"{date} {int(hour):02d}:00:00",),
            )
        return cur.fetchall()


def get_wind(date, hour=None):
    """风场。hour 为空返回当日矢量平均风场，否则返回该整点风场"""
    with connection() as cur:
        if hour is None:
            cur.execute(
                """
                SELECT lon, lat,
                       round(avg(u_ms)::numeric, 3)::float8 AS u_ms,
                       round(avg(v_ms)::numeric, 3)::float8 AS v_ms
                FROM wind_grid_hourly
                WHERE obs_time >= %s::date
                  AND obs_time <  %s::date + 1
                GROUP BY lon, lat
                ORDER BY lat, lon
                """,
                (date, date),
            )
        else:
            cur.execute(
                """
                SELECT lon, lat, u_ms, v_ms
                FROM wind_grid_hourly
                WHERE obs_time = %s::timestamp
                ORDER BY lat, lon
                """,
                (f"{date} {int(hour):02d}:00:00",),
            )
        rows = cur.fetchall()

    # 风速、风向不落库，这里现算；风向为气象来向（0=北风）
    for r in rows:
        r["speed_ms"] = round(math.hypot(r["u_ms"], r["v_ms"]), 3)
        r["direction_deg"] = (round(math.degrees(math.atan2(-r["u_ms"], -r["v_ms"]))) % 360 + 360) % 360
    return rows


def get_pollution_range(city, start_date, end_date):
    """某城市某时间段的逐日均值（跨该市全部站点），用于趋势分析"""
    with connection() as cur:
        cur.execute(
            """
            SELECT obs_date,
                   round(avg(pm25)::numeric, 1)::float8 AS pm25,
                   round(avg(pm10)::numeric, 1)::float8 AS pm10,
                   round(avg(o3)::numeric, 1)::float8   AS o3,
                   round(avg(no2)::numeric, 1)::float8  AS no2,
                   count(DISTINCT station_code)         AS n_station
            FROM air_quality_hourly
            WHERE city LIKE %s
              AND obs_date BETWEEN %s::date AND %s::date
            GROUP BY obs_date
            ORDER BY obs_date
            """,
            (f"%{city}%", start_date, end_date),
        )
        return cur.fetchall()


def get_source():
    """污染源"""
    sql = "SELECT id, name, type, city, lon, lat, note FROM pollution_source"
    sql += " ORDER BY id"
    with connection() as cur:
        cur.execute(sql)
        return cur.fetchall()
