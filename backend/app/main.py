import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.dependencies import validate_api_key, verify_api_key
from app.reminders import start_scheduler, stop_scheduler
from app.routers.achievements import router as achievements_router
from app.routers.bonus_chores import router as bonus_chores_router
from app.routers.children import router as children_router
from app.routers.completions import router as completions_router
from app.routers.goals import router as goals_router
from app.routers.push import router as push_router
from app.routers.redemptions import router as redemptions_router
from app.routers.rewards import router as rewards_router
from app.routers.settings import router as settings_router
from app.routers.tasks import router as tasks_router

@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    validate_api_key()
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(title="ChoreBunny API", version="1.0.0", lifespan=lifespan)

_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", "http://localhost:3000").split(",")
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(tasks_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(completions_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(children_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(rewards_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(redemptions_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(goals_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(settings_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(push_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(achievements_router, prefix="/api", dependencies=[Depends(verify_api_key)])
app.include_router(bonus_chores_router, prefix="/api", dependencies=[Depends(verify_api_key)])


@app.get("/health")
def health():
    return {"status": "ok"}
