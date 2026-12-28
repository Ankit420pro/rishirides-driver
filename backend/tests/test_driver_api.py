from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from bson import ObjectId
from fastapi.testclient import TestClient

from app.core.security import create_access_token, hash_password
from app.main import create_app
from app.services.dispatch_service import available_ride_query, nearby_driver_ids


def signup_payload(phone="+14155550101", otp="123456"):
    return {
        "full_name": "New Driver",
        "phone": phone,
        "password": "correct-horse-battery-12",
        "otp": otp,
        "vehicle_type": "auto",
        "vehicle_number": "KA02CD5678",
        "vehicle_model": "City",
        "vehicle_colour": "Silver",
        "driving_license_number": "DL9876543210",
    }


def driver_token(api, phone="+14155550100", password="a-correct-horse-battery"):
    response = api.post("/api/auth/driver/login", json={"phone": phone, "password": password})
    assert response.status_code == 200
    return response.json()["access_token"]


def test_signup_hashes_password_and_returns_safe_profile(api, database, mock_whatsapp):
    assert api.post("/api/auth/driver/signup/otp", json={"phone": "+14155550101"}).status_code == 202
    response = api.post("/api/auth/driver/signup", json=signup_payload(otp=mock_whatsapp["code"]))
    assert response.status_code == 201
    assert response.json()["profile_status"] == "pending"
    assert response.json()["email"] is None
    assert "password_hash" not in response.json()
    assert "driving_license_number" not in response.json()
    stored = database.drivers.find_one({"phone": "+14155550101"})
    assert stored["password_hash"] != signup_payload()["password"]
    assert stored["vehicle_model"] == "City"
    assert stored["vehicle_colour"] == "Silver"
    assert database.signup_otps.count_documents({}) == 0
    login = api.post("/api/auth/driver/login", json={
        "phone": "+14155550101",
        "password": signup_payload()["password"],
    })
    assert login.status_code == 200


def test_duplicate_driver_phone_returns_conflict(api, make_driver):
    make_driver()
    assert api.post("/api/auth/driver/signup/otp", json={"phone": "+14155550100"}).status_code == 409


def test_driver_login_and_invalid_credentials(api, make_driver):
    make_driver()
    assert api.post("/api/auth/driver/login", json={"phone": "+1 (415) 555-0100", "password": "a-correct-horse-battery"}).status_code == 200
    assert api.post("/api/auth/driver/login", json={"phone": "+14155550100", "password": "wrong-password"}).status_code == 401


def test_ten_digit_indian_phone_normalizes_for_dual_role_login(api, database):
    now = datetime.now(timezone.utc)
    password_hash = hash_password("shared-test-password")
    database.passengers.insert_one({
        "full_name": "RishiRide User",
        "phone": "+919410735129",
        "password_hash": password_hash,
        "created_at": now,
        "updated_at": now,
    })
    database.drivers.insert_one({
        "full_name": "RishiRide Driver",
        "phone": "+919410735129",
        "password_hash": password_hash,
        "vehicle_type": "car",
        "vehicle_number": "DUAL0001",
        "driving_license_number": "DLDUAL0001",
        "profile_status": "approved",
        "availability_status": "offline",
        "is_verified": True,
        "is_suspended": False,
        "created_at": now,
        "updated_at": now,
    })
    payload = {"phone": "9410735129", "password": "shared-test-password"}
    passenger = api.post("/api/auth/passenger/login", json=payload)
    driver = api.post("/api/auth/driver/login", json=payload)
    assert passenger.status_code == 200
    assert driver.status_code == 200


def test_signup_requires_valid_single_use_otp(api, database, mock_whatsapp):
    api.post("/api/auth/driver/signup/otp", json={"phone": "+14155550101"})
    invalid = api.post("/api/auth/driver/signup", json=signup_payload(otp="000000"))
    assert invalid.status_code == 400
    assert database.drivers.count_documents({}) == 0
    valid = api.post("/api/auth/driver/signup", json=signup_payload(otp=mock_whatsapp["code"]))
    assert valid.status_code == 201
    replay = api.post("/api/auth/driver/signup", json=signup_payload(otp=mock_whatsapp["code"]))
    assert replay.status_code == 400


