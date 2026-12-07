import hashlib
import hmac
import secrets
import threading
import time
from dataclasses import dataclass

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, EmailStr, Field, field_validator

from app.core.config import get_settings
from app.models.driver import VehicleType
from app.routers.auth import limiter
from app.schemas.auth import normalize_phone
from app.services.driver_service import utc_now
from app.services.whatsapp_service import send_signup_otp

router = APIRouter(prefix="/api/registration", tags=["temporary registration"])

OTP_TTL_SECONDS = 300
MAX_OTP_ATTEMPTS = 5
MAX_PENDING_OTPS = 10_000


@dataclass
class PendingOtp:
    digest: str
    expires_at: float
    attempts: int = 0


_pending_otps: dict[str, PendingOtp] = {}
_pending_otps_lock = threading.Lock()


def _otp_digest(phone: str, code: str) -> str:
    secret = get_settings().jwt_secret.get_secret_value().encode()
    return hmac.new(secret, f"{phone}:{code}".encode(), hashlib.sha256).hexdigest()


class TemporaryOtpRequest(BaseModel):
    phone: str = Field(min_length=8, max_length=24)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return normalize_phone(value)


class TemporaryRegistration(BaseModel):
    full_name: str = Field(min_length=2, max_length=100)
    phone: str = Field(min_length=8, max_length=24)
    email: EmailStr
    otp: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    vehicle_type: VehicleType
    vehicle_number: str = Field(min_length=3, max_length=20)
    vehicle_model: str = Field(min_length=2, max_length=80)
    vehicle_colour: str = Field(min_length=2, max_length=40)

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, value: str) -> str:
        return normalize_phone(value)

    @field_validator("full_name", "vehicle_number", "vehicle_model", "vehicle_colour")
    @classmethod
    def trim_text(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("This field cannot be blank")
        return cleaned

    @field_validator("email")
    @classmethod
    def normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


@router.post("/otp", status_code=202)
@limiter.limit("5/minute")
def request_temporary_otp(request: Request, payload: TemporaryOtpRequest):
    now = time.monotonic()
    code = f"{secrets.randbelow(1_000_000):06d}"
    pending = PendingOtp(_otp_digest(payload.phone, code), now + OTP_TTL_SECONDS)
    with _pending_otps_lock:
        expired = [phone for phone, otp in _pending_otps.items() if otp.expires_at <= now]
        for phone in expired:
            del _pending_otps[phone]
        if payload.phone not in _pending_otps and len(_pending_otps) >= MAX_PENDING_OTPS:
            raise HTTPException(status_code=503, detail="Temporary registration capacity is full; try again later")
        _pending_otps[payload.phone] = pending
    try:
        send_signup_otp(payload.phone, code)
    except HTTPException:
        with _pending_otps_lock:
            if _pending_otps.get(payload.phone) is pending:
                del _pending_otps[payload.phone]
        raise
    return {"detail": "Verification code sent to WhatsApp"}


@router.post("/submit", status_code=202)
@limiter.limit("5/minute")
def submit_temporary_registration(request: Request, payload: TemporaryRegistration):
    now = time.monotonic()
    with _pending_otps_lock:
        pending = _pending_otps.get(payload.phone)
        if not pending or pending.expires_at <= now:
            _pending_otps.pop(payload.phone, None)
            raise HTTPException(status_code=400, detail="Request a new WhatsApp verification code")
        if pending.attempts >= MAX_OTP_ATTEMPTS:
            _pending_otps.pop(payload.phone, None)
            raise HTTPException(status_code=429, detail="Too many incorrect codes; request a new one")
        if not hmac.compare_digest(pending.digest, _otp_digest(payload.phone, payload.otp)):
            pending.attempts += 1
            raise HTTPException(status_code=400, detail="Invalid WhatsApp verification code")
        del _pending_otps[payload.phone]

    return {
        "detail": "Phone verified. No registration data or account was saved.",
        "account_created": False,
        "saved": False,
        "verified_at": utc_now(),
    }
