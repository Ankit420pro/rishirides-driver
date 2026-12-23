from datetime import datetime, timedelta, timezone

from fastapi import HTTPException, WebSocket
from starlette.websockets import WebSocketDisconnect

from app.models.driver import AvailabilityStatus, ProfileStatus
from app.models.ride import RideStatus
from app.services.driver_service import ensure_driver_active, utc_now

OFFER_RADIUS_METERS = 3_000
LOCATION_MAX_AGE = timedelta(seconds=60)


def geo_point(latitude: float, longitude: float) -> dict:
    return {"type": "Point", "coordinates": [longitude, latitude]}


def update_driver_location(database, driver: dict, latitude: float, longitude: float) -> None:
    ensure_driver_active(driver)
    if driver["availability_status"] not in {AvailabilityStatus.ONLINE, AvailabilityStatus.ON_RIDE}:
        raise HTTPException(status_code=409, detail="Go online before sharing your location")

    result = database.drivers.update_one(
        {
            "_id": driver["_id"],
            "profile_status": ProfileStatus.APPROVED,
            "availability_status": {"$in": [AvailabilityStatus.ONLINE, AvailabilityStatus.ON_RIDE]},
            "is_suspended": {"$ne": True},
        },
        {"$set": {
            "current_location": geo_point(latitude, longitude),
            "location_updated_at": utc_now(),
        }},
    )
    if result.matched_count == 0:
        raise HTTPException(status_code=409, detail="Driver must be approved and online to share location")


def nearby_driver_ids(database, pickup_geo: dict) -> list[str]:
    if not pickup_geo or not database.drivers.count_documents({"current_location": {"$exists": True}}):
        return []

    rows = database.drivers.find({
        "current_location": {
            "$nearSphere": {
                "$geometry": pickup_geo,
                "$maxDistance": OFFER_RADIUS_METERS,
            },
        },
        "profile_status": ProfileStatus.APPROVED,
        "availability_status": AvailabilityStatus.ONLINE,
        "is_suspended": {"$ne": True},
        "location_updated_at": {"$gte": utc_now() - LOCATION_MAX_AGE},
    }, {"_id": 1})
    return [str(row["_id"]) for row in rows]


def available_ride_query(driver: dict) -> dict | None:
    location = driver.get("current_location")
    updated_at = driver.get("location_updated_at")
    if not location or not isinstance(updated_at, datetime):
        return None
    if updated_at.tzinfo is None:
        updated_at = updated_at.replace(tzinfo=timezone.utc)
    if updated_at < utc_now() - LOCATION_MAX_AGE:
        return None

    return {
        "ride_status": RideStatus.REQUESTED,
        "$or": [{"driver_id": None}, {"driver_id": {"$exists": False}}],
        "pickup_geo": {
            "$nearSphere": {
                "$geometry": location,
                "$maxDistance": OFFER_RADIUS_METERS,
            },
        },
    }


class DriverOfferConnections:
    def __init__(self) -> None:
        self._connections: dict[str, set[WebSocket]] = {}

    def connect(self, driver_id: str, websocket: WebSocket) -> None:
        self._connections.setdefault(driver_id, set()).add(websocket)

    def disconnect(self, driver_id: str, websocket: WebSocket) -> None:
        connections = self._connections.get(driver_id)
        if connections is None:
            return
        connections.discard(websocket)
        if not connections:
            self._connections.pop(driver_id, None)

    async def notify_available(self, driver_ids: list[str]) -> None:
        for driver_id in set(driver_ids):
            for websocket in tuple(self._connections.get(driver_id, ())):
                try:
                    await websocket.send_json({"type": "ride_available"})
                except (WebSocketDisconnect, RuntimeError, OSError):
                    self.disconnect(driver_id, websocket)


driver_offer_connections = DriverOfferConnections()
