from fastapi import APIRouter

from popin_aladdin_api.api import remote, renderer, system

router = APIRouter(prefix="/api")
router.include_router(system.router)
router.include_router(renderer.router)
router.include_router(remote.router)
router.include_router(remote.device_router)
