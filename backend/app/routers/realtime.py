import asyncio

import jwt
from bson import ObjectId
from fastapi import APIRouter, Depends, WebSocket
from starlette.websockets import WebSocketDisconnect

from app.dependencies.auth import require_driver
from app.models.driver import AvailabilityStatus, ProfileStatus
from app.schemas.ride import Coordinates
from app.services.dispatch_service import driver_offer_connections, update_driver_location
from app.core.security import decode_access_token
from app.database.mongodb import get_database

router = APIRouter(prefix="/api")


@router.patch("/drivers/me/location", status_code=204)
def update_my_location(
    payload: Coordinates,
    driver=Depends(require_driver),
    database=Depends(get_database),
):
    update_driver_location(database, driver, payload.latitude, payload.longitude)


@router.post("/drivers/location", status_code=204)
def update_location_compatible(
    payload: Coordinates,
    driver=Depends(require_driver),
    database=Depends(get_database),
):
    update_driver_location(database, driver, payload.latitude, payload.longitude)


@router.websocket("/ws/driver-offers")
async def driver_offers(websocket: WebSocket):
    await websocket.accept()
    try:
        message = await asyncio.wait_for(websocket.receive_json(), timeout=5)
    except WebSocketDisconnect:
        return
    except (asyncio.TimeoutError, ValueError):
        await websocket.close(code=1008)
        return

    token = message.get("token") if isinstance(message, dict) and message.get("type") == "authenticate" else None
    database = websocket.app.state.database
    if not isinstance(token, str) or database is None:
        await websocket.close(code=1008 if database is not None else 1013)
        return

    try:
        payload = decode_access_token(token)
        if payload.get("role") != "driver" or not ObjectId.is_valid(payload.get("sub", "")):
            raise ValueError("Invalid driver token")
        driver_id = ObjectId(payload["sub"])
        token_id = payload["jti"]
    except (jwt.PyJWTError, KeyError, TypeError, ValueError):
        await websocket.close(code=1008)
        return

    if database.revoked_tokens.find_one({"jti": token_id}):
        await websocket.close(code=1008)
        return
    driver = database.drivers.find_one({
        "_id": driver_id,
        "profile_status": ProfileStatus.APPROVED,
        "availability_status": AvailabilityStatus.ONLINE,
        "is_suspended": {"$ne": True},
    })
    if not driver:
        await websocket.close(code=1008)
        return

    driver_key = str(driver_id)
    driver_offer_connections.connect(driver_key, websocket)
    try:
        await websocket.send_json({"type": "authenticated"})
        while True:
            await websocket.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        driver_offer_connections.disconnect(driver_key, websocket)