def test_passenger_can_request_ride_and_driver_gets_contact_after_acceptance(api, database, make_driver, mock_whatsapp, monkeypatch):
    otp_request = api.post("/api/auth/passenger/signup/otp", json={"phone": "+14155550111"})
    assert otp_request.status_code == 202
    signup = api.post("/api/auth/passenger/signup", json={
        "full_name": "  Asha Rao  ",
        "phone": "+14155550111",
        "password": "a-correct-passenger-password",
        "otp": mock_whatsapp["code"],
    })
    assert signup.status_code == 201
    assert signup.json()["full_name"] == "Asha Rao"
    assert "password_hash" not in signup.json()
    assert database.passengers.find_one({"phone": "+14155550111"})["password_hash"] != "a-correct-passenger-password"

    login = api.post("/api/auth/passenger/login", json={
        "phone": "+14155550111",
        "password": "a-correct-passenger-password",
    })
    assert login.status_code == 200
    stored_passenger = database.passengers.find_one({"phone": "+14155550111"})
    assert stored_passenger["full_name"] == "Asha Rao"
    assert stored_passenger["phone"] == "+14155550111"
    assert stored_passenger["last_login_at"] is not None
    passenger_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert api.get("/api/auth/me", headers=passenger_headers).json()["full_name"] == "Asha Rao"
    requested = api.post("/api/rides", headers=passenger_headers, json={
        "pickup_location": "  Central Station ",
        "destination": "Airport",
        "pickup_coordinates": {"latitude": 12.97, "longitude": 77.59},
        "destination_coordinates": {"latitude": 13.2, "longitude": 77.7},
        "passenger_count": 3,
        "luggage_count": 2,
    })
    assert requested.status_code == 201
    assert requested.json()["pickup_location"] == "Central Station"
    assert requested.json()["passenger_count"] == 3
    assert requested.json()["luggage_count"] == 2
    assert api.post("/api/rides", headers=passenger_headers, json={
        "pickup_location": "Station", "destination": "Airport",
    }).status_code == 409
    assert api.get("/api/rides/mine", headers=passenger_headers).json()[0]["destination"] == "Airport"

    make_driver()
    driver_headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"},
                     headers=driver_headers).status_code == 200
    assert api.patch("/api/drivers/me/location", json={"latitude": 12.97, "longitude": 77.59},
                     headers=driver_headers).status_code == 204
    original_find = database.rides.find

    def find_nearby(query, *args, **kwargs):
        proximity = query.get("pickup_geo", {}).get("$nearSphere")
        if proximity:
            assert proximity["$maxDistance"] == 3_000
            assert proximity["$geometry"]["coordinates"] == [77.59, 12.97]
            query = {key: value for key, value in query.items() if key != "pickup_geo"}
        return original_find(query, *args, **kwargs)

    monkeypatch.setattr(database.rides, "find", find_nearby)
    ride_id = requested.json()["id"]
    available = api.get("/api/rides/available", headers=driver_headers).json()
    assert available[0]["passenger_count"] == 3
    assert available[0]["luggage_count"] == 2
    assert available[0]["passenger_id"] is None
    assert available[0]["passenger_name"] is None
    assert available[0]["passenger_phone"] is None
    accepted = api.post(f"/api/rides/{ride_id}/accept", headers=driver_headers)
    assert accepted.status_code == 200
    assert accepted.json()["passenger_id"] == signup.json()["id"]
    assert accepted.json()["passenger_name"] == "Asha Rao"
    assert accepted.json()["passenger_phone"] == "+14155550111"
    assert accepted.json()["destination_coordinates"] == {"latitude": 13.2, "longitude": 77.7}


