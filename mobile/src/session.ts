import { useEffect, useState } from "react";
import {
  acceptRide,
  fetchActiveRides,
  fetchAvailableRides,
  fetchDriverStats,
  loadDriver,
  loginDriver,
  logoutDriver,
  requestTemporaryOtp,
  restoreDriverSession,
  setDriverAvailability,
  submitTemporaryRegistration,
  updateRideStatus,
} from "./driverApi";

export type Driver = {
  uid: string;
  fullName: string;
  email: string | null;
  phone: string;
  vehicleType: "car" | "bike" | "auto";
  vehicleNumber: string;
  vehicleModel: string;
  vehicleColour: string;
  profileStatus: "pending" | "approved" | "rejected";
  availabilityStatus: "offline" | "online" | "on_ride";
  registrationComplete: boolean;
  completedRides: number;
};

export type Ride = {
  id: string;
  pickup: string;
  destination: string;
  fare?: number;
  estimatedMinutes?: number;
  distanceKm?: number;
  paymentType?: string;
  passengerRating?: number;
  passengerName?: string;
  status: string;
  driverUid?: string;
};

type TemporaryRegistration = {
  full_name: string;
  phone: string;
  email: string;
  otp: string;
  vehicle_type: Driver["vehicleType"];
  vehicle_number: string;
  vehicle_model: string;
  vehicle_colour: string;
};

export function useSession() {
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  async function refreshDriver() {
    setDriver(await loadDriver());
  }

  useEffect(() => {
    let active = true;
    void restoreDriverSession()
      .then((profile) => { if (active) setDriver(profile); })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Your driver profile could not be loaded.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => {
      active = false;
    };
  }, []);

  async function login(phone: string, password: string) {
    setError("");
    try {
      setDriver(await loginDriver(phone, password));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't sign you in.");
      throw cause;
    }
  }

  const register = {
    requestOtp: requestTemporaryOtp,
    submitRegistration: submitTemporaryRegistration,
    fetchAvailableRides,
    fetchActiveRides,
    fetchStats: fetchDriverStats,
    setAvailability: setDriverAvailability,
    acceptRide,
    updateRide: updateRideStatus,
  };

  async function logout() {
    try {
      await logoutDriver();
    } finally {
      setDriver(null);
    }
  }

  return {
    driver,
    loading,
    error,
    registrationInProgress: false,
    login,
    logout,
    refreshDriver,
    register,
  };
}