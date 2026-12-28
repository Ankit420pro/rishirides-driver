from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query
from bson import ObjectId

from app.database.mongodb import get_database
from app.dependencies.auth import require_driver, require_passenger
from app.models.driver import AvailabilityStatus
from app.models.ride import RideStatus
from app.schemas.ride import PassengerRideRequest, RidePublic, RideStatusUpdate
from app.services.dispatch_service import available_ride_query, geo_point, nearby_driver_ids, driver_offer_connections
from app.services.driver_service import ensure_driver_active
from app.services.driver_service import utc_now
from app.services.ride_service import accept_ride, object_id_or_404, public_ride, update_ride_status

router = APIRouter(prefix="/api/rides", tags=["rides"])


def create_passenger_ride(database, passenger: dict, payload: PassengerRideRequest) -> dict:
    active_statuses = [
        RideStatus.REQUESTED,
        RideStatus.ACCEPTED,
        RideStatus.DRIVER_ARRIVING,
        RideStatus.IN_PROGRESS,
    ]
    if database.rides.find_one({"passenger_id": passenger["_id"], "ride_status": {"$in": active_statuses}}):
        raise HTTPException(status_code=409, detail="You already have an active ride")
    if payload.pickup_coordinates is None:
        raise HTTPException(status_code=422, detail="Pickup coordinates are required for nearby driver matching")

    now = utc_now()
    pickup_geo = geo_point(payload.pickup_coordinates.latitude, payload.pickup_coordinates.longitude)
    ride = {
        "passenger_id": passenger["_id"],
        "passenger": {"full_name": passenger["full_name"], "phone": passenger["phone"]},
        "pickup_location": payload.pickup_location,
        "destination": payload.destination,
        "pickup_coordinates": payload.pickup_coordinates.model_dump(),
        "pickup_geo": pickup_geo,
        "destination_coordinates": payload.destination_coordinates.model_dump() if payload.destination_coordinates else None,
        "passenger_count": payload.passenger_count,
        "luggage_count": payload.luggage_count,
        "vehicle_type": payload.vehicle_type,
        "payment_method": payload.payment_method,
        "ride_status": RideStatus.REQUESTED,
        "requested_at": now,
    }
    result = database.rides.insert_one(ride)
    ride["_id"] = result.inserted_id
    return ride


@router.post("", response_model=RidePublic, status_code=201)
async def request_ride(
    payload: PassengerRideRequest,
    background_tasks: BackgroundTasks,
    passenger=Depends(require_passenger),
    database=Depends(get_database),
):
    ride = create_passenger_ride(database, passenger, payload)
    drivers = nearby_driver_ids(database, ride["pickup_geo"])
    background_tasks.add_task(driver_offer_connections.notify_available, drivers)
    return public_ride(ride)


@router.post("/request", response_model=RidePublic, status_code=201)
async def request_ride_compatible(
    payload: PassengerRideRequest,
    background_tasks: BackgroundTasks,
    passenger=Depends(require_passenger),
    database=Depends(get_database),
):
    ride = create_passenger_ride(database, passenger, payload)
    drivers = nearby_driver_ids(database, ride["pickup_geo"])
    background_tasks.add_task(driver_offer_connections.notify_available, drivers)
    return public_ride(ride)


@router.get("/mine", response_model=list[RidePublic])
def my_rides(passenger=Depends(require_passenger), database=Depends(get_database)):
    rides = database.rides.find({"passenger_id": passenger["_id"]}).sort("requested_at", -1).limit(100)
    return [public_ride(ride) for ride in rides]


@router.get("/passenger/history", response_model=list[RidePublic])
def passenger_history(passenger=Depends(require_passenger), database=Depends(get_database)):
    rides = database.rides.find({
        "passenger_id": passenger["_id"],
        "ride_status": {"$in": [RideStatus.COMPLETED, RideStatus.CANCELLED]},
    }).sort("requested_at", -1).limit(100)
    return [public_ride(ride) for ride in rides]


@router.get("/driver/history", response_model=list[RidePublic])
def driver_history(driver=Depends(require_driver), database=Depends(get_database)):
    rides = database.rides.find({
        "driver_id": driver["_id"],
        "ride_status": {"$in": [RideStatus.COMPLETED, RideStatus.CANCELLED]},
    }).sort("requested_at", -1).limit(100)
    return [public_ride(ride) for ride in rides]


@router.get("/available", response_model=list[RidePublic])
def available_rides(
    limit: int = Query(default=50, ge=1, le=100),
    driver=Depends(require_driver), database=Depends(get_database),
):
    ensure_driver_active(driver)
    if driver["availability_status"] != AvailabilityStatus.ONLINE:
        return []
    query = available_ride_query(driver)
    if query is None:
        return []
    rows = database.rides.find(query).limit(limit)
    return [public_ride(row, include_passenger_details=False) for row in rows]


@router.get("/driver/available", response_model=list[RidePublic])
def available_rides_compatible(
    limit: int = Query(default=50, ge=1, le=100),
    driver=Depends(require_driver), database=Depends(get_database),
):
    return available_rides(limit=limit, driver=driver, database=database)


@router.get("/{ride_id}", response_model=RidePublic)
def get_ride(ride_id: str, actor=Depends(require_passenger), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id)})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    if str(ride.get("passenger_id")) != str(actor["_id"]):
        raise HTTPException(status_code=403, detail="Ride access denied")
    return public_ride(ride)


