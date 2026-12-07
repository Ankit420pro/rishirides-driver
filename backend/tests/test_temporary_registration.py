import pytest

from app.routers import temporary_registration


@pytest.fixture(autouse=True)
def clear_pending_otps():
    with temporary_registration._pending_otps_lock:
        temporary_registration._pending_otps.clear()
    yield
    with temporary_registration._pending_otps_lock:
        temporary_registration._pending_otps.clear()


def temporary_payload(phone="+14155550109", otp="123456"):
    return {
        "full_name": "Temporary Driver",
        "phone": phone,
        "email": "temporary@example.com",
        "otp": otp,
        "vehicle_type": "car",
        "vehicle_number": "KA01AB1234",
        "vehicle_model": "Swift",
        "vehicle_colour": "White",
    }


def test_temporary_signup_verifies_otp_without_database_writes(api, database, mock_whatsapp):
    requested = api.post("/api/registration/otp", json={"phone": "+14155550109"})
    assert requested.status_code == 202
    assert mock_whatsapp["phone"] == "+14155550109"

    response = api.post(
        "/api/registration/submit",
        json=temporary_payload(otp=mock_whatsapp["code"]),
    )
    assert response.status_code == 202
    assert response.json()["saved"] is False
    assert response.json()["account_created"] is False
    assert database.drivers.count_documents({}) == 0
    assert database.signup_otps.count_documents({}) == 0


def test_temporary_signup_rejects_bad_and_replayed_codes(api, mock_whatsapp):
    api.post("/api/registration/otp", json={"phone": "+14155550109"})
    invalid = api.post("/api/registration/submit", json=temporary_payload(otp="000000"))
    assert invalid.status_code == 400

    valid_payload = temporary_payload(otp=mock_whatsapp["code"])
    assert api.post("/api/registration/submit", json=valid_payload).status_code == 202
    assert api.post("/api/registration/submit", json=valid_payload).status_code == 400


def test_temporary_signup_is_available_when_database_is_offline(mock_whatsapp):
    def unavailable_database():
        raise RuntimeError("MongoDB is offline")

    from app.main import create_app

    client_app = create_app(client_factory=unavailable_database)
    from fastapi.testclient import TestClient

    with TestClient(client_app) as client:
        requested = client.post("/api/registration/otp", json={"phone": "+14155550109"})
        assert requested.status_code == 202
        response = client.post(
            "/api/registration/submit",
            json=temporary_payload(otp=mock_whatsapp["code"]),
        )
        assert response.status_code == 202
        assert response.json()["saved"] is False
