"""Garmin activities viewer: a JSON API over the store plus the static page."""

from __future__ import annotations

import os
import threading
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from .store import Store

STATIC_DIR = Path(__file__).resolve().parent.parent / "static"


def create_app(data_dir: str | None = None, cache_dir: str | None = None, scan_on_start: bool = True) -> FastAPI:
    store = Store(
        data_dir or os.environ.get("DATA_DIR", "/data"),
        cache_dir or os.environ.get("CACHE_DIR", "/cache"),
        os.environ.get("APP_TZ", "Europe/Rome"),
    )
    def background_scan() -> None:
        threading.Thread(target=store.scan, daemon=True).start()

    @asynccontextmanager
    async def lifespan(_app):
        if scan_on_start:
            background_scan()
        yield

    app = FastAPI(title="Attività Garmin", docs_url=None, redoc_url=None, lifespan=lifespan)
    app.state.store = store

    @app.get("/api/activities")
    def activities():
        return {
            "scanning": store.scanning,
            "done": store.done,
            "total": store.total,
            "errors": len(store.errors),
            "duplicates": store.duplicates,
            "activities": store.listing(),
        }

    @app.get("/api/activities/{activity_id}")
    def activity(activity_id: str):
        detail = store.detail(activity_id)
        if detail is None:
            raise HTTPException(status_code=404, detail="attività non trovata")
        return detail

    @app.get("/api/errors")
    def errors():
        return store.errors

    @app.post("/api/rescan")
    def rescan():
        if not store.scanning:
            background_scan()
        return {"started": True}

    @app.get("/")
    def index():
        return FileResponse(STATIC_DIR / "index.html")

    app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
    return app


app = create_app() if os.environ.get("APP_AUTOSTART", "1") == "1" else None
