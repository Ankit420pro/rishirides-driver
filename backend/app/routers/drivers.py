from datetime import datetime, timedelta, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query

from app.database.mongodb import get_database
from app.dependencies.auth import require_driver
from app.models.ride import RideStatus
from app.schemas.driver import AvailabilityUpdate, DriverProfileUpdate, DriverPublic
from app.schemas.ride import RidePublic
from app.services.driver_service import public_driver, set_availability, update_profile
from app.services.ride_service import public_ride

router = APIRouter(prefix="/api/drivers", tags=["drivers"])


@router.get("/me", response_model=DriverPublic)
def get_my_profile(driver=Depends(require_driver)):
    return public_driver(driver)


@router.put("/me", response_model=DriverPublic)
def update_my_profile(payload: DriverProfileUpdate, driver=Depends(require_driver), database=Depends(get_database)):
    updated = update_profile(database, driver, payload.model_dump(mode="json", exclude_unset=True))
    return public_driver(updated)


@router.patch("/me", response_model=DriverPublic)
def patch_my_profile(payload: DriverProfileUpdate, driver=Depends(require_driver), database=Depends(get_database)):
    updated = update_profile(database, driver, payload.model_dump(mode="json", exclude_unset=True))
    return public_driver(updated)


@router.patch("/me/availability", response_model=DriverPublic)
def update_my_availability(payload: AvailabilityUpdate, driver=Depends(require_driver), database=Depends(get_database)):
    updated = set_availability(database, driver, payload.availability_status)
    return public_driver(updated)


@router.get("/me/rides", response_model=list[RidePublic])
def get_my_active_rides(
    limit: int = Query(default=50, ge=1, le=100),
    driver=Depends(require_driver), database=Depends(get_database),
):
    rows = database.rides.find({"driver_id": driver["_id"], "ride_status": {"$in": ["accepted", "driver_arriving", "in_progress"]}}).sort("requested_at", -1).limit(limit)
    return [public_ride(row) for row in rows]


@router.get("/me/rides/history", response_model=list[RidePublic])
def get_my_ride_history(
    limit: int = Query(default=50, ge=1, le=100),
    before: datetime | None = None,
    driver=Depends(require_driver), database=Depends(get_database),
):
    query = {"driver_id": driver["_id"], "ride_status": {"$in": [RideStatus.COMPLETED, RideStatus.CANCELLED]}}
    if before:
        query["requested_at"] = {"$lt": before.astimezone(timezone.utc)}
    rows = database.rides.find(query).sort("requested_at", -1).limit(limit)
    return [public_ride(row) for row in rows]


@router.get("/me/stats")
def get_my_stats(driver=Depends(require_driver), database=Depends(get_database)):
    today_start = datetime.now(ZoneInfo("Asia/Kolkata")).replace(
        hour=0, minute=0, second=0, microsecond=0,
    )
    tomorrow_start = today_start + timedelta(days=1)
    today_completed = list(database.rides.find({
        "driver_id": driver["_id"],
        "ride_status": RideStatus.COMPLETED,
        "completed_at": {
            "$gte": today_start.astimezone(timezone.utc),
            "$lt": tomorrow_start.astimezone(timezone.utc),
        },
    }, {"fare_estimate": 1}))
    today_fare_estimate = sum(
        (
            Decimal(str(ride["fare_estimate"]))
            for ride in today_completed
            if isinstance(ride.get("fare_estimate"), (int, float))
        ),
        Decimal("0"),
    )
    return {
        "completed_rides": database.rides.count_documents({"driver_id": driver["_id"], "ride_status": "completed"}),
        "cancelled_rides": database.rides.count_documents({"driver_id": driver["_id"], "ride_status": "cancelled"}),
        "today_completed_rides": len(today_completed),
        "today_fare_estimate": float(today_fare_estimate.quantize(Decimal("0.01"))),
    }


@router.get("/me/earnings")
def get_my_earnings(driver=Depends(require_driver), database=Depends(get_database)):
    completed = list(database.rides.find({
        "driver_id": driver["_id"],
        "ride_status": RideStatus.COMPLETED,
    }, {"fare_estimate": 1, "completed_at": 1}))
    now = datetime.now(ZoneInfo("Asia/Kolkata"))
    today_start = now.replace(hour=0, minute=0, second=0, microsecond=0)
    week_start = now - timedelta(days=7)
    month_start = now - timedelta(days=30)

    def earnings_since(start: datetime | None = None) -> float:
        total = Decimal("0")
        for ride in completed:
            completed_at = ride.get("completed_at")
            if start is not None:
                if not isinstance(completed_at, datetime):
                    continue
                if completed_at.tzinfo is None:
                    completed_at = completed_at.replace(tzinfo=timezone.utc)
                if completed_at.astimezone(ZoneInfo("Asia/Kolkata")) < start:
                    continue
            fare = ride.get("fare_estimate")
            if isinstance(fare, (int, float)):
                total += Decimal(str(fare))
        return float(total.quantize(Decimal("0.01")))

    total = earnings_since()
    return {
        "driver_id": str(driver["_id"]),
        "total_earnings": total,
        "today_earnings": earnings_since(today_start),
        "weekly_earnings": earnings_since(week_start),
        "monthly_earnings": earnings_since(month_start),
        "completed_rides": len(completed),
        "currency": "INR",
    }