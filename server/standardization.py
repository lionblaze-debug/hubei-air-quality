from pydantic import BaseModel, Field

"""
请求体和响应标准格式类，所有接口按照格式接受/返回数据
统一响应结构：
    { "info": {"code": 200, "msg": "ok"}, "data": [ ... ] }
code 约定：
    200  查询成功
    400  数据库查询失败，msg中给出错误提示
"""


class inf(BaseModel):
    """统一状态信息"""
    code: int
    msg: str

class chat_recieve(BaseModel):
    msg:str


# 数据行格式
class region_item(BaseModel):
    adcode: str
    name: str
    layer: str                      # province / city / county
    parent_adcode: str | None = None
    center_lon: float | None = None
    center_lat: float | None = None
    geometry: dict                  # GeoJSON MultiPolygon


class pollusion_item(BaseModel):
    station_code: str
    station_name: str
    city: str
    lon: float
    lat: float
    pm25: float | None = None
    pm10: float | None = None
    so2: float | None = None
    no2: float | None = None
    o3: float | None = None
    co: float | None = None


class wind_item(BaseModel):
    lon: float
    lat: float
    u_ms: float
    v_ms: float
    speed_ms: float                 # 风速 sqrt(u^2 + v^2)
    direction_deg: int              # 气象来向，0=北风 90=东风
    gust_ms: float | None = None    # 阵风，仅实时接口有值


class source_item(BaseModel):
    id: int
    name: str
    type: str
    city: str
    lon: float
    lat: float
    note: str | None = None


# 响应格式

class region_response(BaseModel):
    info: inf
    data: list[region_item] = []


class pollusion_response(BaseModel):
    info: inf
    data: list[pollusion_item] = []


class wind_response(BaseModel):
    info: inf
    data: list[wind_item] = []


class source_response(BaseModel):
    info: inf
    data: list[source_item] = []


# 请求格式

class region_receive(BaseModel):
    layer: str | None = None        # province / city / county，不传返回全部


class pollusion_receive(BaseModel):
    date: str                       # 日期，如 2025-01-15
    hour: int | None = Field(default=None, ge=0, le=23)   # 不传返回当日各站均值


class wind_receive(BaseModel):
    date: str
    hour: int | None = Field(default=None, ge=0, le=23)   # 不传返回当日矢量平均风场


class source_receive(BaseModel):
    pass