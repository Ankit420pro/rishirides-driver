from datetime import datetime

from pydantic import BaseModel, Field, field_validator, model_validator

from app.models.ride import RideStatus


class Coordinates(BaseModel):
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)


class RideStatusUpdate(BaseModel):
    ride_status: RideStatus


class RidePublic(BaseModel):
    id: str
    passenger_id: str | None = None
    passenger_name: str | None = None
    passenger_phone: str | None = None
    passenger_count: int = 1
    luggage_count: int = 0
    driver_id: str | None = None
    pickup_location: str
    destination: str
    pickup_coordinates: Coordinates | None = None
    destination_coordinates: Coordinates | None = None
    fare_estimate: float | None = None
    final_fare: float | None = None
    ride_status: RideStatus
    requested_at: datetime
    accepted_at: datetime | None = None
    started_at: datetime | None = None
    completed_at: datetime | None = None
    vehicle_type: str | None = None
    payment_method: str = "cash"


class PassengerRideRequest(BaseModel):
    pickup_location: str = Field(min_length=2, max_length=300)
    destination: str | dict = Field(min_length=2, max_length=300)
    pickup_coordinates: Coordinates | None = None
    destination_coordinates: Coordinates | None = None
    passenger_count: int = Field(default=1, ge=1, le=8)
    luggage_count: int = Field(default=0, ge=0, le=10)
    vehicle_type: str | None = Field(default=None, max_length=80)
    payment_method: str = Field(default="cash", pattern=r"^(cash|upi|card|wallet)$")

    @model_validator(mode="before")
    @classmethod
    def accept_app_and_api_shapes(cls, value):
        if not isinstance(value, dict):
            return value
        normalized = dict(value)
        pickup = normalized.get("pickup")
        if isinstance(pickup, dict):
            normalized.setdefault("pickup_location", pickup.get("label"))
            coordinates = pickup.get("coordinates")
            if coordinates is not None:
                normalized.setdefault("pickup_coordinates", coordinates)
        if "passengerCount" in normalized:
            normalized.setdefault("passenger_count", normalized["passengerCount"])
        if "luggageCount" in normalized:
            normalized.setdefault("luggage_count", normalized["luggageCount"])
        destination = normalized.get("destination")
        if isinstance(destination, dict):
            normalized["destination"] = destination.get("address") or destination.get("label")
            destination_coordinates = destination.get("coordinates")
            if destination_coordinates is not None:
                normalized.setdefault("destination_coordinates", destination_coordinates)
        return normalized

    @field_validator("pickup_location", "destination")
    @classmethod
    def trim_location(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Location cannot be blank")
        return cleaned