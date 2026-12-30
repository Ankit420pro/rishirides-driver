import { useEffect, useState } from "react";
import {
  acceptRide,
  fetchActiveRides,
  fetchAvailableRides,
  fetchRideHistory,
  fetchDriverStats,
  connectDriverOffers,
  connectRideUpdates,
  loadDriver,
  loginDriver,
  logoutDriver,
  requestDriverSignupOtp,
  restoreDriverSession,
  setDriverAvailability,
  submitDriverRegistration,
  updateDriverLocation,
  updateRideStatus,
  rejectRide,
  updateDriverProfile,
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

export type RideStatus =
  | "searching"
  | "accepted"
  | "in_progress"
  | "completed"
  | "cancelled"
  | "no_driver_found";

export type Ride = {
  id: string;
  pickup: string;
  pickupCoordinates?: { latitude: number; longitude: number } | null;
  destination: string;
  destinationCoordinates?: { latitude: number; longitude: number } | null;
  estimatedMinutes?: number;
  distanceKm?: number;
  durationMin?: number;
  pickupDistanceKm?: number;
  pickupEtaMinutes?: number;
  estimatedFare?: number;
  finalFare?: number;
  currency?: "INR";
  paymentType?: string;
  paymentStatus?: string;
  passengerRating?: number;
  passengerName?: string;
  status: RideStatus;
  driverUid?: string;
  passengerCount?: number;
  requestedAt?: string;
  acceptedAt?: string;
  startedAt?: string;
  completedAt?: string;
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
    requestOtp: requestDriverSignupOtp,
    submitRegistration: submitDriverRegistration,
    fetchAvailableRides,
    fetchActiveRides,
    fetchRideHistory,
    fetchStats: fetchDriverStats,
    connectDriverOffers,
    connectRideUpdates,
    updateLocation: updateDriverLocation,
    setAvailability: setDriverAvailability,
    acceptRide,
    rejectRide,
    updateRide: updateRideStatus,
    updateProfile: updateDriverProfile,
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