def test_start_and_completion_compatibility_endpoints(api, database, make_driver):
    make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"}, headers=headers).status_code == 200
    ride_id = database.rides.insert_one({
        "driver_id": database.drivers.find_one({"phone": "+14155550100"})["_id"],
        "pickup_location": "Central Station",
        "destination": "Airport",
        "fare_estimate": 350,
        "ride_status": "accepted",
        "requested_at": datetime.now(timezone.utc),
    }).inserted_id
    started = api.post(f"/api/rides/{ride_id}/start", headers=headers)
    assert started.status_code == 200
    assert started.json()["ride_status"] == "in_progress"
    assert started.json()["started_at"] is not None
    completed = api.post(f"/api/rides/{ride_id}/complete", headers=headers)
    assert completed.status_code == 200
    assert completed.json()["ride_status"] == "completed"
    assert completed.json()["final_fare"] == 350


def test_passenger_endpoints_require_passenger_role(api, make_driver):
    make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.post("/api/passengers/me/rides", headers=headers, json={
        "pickup_location": "Station", "destination": "Airport",
    }).status_code == 403


def test_passenger_ride_requires_pickup_coordinates_for_dispatch(api, database):
    passenger_id = database.passengers.insert_one({
        "full_name": "Asha Rao",
        "phone": "+14155550111",
    }).inserted_id
    token, _ = create_access_token(str(passenger_id), "passenger")

    response = api.post("/api/passengers/me/rides", headers={"Authorization": f"Bearer {token}"}, json={
        "pickup_location": "Central Station",
        "destination": "Airport",
    })

    assert response.status_code == 422
    assert response.json()["detail"] == "Pickup coordinates are required for nearby driver matching"
    assert database.rides.count_documents({}) == 0


def test_driver_location_is_only_available_while_working(api, database, make_driver):
    driver_id = make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    coordinates = {"latitude": 30.0869, "longitude": 78.2676}

    assert api.patch("/api/drivers/me/location", json=coordinates, headers=headers).status_code == 409
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"}, headers=headers).status_code == 200
    assert api.patch("/api/drivers/me/location", json=coordinates, headers=headers).status_code == 204
    driver = database.drivers.find_one({"_id": driver_id})
    assert driver["current_location"] == {"type": "Point", "coordinates": [78.2676, 30.0869]}
    assert driver["location_updated_at"] is not None

    assert api.patch("/api/drivers/me/availability", json={"availability_status": "offline"}, headers=headers).status_code == 200
    driver = database.drivers.find_one({"_id": driver_id})
    assert "current_location" not in driver
    assert "location_updated_at" not in driver


def test_geospatial_dispatch_uses_fresh_locations_and_three_km_radius():
    now = datetime.now(timezone.utc)
    point = {"type": "Point", "coordinates": [78.2676, 30.0869]}
    driver = {
        "current_location": point,
        "location_updated_at": now,
    }

    ride_query = available_ride_query(driver)
    assert ride_query is not None
    assert ride_query["pickup_geo"]["$nearSphere"]["$geometry"] == point
    assert ride_query["pickup_geo"]["$nearSphere"]["$maxDistance"] == 3_000
    assert available_ride_query({
        **driver,
        "location_updated_at": now - timedelta(seconds=61),
    }) is None

    class DriverCollection:
        query = None

        def count_documents(self, _query):
            return 1

        def find(self, query, _projection):
            self.query = query
            return [{"_id": ObjectId()}]

    class Database:
        drivers = DriverCollection()

    assert len(nearby_driver_ids(Database(), point)) == 1
    assert Database.drivers.query["current_location"]["$nearSphere"]["$maxDistance"] == 3_000
    assert Database.drivers.query["availability_status"] == "online"


