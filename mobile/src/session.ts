import { useEffect, useState } from "react";
import {
  GoogleAuthProvider,
  getIdTokenResult,
  linkWithCredential,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithCredential,
  signInWithCustomToken,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from "firebase/auth";
import { doc, getDoc } from "firebase/firestore";
import { httpsCallable } from "firebase/functions";
import { GoogleSignin } from "@react-native-google-signin/google-signin";
import { Platform } from "react-native";
import { auth, db, functions } from "./firebase";

export type Driver = {
  uid: string;
  fullName: string;
  email: string;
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

async function loadDriver(user: User): Promise<Driver | null> {
  if (!db) throw new Error("Firebase is not configured. Add the project settings to mobile/.env.");
  const snapshot = await getDoc(doc(db, "drivers", user.uid));
  if (!snapshot.exists()) return null;
  return { uid: user.uid, ...snapshot.data() } as Driver;
}

async function requireDriver(user: User): Promise<Driver> {
  const token = await getIdTokenResult(user);
  if (token.claims.role !== "driver") {
    if (auth) await signOut(auth);
    throw new Error("This account is not registered as a driver.");
  }
  const profile = await loadDriver(user);
  if (!profile) {
    if (auth) await signOut(auth);
    throw new Error("No driver profile is linked to this account.");
  }
  return profile;
}

function call<TData extends object, TResult>(name: string, data: TData): Promise<TResult> {
  if (!functions) throw new Error("Firebase is not configured. Add the project settings to mobile/.env.");
  return httpsCallable<TData, TResult>(functions, name)(data).then((result) => result.data);
}

async function requestRegistration<T>(path: string, payload: object): Promise<T> {
  const baseUrl = process.env.EXPO_PUBLIC_API_URL
    || (Platform.OS === "android" ? "http://10.0.2.2:8000/api" : "http://localhost:8000/api");
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  const result = await response.json() as { detail?: string | { msg?: string }[] } & T;
  if (!response.ok) {
    const detail = typeof result.detail === "string"
      ? result.detail
      : result.detail?.[0]?.msg ?? "The registration request could not be completed.";
    throw new Error(detail);
  }
  return result;
}

export function useSession() {
  const [driver, setDriver] = useState<Driver | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [googleLinked, setGoogleLinked] = useState(false);

  async function refreshDriver() {
    const user = auth?.currentUser;
    if (!user || !db) {
      setDriver(null);
      setGoogleLinked(false);
      return;
    }
    setDriver(await loadDriver(user));
    setGoogleLinked(user.providerData.some((provider) => provider.providerId === "google.com"));
  }

  useEffect(() => {
    if (!auth || !db) {
      setLoading(false);
      return;
    }
    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      setLoading(true);
      setError("");
      try {
        const profile = user ? await loadDriver(user) : null;
        if (active) {
          setDriver(profile);
          setGoogleLinked(Boolean(user?.providerData.some((provider) => provider.providerId === "google.com")));
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Your driver profile could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function login(email: string, password: string) {
    setError("");
    try {
      if (!auth) throw new Error("Firebase is not configured. Add the project settings to mobile/.env.");
      const credential = await signInWithEmailAndPassword(auth, email, password);
      setDriver(await requireDriver(credential.user));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "We couldn't sign you in.");
      throw cause;
    }
  }

  async function loginWithGoogle(): Promise<boolean> {
    if (!auth) throw new Error("Firebase is not configured. Add the project settings to mobile/.env.");
    GoogleSignin.configure({ webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== "success") return false;
    const credential = GoogleAuthProvider.credential(response.data.idToken);
    const result = await signInWithCredential(auth, credential);
    setDriver(await requireDriver(result.user));
    return true;
  }

  async function linkGoogle(): Promise<boolean> {
    const user = auth?.currentUser;
    if (!user) throw new Error("Sign in before linking Google.");
    GoogleSignin.configure({ webClientId: process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID });
    await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
    const response = await GoogleSignin.signIn();
    if (response.type !== "success") return false;
    const credential = GoogleAuthProvider.credential(response.data.idToken);
    const linked = await linkWithCredential(user, credential);
    setGoogleLinked(linked.user.providerData.some((provider) => provider.providerId === "google.com"));
    return true;
  }

  const register = {
    requestOtp: (phone: string) => requestRegistration("registration/otp", { phone }),
    submitRegistration: (details: TemporaryRegistration) =>
      requestRegistration<{ detail: string }>("registration/submit", details),
    updateLocation: (latitude: number, longitude: number) =>
      call("updateDriverLocation", { latitude, longitude }),
    registerPushToken: (token: string) => call("registerDriverPushToken", { token }),
    setAvailability: (online: boolean) => call("setDriverAvailability", { online }),
    acceptRide: (rideId: string) => call("acceptRide", { rideId }),
    updateRide: (rideId: string, status: string) => call("updateRideStatus", { rideId, status }),
    resetPassword: (email: string) => {
      if (!auth) throw new Error("Firebase is not configured. Add the project settings to mobile/.env.");
      return sendPasswordResetEmail(auth, email);
    },
  };

  return {
    driver,
    loading,
    error,
    googleLinked,
    registrationInProgress: driver?.registrationComplete === false,
    login,
    loginWithGoogle,
    linkGoogle,
    logout: () => auth ? signOut(auth) : Promise.resolve(),
    refreshDriver,
    register,
  };
}