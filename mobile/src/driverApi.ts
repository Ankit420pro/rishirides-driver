import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import type { Driver, Ride } from "./session";

const tokenKey = "rishi-driver-api-token";
const configuredApiUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
const configuredApiBase = configuredApiUrl
  ? configuredApiUrl.replace(/\/+$/, "")
  : (Platform.OS === "android" ? "http://10.0.2.2:8000" : "http://localhost:8000");
const apiBaseUrl = configuredApiBase.endsWith("/api") ? configuredApiBase : `${configuredApiBase}/api`;

type ApiOptions = {
  method?: "GET" | "POST" | "PATCH";
  body?: object;
  authenticated?: boolean;
};

type ApiDriver = {
  id: string;
  full_name: string;
  email?: string | null;
  phone: string;
  vehicle_type: Driver["vehicleType"];
  vehicle_number: string;
  profile_status: Driver["profileStatus"];
  availability_status: Driver["availabilityStatus"];
  is_verified: boolean;
};

type ApiRide = {
  id: string;
  pickup_location: string;
  pickup_coordinates?: { latitude: number; longitude: number } | null;
  destination: string;
  destination_coordinates?: { latitude: number; longitude: number } | null;
  fare_estimate?: number | null;
  ride_status: string;
  driver_id?: string | null;
  passenger_name?: string | null;
  passenger_count?: number;
  payment_method?: string;
  requested_at?: string;
  accepted_at?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
};

type TokenResponse = { access_token: string };
type DriverStats = {
  completed_rides: number;
  cancelled_rides: number;
  today_completed_rides: number;
  today_fare_estimate: number;
};

type DriverEarnings = {
  total_earnings: number;
  today_earnings: number;
  weekly_earnings: number;
  monthly_earnings: number;
  completed_rides: number;
  currency: string;
};

let cachedToken: string | null | undefined;

async function readToken(): Promise<string | null> {
  if (cachedToken !== undefined) return cachedToken;
  cachedToken = Platform.OS === "web"
    ? await AsyncStorage.getItem(tokenKey)
    : await SecureStore.getItemAsync(tokenKey);
  return cachedToken;
}

export async function storeDriverToken(token: string | null): Promise<void> {
  cachedToken = token;
  if (Platform.OS === "web") {
    if (token) await AsyncStorage.setItem(tokenKey, token);
    else await AsyncStorage.removeItem(tokenKey);
  } else if (token) {
    await SecureStore.setItemAsync(tokenKey, token);
  } else {
    await SecureStore.deleteItemAsync(tokenKey);
  }
}

function errorMessage(payload: unknown): string {
  if (typeof payload !== "object" || payload === null || !("detail" in payload)) {
    return "The request could not be completed.";
  }
  const detail = payload.detail;
  if (typeof detail === "string") return detail;
  if (Array.isArray(detail) && typeof detail[0]?.msg === "string") return detail[0].msg;
  return "The request could not be completed.";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function apiRequest<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.body) headers["Content-Type"] = "application/json";
  if (options.authenticated !== false) {
    const token = await readToken();
    if (!token) throw new Error("Sign in again to connect to the driver service.");
    headers.Authorization = `Bearer ${token}`;
  }

  let response: Response;
  try {
    response = await fetch(`${apiBaseUrl}/${path}`, {
      method: options.method ?? "GET",
      headers,
      ...(options.body ? { body: JSON.stringify(options.body) } : {}),
    });
  } catch {
    throw new Error(`Cannot reach the RishiRide API at ${apiBaseUrl}. Start the backend and check the API URL. On a physical phone, use your computer's LAN IP instead of localhost.`);
  }
  const payload = response.status === 204 ? null : await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) await storeDriverToken(null);
    throw new Error(errorMessage(payload));
  }
  return payload as T;
}

function toDriver(value: ApiDriver): Driver {
  return {
    uid: value.id,
    fullName: value.full_name,
    email: value.email ?? "",
    phone: value.phone,
    vehicleType: value.vehicle_type,
    vehicleNumber: value.vehicle_number,
    vehicleModel: value.vehicle_type,
    vehicleColour: "",
    profileStatus: value.profile_status,
    availabilityStatus: value.availability_status,
    registrationComplete: true,
    completedRides: 0,
  };
}

function toRide(value: ApiRide): Ride {
  return {
    id: value.id,
    pickup: value.pickup_location,
    pickupCoordinates: value.pickup_coordinates,
    destination: value.destination,
    destinationCoordinates: value.destination_coordinates,
    fare: value.fare_estimate ?? undefined,
    passengerName: value.passenger_name ?? undefined,
    status: value.ride_status,
    driverUid: value.driver_id ?? undefined,
    passengerCount: value.passenger_count,
    paymentType: value.payment_method,
    requestedAt: value.requested_at,
    acceptedAt: value.accepted_at ?? undefined,
    startedAt: value.started_at ?? undefined,
    completedAt: value.completed_at ?? undefined,
  };
}

export async function loginDriver(phone: string, password: string): Promise<Driver> {
  const token = await apiRequest<TokenResponse>("auth/driver/login", {
    method: "POST",
    body: { phone, password },
    authenticated: false,
  });
  await storeDriverToken(token.access_token);
  try {
    return toDriver(await apiRequest<ApiDriver>("drivers/me"));
  } catch (error) {
    await storeDriverToken(null);
    throw error;
  }
}

export async function loadDriver(): Promise<Driver> {
  return toDriver(await apiRequest<ApiDriver>("drivers/me"));
}

export async function restoreDriverSession(): Promise<Driver | null> {
  if (!await readToken()) return null;
  return loadDriver();
}

export async function fetchAvailableRides(): Promise<Ride[]> {
  const rides = await apiRequest<ApiRide[]>("rides/available");
  return rides.map(toRide);
}