def test_websocket_notifies_nearby_driver_when_passenger_requests_ride(api, database, make_driver, monkeypatch):
    driver_id = make_driver()
    driver_headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"},
                     headers=driver_headers).status_code == 200
    passenger_id = database.passengers.insert_one({
        "full_name": "Asha Rao",
        "phone": "+14155550111",
    }).inserted_id
    passenger_token, _ = create_access_token(str(passenger_id), "passenger")
    passenger_headers = {"Authorization": f"Bearer {passenger_token}"}
    monkeypatch.setattr("app.routers.passengers.nearby_driver_ids", lambda *_: [str(driver_id)])

    with api.websocket_connect("/api/ws/driver-offers") as websocket:
        websocket.send_json({"type": "authenticate", "token": driver_headers["Authorization"].split()[-1]})
        assert websocket.receive_json() == {"type": "authenticated"}
        response = api.post("/api/passengers/me/rides", headers=passenger_headers, json={
            "pickup_location": "Central Station",
            "destination": "Airport",
            "pickup_coordinates": {"latitude": 30.0869, "longitude": 78.2676},
        })
        assert response.status_code == 201
        assert websocket.receive_json() == {"type": "ride_available"}


def test_docs_and_health_are_available_when_database_is_offline():
    def unavailable_database():
        raise RuntimeError("MongoDB is offline")

    app = create_app(client_factory=unavailable_database)
    with TestClient(app) as client:
        assert client.get("/docs").status_code == 200
        assert client.get("/openapi.json").status_code == 200
        assert client.get("/health").status_code == 503
        response = client.post("/api/auth/driver/login", json={"phone": "+14155550100", "password": "pass"})
        assert response.status_code == 503