@router.post("/{ride_id}/reject")
def reject_ride(ride_id: str, driver=Depends(require_driver), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id)})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    if ride.get("ride_status") != RideStatus.REQUESTED:
        raise HTTPException(status_code=409, detail="Ride is no longer available")
    return {"id": str(ride["_id"]), "status": "rejected"}


@router.post("/{ride_id}/cancel", response_model=RidePublic)
def cancel_ride(ride_id: str, actor=Depends(require_passenger), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id)})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    if str(ride.get("passenger_id")) != str(actor["_id"]):
        raise HTTPException(status_code=403, detail="Ride access denied")
    if RideStatus(ride["ride_status"]) not in {
        RideStatus.REQUESTED,
        RideStatus.ACCEPTED,
        RideStatus.DRIVER_ARRIVING,
    }:
        raise HTTPException(status_code=409, detail="Ride can no longer be cancelled")
    updated = database.rides.find_one_and_update(
        {"_id": ride["_id"], "ride_status": {"$in": [
            RideStatus.REQUESTED,
            RideStatus.ACCEPTED,
            RideStatus.DRIVER_ARRIVING,
        ]}},
        {"$set": {"ride_status": RideStatus.CANCELLED, "completed_at": utc_now()}},
        return_document=True,
    )
    if updated and updated.get("driver_id"):
        database.drivers.update_one(
            {"_id": updated["driver_id"], "availability_status": AvailabilityStatus.ON_RIDE},
            {"$set": {"availability_status": AvailabilityStatus.ONLINE, "updated_at": utc_now()}},
        )
    if not updated:
        raise HTTPException(status_code=409, detail="Ride state changed; reload and try again")
    return public_ride(updated)


@router.post("/{ride_id}/complete", response_model=RidePublic)
def complete_ride(ride_id: str, driver=Depends(require_driver), database=Depends(get_database)):
    ride_object_id = object_id_or_404(ride_id)
    existing = database.rides.find_one({"_id": ride_object_id, "driver_id": driver["_id"]})
    if not existing:
        raise HTTPException(status_code=404, detail="Ride not found")
    if existing["ride_status"] == RideStatus.COMPLETED:
        return public_ride(existing)
    return public_ride(update_ride_status(database, driver, ride_id, RideStatus.COMPLETED))


@router.post("/{ride_id}/start", response_model=RidePublic)
def start_ride(ride_id: str, driver=Depends(require_driver), database=Depends(get_database)):
    ride_object_id = object_id_or_404(ride_id)
    ride = database.rides.find_one({"_id": ride_object_id, "driver_id": driver["_id"]})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    current = RideStatus(ride["ride_status"])
    if current not in {RideStatus.ACCEPTED, RideStatus.DRIVER_ARRIVING}:
        raise HTTPException(status_code=409, detail=f"Ride cannot be started from {current}")
    now = utc_now()
    updated = database.rides.find_one_and_update(
        {"_id": ride_object_id, "driver_id": driver["_id"], "ride_status": current},
        {"$set": {"ride_status": RideStatus.IN_PROGRESS, "started_at": now}},
        return_document=True,
    )
    if not updated:
        raise HTTPException(status_code=409, detail="Ride state changed; reload and try again")
    return public_ride(updated)

@router.get("/{ride_id}/driver")
def ride_driver(ride_id: str, passenger=Depends(require_passenger), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id), "passenger_id": passenger["_id"]})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    if not ride.get("driver_id"):
        return {"driver": None}
    driver = database.drivers.find_one({"_id": ride["driver_id"]})
    if not driver:
        raise HTTPException(status_code=404, detail="Driver not found")
    return {"driver": {
        "id": str(driver["_id"]),
        "full_name": driver["full_name"],
        "phone": driver["phone"],
        "vehicle_type": driver["vehicle_type"],
        "vehicle_number": driver["vehicle_number"],
    }}


@router.get("/{ride_id}/location")
def ride_location(ride_id: str, actor=Depends(require_passenger), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id), "passenger_id": actor["_id"]})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    if not ride.get("driver_id"):
        return {"latitude": None, "longitude": None, "updated_at": None}
    driver = database.drivers.find_one({"_id": ride["driver_id"]})
    location = driver.get("current_location") if driver else None
    coordinates = location.get("coordinates") if location else None
    if not coordinates or len(coordinates) != 2:
        return {"latitude": None, "longitude": None, "updated_at": driver.get("location_updated_at") if driver else None}
    return {
        "latitude": coordinates[1],
        "longitude": coordinates[0],
        "updated_at": driver.get("location_updated_at"),
    }


@router.get("/{ride_id}/route")
def ride_route(ride_id: str, actor=Depends(require_passenger), database=Depends(get_database)):
    ride = database.rides.find_one({"_id": object_id_or_404(ride_id), "passenger_id": actor["_id"]})
    if not ride:
        raise HTTPException(status_code=404, detail="Ride not found")
    return {
        "pickup": {
            "label": ride["pickup_location"],
            "coordinates": ride.get("pickup_coordinates"),
        },
        "destination": {
            "label": ride["destination"],
            "coordinates": ride.get("destination_coordinates"),
        },
    }


@router.post("/{ride_id}/accept", response_model=RidePublic)
def accept_available_ride(ride_id: str, driver=Depends(require_driver), database=Depends(get_database)):
    return public_ride(accept_ride(database, driver, ride_id))


@router.patch("/{ride_id}/status", response_model=RidePublic)
def change_ride_status(
    ride_id: str, payload: RideStatusUpdate,
    driver=Depends(require_driver), database=Depends(get_database),
):
    return public_ride(update_ride_status(database, driver, ride_id, payload.ride_status))