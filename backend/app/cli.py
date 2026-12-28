import argparse
from getpass import getpass

from pymongo.errors import DuplicateKeyError

from app.core.security import hash_password
from app.database.mongodb import connect_database
from app.services.driver_service import utc_now


def create_admin() -> None:
    email = input("Admin email: ").strip().lower()
    full_name = input("Admin name: ").strip()
    password = getpass("Admin password (12+ characters): ")
    confirmation = getpass("Confirm password: ")
    if len(password) < 12 or password != confirmation:
        raise SystemExit("Passwords must match and contain at least 12 characters")
    client, database = connect_database()
    try:
        database.admins.insert_one({"email": email, "full_name": full_name,
                                    "password_hash": hash_password(password), "created_at": utc_now()})
    except DuplicateKeyError:
        raise SystemExit("An admin with that email already exists") from None
    finally:
        client.close()
    print("Admin account created.")


def create_dual_account() -> None:
    phone = input("Login phone (10-digit Indian number or E.164): ").strip()
    password = getpass("Shared password (12+ characters): ")
    confirmation = getpass("Confirm password: ")
    if len(password) < 12 or password != confirmation:
        raise SystemExit("Passwords must match and contain at least 12 characters")

    normalized = phone
    if normalized.isdigit() and len(normalized) == 10 and normalized[0] in "6789":
        normalized = f"+91{normalized}"
    if not normalized.startswith("+") or len(normalized) < 9:
        raise SystemExit("Enter a valid phone number")

    client, database = connect_database()
    try:
        now = utc_now()
        password_hash = hash_password(password)
        database.passengers.update_one(
            {"phone": normalized},
            {"$set": {
                "full_name": "RishiRide User",
                "phone": normalized,
                "password_hash": password_hash,
                "updated_at": now,
            }, "$setOnInsert": {"created_at": now}},
            upsert=True,
        )
        database.drivers.update_one(
            {"phone": normalized},
            {"$set": {
                "full_name": "RishiRide Driver",
                "phone": normalized,
                "password_hash": password_hash,
                "vehicle_type": "car",
                "vehicle_number": "DUAL0001",
                "vehicle_model": "Dual Role",
                "vehicle_colour": "Not specified",
                "driving_license_number": "DLDUAL0001",
                "profile_image_url": None,
                "profile_status": "approved",
                "availability_status": "offline",
                "is_verified": True,
                "is_suspended": False,
                "updated_at": now,
            }, "$setOnInsert": {"created_at": now}},
            upsert=True,
        )
    finally:
        client.close()
    print("Passenger and driver accounts are ready with the same login credentials.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="RishiRide administration tools")
    parser.add_argument("command", choices=["create-admin", "create-dual-account"])
    command = parser.parse_args().command
    if command == "create-admin":
        create_admin()
    elif command == "create-dual-account":
        create_dual_account()