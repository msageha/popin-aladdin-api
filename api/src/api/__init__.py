from fastapi import APIRouter

from api import remote, renderer, system
from api.web import WebFiles

router = APIRouter(prefix="/api")
router.include_router(system.router)
router.include_router(renderer.router)
router.include_router(remote.router)
router.include_router(remote.device_router)

__all__ = ["WebFiles", "router"]