export async function fetchActiveRides(): Promise<Ride[]> {
  const rides = await apiRequest<ApiRide[]>("drivers/me/rides");
  return rides.map(toRide);
}

export async function fetchRideHistory(): Promise<Ride[]> {
  const rides = await apiRequest<ApiRide[]>("drivers/me/rides/history");
  return rides.map(toRide);
}

export async function fetchDriverStats(): Promise<DriverStats> {
  return apiRequest<DriverStats>("drivers/me/stats");
}

export async function fetchDriverEarnings(): Promise<DriverEarnings> {
  return apiRequest<DriverEarnings>("drivers/me/earnings");
}

export async function updateDriverProfile(changes: {
  full_name?: string;
  email?: string;
  vehicle_type?: Driver["vehicleType"];
  vehicle_number?: string;
  vehicle_model?: string;
  vehicle_colour?: string;
}): Promise<Driver> {
  const value = await apiRequest<ApiDriver>("drivers/me", {
    method: "PATCH",
    body: changes,
  });
  return toDriver(value);
}

export async function updateDriverLocation(latitude: number, longitude: number): Promise<void> {
  await apiRequest<null>("drivers/me/location", {
    method: "PATCH",
    body: { latitude, longitude },
  });
}

export async function connectDriverOffers(
  onRideAvailable: () => void,
  onConnectionChange: (connected: boolean) => void,
): Promise<() => void> {
  const token = await readToken();
  if (!token) throw new Error("Sign in again to receive live ride offers.");

  const socket = new WebSocket(`${apiBaseUrl.replace(/^http/, "ws")}/ws/driver-offers`);
  socket.onopen = () => socket.send(JSON.stringify({ type: "authenticate", token }));
  socket.onmessage = (event) => {
    if (typeof event.data !== "string") return;
    let message: unknown;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (typeof message !== "object" || message === null || !("type" in message)) return;
    if (message.type === "authenticated") onConnectionChange(true);
    if (message.type === "ride:request:new" || message.type === "ride_available") onRideAvailable();
  };
  socket.onerror = () => onConnectionChange(false);
  socket.onclose = () => onConnectionChange(false);

  return () => socket.close();
}

export async function connectRideUpdates(
  rideId: string,
  onEvent: (message: Record<string, unknown>, socket: WebSocket) => void,
  onError: (error: Error) => void,
): Promise<() => void> {
  const token = await readToken();
  if (!token) throw new Error("Sign in again to connect to the active ride.");

  let socket: WebSocket | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let retryDelay = 1000;
  let closed = false;
  const socketUrl = `${apiBaseUrl.replace(/^http/, "ws")}/ws/rides/${encodeURIComponent(rideId)}`;

  const connect = () => {
    if (closed) return;
    const connectedSocket = new WebSocket(socketUrl);
    socket = connectedSocket;
    connectedSocket.onopen = () => {
      retryDelay = 1000;
      connectedSocket.send(JSON.stringify({ type: "authenticate", token }));
    };
    connectedSocket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let message: unknown;
      try {
        message = JSON.parse(event.data);
      } catch {
        onError(new Error("The realtime service sent an invalid ride update."));
        return;
      }
      if (!isRecord(message) || typeof message.type !== "string") {
        onError(new Error("The realtime service sent an invalid ride update."));
        return;
      }
      if (message.type === "authenticated") {
        connectedSocket.send(JSON.stringify({ type: "ride:location:subscribe" }));
      }
      onEvent(message, connectedSocket);
    };
    connectedSocket.onerror = () => onError(new Error("Could not connect to realtime ride updates."));
    connectedSocket.onclose = (event) => {
      if (closed || socket !== connectedSocket || event.code === 1008) return;
      retryTimer = setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 15000);
    };
  };

  connect();
  return () => {
    closed = true;
    if (retryTimer) clearTimeout(retryTimer);
    socket?.close();
  };
}

export async function setDriverAvailability(online: boolean): Promise<Driver> {
  const value = await apiRequest<ApiDriver>("drivers/me/availability", {
    method: "PATCH",
    body: { availability_status: online ? "online" : "offline" },
  });
  return toDriver(value);
}

export async function acceptRide(rideId: string): Promise<Ride> {
  const value = await apiRequest<ApiRide>(`rides/${encodeURIComponent(rideId)}/accept`, { method: "POST" });
  return toRide(value);
}

export async function rejectRide(rideId: string): Promise<void> {
  await apiRequest<null>(`rides/${encodeURIComponent(rideId)}/reject`, { method: "POST" });
}

export async function updateRideStatus(rideId: string, status: string): Promise<Ride> {
  const value = await apiRequest<ApiRide>(`rides/${encodeURIComponent(rideId)}/status`, {
    method: "PATCH",
    body: { ride_status: status },
  });
  return toRide(value);
}

export async function logoutDriver(): Promise<void> {
  try {
    await apiRequest<null>("auth/logout", { method: "POST" });
  } finally {
    await storeDriverToken(null);
  }
}

export async function requestDriverSignupOtp(phone: string): Promise<{ detail: string }> {
  return apiRequest("auth/driver/signup/otp", { method: "POST", body: { phone }, authenticated: false });
}

export async function submitDriverRegistration(details: {
  full_name: string;
  phone: string;
  password: string;
  otp: string;
  vehicle_type: Driver["vehicleType"];
  vehicle_number: string;
  vehicle_model: string;
  vehicle_colour: string;
  driving_license_number: string;
}): Promise<{ id: string; full_name: string; phone: string; profile_status: "pending" | "approved" | "rejected" }> {
  return apiRequest("auth/driver/signup", { method: "POST", body: details, authenticated: false });
}