def test_admin_web_origin_can_preflight_login(api):
    response = api.options("/api/auth/admin/login", headers={
        "Origin": "http://localhost:5173",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


def test_jwt_protected_profile_and_logout(api, make_driver):
    make_driver()
    token = driver_token(api)
    assert api.get("/api/drivers/me").status_code == 401
    headers = {"Authorization": f"Bearer {token}"}
    assert api.get("/api/auth/me", headers=headers).json()["role"] == "driver"
    assert api.post("/api/auth/logout", headers=headers).status_code == 204
    assert api.get("/api/drivers/me", headers=headers).status_code == 401


def test_unapproved_driver_cannot_go_online_or_accept_ride(api, database, make_driver):
    driver_id = make_driver(profile_status="pending", is_verified=False)
    ride_id = database.rides.insert_one({"pickup_location": "A", "destination": "B", "ride_status": "requested",
                                         "driver_id": None, "requested_at": datetime.now(timezone.utc)}).inserted_id
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"}, headers=headers).status_code == 403
    assert api.post(f"/api/rides/{ride_id}/accept", headers=headers).status_code == 403
    assert database.drivers.find_one({"_id": driver_id})["availability_status"] == "offline"


def test_profile_update_and_approval_fields_are_not_writable(api, database, make_driver):
    driver_id = make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    response = api.put("/api/drivers/me", json={"full_name": "  Updated Name  "}, headers=headers)
    assert response.status_code == 200
    assert response.json()["full_name"] == "Updated Name"
    forbidden = api.put("/api/drivers/me", json={"profile_status": "approved", "is_verified": True}, headers=headers)
    assert forbidden.status_code == 422
    assert database.drivers.find_one({"_id": driver_id})["profile_status"] == "approved"


def test_admin_authorization_search_and_approval_audit(api, database, make_admin, make_driver):
    driver_id = make_driver()
    assert api.get("/api/admin/drivers").status_code == 401
    driver_headers = {"Authorization": f"Bearer {driver_token(api)}"}
    assert api.get("/api/admin/drivers", headers=driver_headers).status_code == 403
    login = api.post("/api/auth/admin/login", json={"email": "admin@example.com", "password": "another-correct-horse"})
    headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    found = api.get("/api/admin/drivers?search=KA01AB1234", headers=headers)
    assert found.status_code == 200
    assert found.json()["total"] == 1
    changed = api.patch(f"/api/admin/drivers/{driver_id}/approval", json={"profile_status": "rejected"}, headers=headers)
    assert changed.status_code == 200
    assert database.admin_audit_logs.count_documents({"action": "approval_decision"}) == 1


def test_ride_acceptance_conflict_and_ownership(api, database, make_driver):
    make_driver()
    token = driver_token(api)
    headers = {"Authorization": f"Bearer {token}"}
    assert api.patch("/api/drivers/me/availability", json={"availability_status": "online"}, headers=headers).status_code == 200
    ride_id = database.rides.insert_one({"passenger_id": str(ObjectId()), "pickup_location": "A",
                                         "destination": "B", "fare_estimate": 12.5, "ride_status": "requested",
                                         "requested_at": datetime.now(timezone.utc)}).inserted_id
    accepted = api.post(f"/api/rides/{ride_id}/accept", headers=headers)
    assert accepted.status_code == 200
    assert accepted.json()["ride_status"] == "accepted"
    assert api.post(f"/api/rides/{ride_id}/accept", headers=headers).status_code == 409
    another_driver = make_driver(email="second@example.com", phone="+14155550102")
    other_token = api.post("/api/auth/driver/login", json={"phone": "+14155550102", "password": "a-correct-horse-battery"}).json()["access_token"]
    assert api.patch(f"/api/rides/{ride_id}/status", json={"ride_status": "driver_arriving"},
                     headers={"Authorization": f"Bearer {other_token}"}).status_code == 404
    assert database.rides.find_one({"_id": ride_id})["driver_id"] != another_driver


def test_ride_status_transitions(api, database, make_driver):
    make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    ride_id = database.rides.insert_one({"driver_id": database.drivers.find_one({"email": "driver@example.com"})["_id"],
                                         "pickup_location": "A", "destination": "B", "ride_status": "accepted",
                                         "requested_at": datetime.now(timezone.utc)}).inserted_id
    assert api.patch(f"/api/rides/{ride_id}/status", json={"ride_status": "in_progress"}, headers=headers).status_code == 409
    for state in ("driver_arriving", "in_progress", "completed"):
        response = api.patch(f"/api/rides/{ride_id}/status", json={"ride_status": state}, headers=headers)
        assert response.status_code == 200
    assert database.rides.find_one({"_id": ride_id})["completed_at"] is not None
    assert api.get("/api/drivers/me/stats", headers=headers).json()["completed_rides"] == 1


def test_driver_stats_reports_india_day_fare_estimates(api, database, make_driver):
    driver_id = make_driver()
    headers = {"Authorization": f"Bearer {driver_token(api)}"}
    local_today = datetime.now(ZoneInfo("Asia/Kolkata")).replace(
        hour=0, minute=0, second=0, microsecond=0,
    )
    today_start = local_today.astimezone(timezone.utc)
    tomorrow_start = (local_today + timedelta(days=1)).astimezone(timezone.utc)
    database.rides.insert_many([
        {"driver_id": driver_id, "ride_status": "completed", "completed_at": today_start + timedelta(hours=1), "fare_estimate": 101.25},
        {"driver_id": driver_id, "ride_status": "completed", "completed_at": tomorrow_start - timedelta(microseconds=1), "fare_estimate": 50.50},
        {"driver_id": driver_id, "ride_status": "completed", "completed_at": today_start - timedelta(microseconds=1), "fare_estimate": 90},
        {"driver_id": driver_id, "ride_status": "completed", "completed_at": today_start + timedelta(hours=2)},
        {"driver_id": driver_id, "ride_status": "cancelled", "completed_at": today_start + timedelta(hours=2), "fare_estimate": 200},
    ])
    other_driver_id = make_driver(email="second@example.com", phone="+14155550102")
    database.rides.insert_one({
        "driver_id": other_driver_id,
        "ride_status": "completed",
        "completed_at": today_start + timedelta(hours=1),
        "fare_estimate": 500,
    })

    stats = api.get("/api/drivers/me/stats", headers=headers)

    assert stats.status_code == 200
    assert stats.json() == {
        "completed_rides": 4,
        "cancelled_rides": 1,
        "today_completed_rides": 3,
        "today_fare_estimate": 151.75,
    }