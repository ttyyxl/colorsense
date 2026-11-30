@echo off
REM 启动推理服务（FastAPI / uvicorn，端口 8000）
REM 必须设 NUMBA_CACHE_DIR 到工作区可写目录：
REM   pymatting 首次 import 会做 numba JIT 编译并写缓存，沙箱/受限环境下
REM   默认缓存目录（用户主目录 ~/.numba）可能无法写入，导致 import 挂起。
set "NUMBA_CACHE_DIR=%~dp0..\.numba_cache"
if not exist "%NUMBA_CACHE_DIR%" mkdir "%NUMBA_CACHE_DIR%"
cd /d "%~dp0"
REM 使用当前已激活的 Python 环境；请先安装 requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
