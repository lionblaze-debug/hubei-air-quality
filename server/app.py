from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from server import router
from server import chat

app = FastAPI()

#开放测试
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_headers=["*"],
    allow_methods=["GET","POST"]
)
 
app.include_router(router.router)
app.include_router(chat.router)

router.current_wind()


@app.exception_handler(RequestValidationError)
def params_error(request: Request, exc: RequestValidationError):
    """参数不合法时也返回统一格式，避免 FastAPI 默认的 422 结构"""
    return JSONResponse({"info": {"code": 400, "msg": "参数不合法"},
                         "data": []})
