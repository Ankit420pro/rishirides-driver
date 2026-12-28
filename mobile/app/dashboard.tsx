import { useEffect, useMemo, useRef, useState } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Location from "expo-location";
import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession, type Driver, type Ride } from "../src/session";
import { DriverMap } from "../src/components/DriverMap";
import { UTTARAKHAND_BBOX, UTTARAKHAND_BOUNDS } from "../src/constants/uttarakhand";
import { styles } from "../src/styles";
import { navy, yellow, white, muted } from "../src/constants/theme";

type DashboardTab = "home" | "earnings" | "trips" | "alerts" | "profile";
type MapPlace = "Live" | "Rishikesh" | "Dehradun" | "Haridwar" | "Search";
type LocationSharingState = "inactive" | "waiting" | "sharing" | "error";
type PlaceSearchCategory = {
  id: string;
  label: string;
  query: string;
  aliases: string[];
  include?: string;
  historicalOnly?: boolean;
};
type PlaceSearchResult = {
  id: string;
  displayName: string;
  latitude: number;
  longitude: number;
  category: string;
  osmKey: string;
  osmValue: string;
};

const PLACE_SEARCH_CATEGORIES: PlaceSearchCategory[] = [
  { id: "places", label: "Places", query: "place", aliases: ["place", "places", "location", "locations"] },
  { id: "schools", label: "Schools", query: "school", aliases: ["school", "schools", "schooll", "scool", "schol"], include: "osm.amenity.school" },
  { id: "hospitals", label: "Hospitals", query: "hospital", aliases: ["hospital", "hospitals", "hosptial", "hospitol", "hospial"], include: "osm.amenity.hospital" },
  { id: "restaurants", label: "Restaurants", query: "restaurant", aliases: ["restaurant", "restaurants", "resturant", "restraunt"], include: "osm.amenity.restaurant" },
  { id: "cafes", label: "Cafes", query: "cafe", aliases: ["cafe", "cafes", "coffee", "cofee", "coffeeshop"], include: "osm.amenity.cafe" },
  { id: "historic", label: "Historical", query: "fort", aliases: ["historic", "historical", "historical place", "historical places", "historic place", "heritage", "fort", "monument", "historial"], include: "osm.historic,osm.tourism.museum", historicalOnly: true },
  { id: "police", label: "Police", query: "police", aliases: ["police", "police station", "police stations", "polise", "polce"], include: "osm.amenity.police" },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string): string {
  const value = record[key];
  return typeof value === "string" ? value.trim() : "";
}

function normalizeSearchText(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim().replace(/\s+/g, " ");
}

function categoryForQuery(query: string): PlaceSearchCategory | undefined {
  const normalized = normalizeSearchText(query);
  const exactCategory = PLACE_SEARCH_CATEGORIES.find((category) => category.aliases.includes(normalized));
  if (exactCategory || normalized.includes(" ")) return exactCategory;
  const candidates = PLACE_SEARCH_CATEGORIES.filter((category) => category.include)
    .map((category) => ({
      category,
      distance: editDistance(normalized, category.query),
    }))
    .filter(({ category, distance }) => distance > 0 && distance <= Math.max(1, Math.floor(category.query.length / 5)))
    .sort((first, second) => first.distance - second.distance);
  return candidates[0]?.category;
}

function editDistance(first: string, second: string): number {
  const previous = Array.from({ length: second.length + 1 }, (_value, index) => index);
  for (let firstIndex = 1; firstIndex <= first.length; firstIndex += 1) {
    let diagonal = previous[0];
    previous[0] = firstIndex;
    for (let secondIndex = 1; secondIndex <= second.length; secondIndex += 1) {
      const previousAbove = previous[secondIndex];
      previous[secondIndex] = Math.min(
        previous[secondIndex] + 1,
        previous[secondIndex - 1] + 1,
        diagonal + (first[firstIndex - 1] === second[secondIndex - 1] ? 0 : 1),
      );
      diagonal = previousAbove;
    }
  }
  return previous[second.length];
}

function parsePlaceSearchResult(value: unknown): PlaceSearchResult | null {
  if (!isRecord(value) || !isRecord(value.properties) || !isRecord(value.geometry)
    || !Array.isArray(value.geometry.coordinates)) {
    return null;
  }
  const [longitude, latitude] = value.geometry.coordinates;
  if (typeof longitude !== "number" || typeof latitude !== "number"
    || latitude < UTTARAKHAND_BOUNDS.south || latitude > UTTARAKHAND_BOUNDS.north
    || longitude < UTTARAKHAND_BOUNDS.west || longitude > UTTARAKHAND_BOUNDS.east
    || readString(value.properties, "state").toLowerCase() !== "uttarakhand"
    || readString(value.properties, "countrycode").toUpperCase() !== "IN") {
    return null;
  }
  const properties = value.properties;
  const osmKey = readString(properties, "osm_key");
  const osmValue = readString(properties, "osm_value");
  const placeName = readString(properties, "name")
    || osmValue.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase())
    || "Place";
  const area = readString(properties, "city")
    || readString(properties, "locality")
    || readString(properties, "county")
    || readString(properties, "district");
  const displayName = [placeName, readString(properties, "street"), area, "Uttarakhand"]
    .filter((part, index, parts) => part !== "" && parts.indexOf(part) === index)
    .join(", ");
  const osmId = properties.osm_id;
  const osmType = readString(properties, "osm_type");
  return {
    id: osmId === undefined ? `${latitude},${longitude}` : `${osmType}-${String(osmId)}`,
    displayName,
    latitude,
    longitude,
    category: osmValue.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase()) || "Place",
    osmKey,
    osmValue,
  };
}

function isHistoricalResult(place: PlaceSearchResult): boolean {
  return place.osmKey === "historic"
    || (place.osmKey === "tourism" && place.osmValue === "museum");
}

const MAP_REGIONS = {
  Rishikesh: { latitude: 30.0869, longitude: 78.2676, latitudeDelta: 0.012, longitudeDelta: 0.012 },
  Dehradun: { latitude: 30.3165, longitude: 78.0322, latitudeDelta: 0.012, longitudeDelta: 0.012 },
  Haridwar: { latitude: 29.9457, longitude: 78.1642, latitudeDelta: 0.012, longitudeDelta: 0.012 },
} as const;

const previewDriver: Driver = {
  uid: "sample-driver",
  fullName: "Aarav Sharma",
  email: "aarav@example.com",
  phone: "+919876543210",
  vehicleType: "car",
  vehicleNumber: "KA03AB1234",
  vehicleModel: "Swift",
  vehicleColour: "White",
  profileStatus: "approved",
  availabilityStatus: "online",
  registrationComplete: true,
  completedRides: 38,
};

const previewRides: Ride[] = [
  { id: "sample-ride-rishikesh", pickup: "Triveni Ghat, Rishikesh", destination: "Ram Jhula, Rishikesh", fare: 180, status: "requested", estimatedMinutes: 12, distanceKm: 4.5, paymentType: "Cash", passengerRating: 4.5 },
  { id: "sample-ride-dehradun", pickup: "Clock Tower, Dehradun", destination: "ISBT Dehradun", fare: 240, status: "requested", estimatedMinutes: 18, distanceKm: 6.2, paymentType: "Cash", passengerRating: 4.8 },
  { id: "sample-ride-haridwar", pickup: "Har Ki Pauri, Haridwar", destination: "Haridwar Railway Station", fare: 160, status: "requested", estimatedMinutes: 10, distanceKm: 3.1, paymentType: "Cash", passengerRating: 4.7 },
];

const previewHistory: Ride[] = [
  { id: "history-1", pickup: "Lakshman Jhula, Rishikesh", destination: "Triveni Ghat, Rishikesh", fare: 210, status: "completed", requestedAt: new Date().toISOString() },
  { id: "history-2", pickup: "Rishikesh Bus Stand", destination: "Tapovan, Rishikesh", fare: 145, status: "completed", requestedAt: new Date(Date.now() - 60 * 60 * 1000).toISOString() },
  { id: "history-3", pickup: "Har Ki Pauri, Haridwar", destination: "Railway Station, Haridwar", fare: 160, status: "cancelled", requestedAt: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString() },
];

function formatRideDate(value?: string): string {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" : date.toLocaleDateString();
}

export default function DashboardScreen({ preview = false }: { preview?: boolean }) {
  const { driver: sessionDriver, loading: sessionLoading, logout, register: actions, refreshDriver } = useSession();
  const driver = sessionDriver ?? (preview ? previewDriver : null);
  const router = useRouter();
  const [rides, setRides] = useState<Ride[]>([]);
  const [activeRides, setActiveRides] = useState<Ride[]>([]);
  const [location, setLocation] = useState<Location.LocationObjectCoords | null>(null);
  const [passengerLocation, setPassengerLocation] = useState<{ latitude: number; longitude: number } | null>(null);
  const [locationSharingState, setLocationSharingState] = useState<LocationSharingState>("inactive");
  const [liveOffersConnected, setLiveOffersConnected] = useState(false);
  const [busyRide, setBusyRide] = useState("");
  const [completedRides, setCompletedRides] = useState(0);
  const [cancelledRides, setCancelledRides] = useState(0);
  const [todayFareEstimate, setTodayFareEstimate] = useState<number>();
  const [todayCompletedRides, setTodayCompletedRides] = useState<number>();
  const [todayEarnings, setTodayEarnings] = useState<number>();
  const [totalEarnings, setTotalEarnings] = useState<number>();
  const [statsLoaded, setStatsLoaded] = useState(false);
  const [rideHistory, setRideHistory] = useState<Ride[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyProblem, setHistoryProblem] = useState("");
  const [problem, setProblem] = useState("");
  const [activeTab, setActiveTab] = useState<DashboardTab>("home");
  const [previewOnline, setPreviewOnline] = useState(true);
  const [previewActiveRide, setPreviewActiveRide] = useState<Ride | null>(null);
  const [passedRideIds, setPassedRideIds] = useState<string[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [selectedPlaceCategory, setSelectedPlaceCategory] = useState<PlaceSearchCategory | null>(null);
  const [placeResults, setPlaceResults] = useState<PlaceSearchResult[]>([]);
  const [placeSearchError, setPlaceSearchError] = useState("");
  const [placeSearchCorrection, setPlaceSearchCorrection] = useState("");
  const [placeSearchLoading, setPlaceSearchLoading] = useState(false);
  const [searchedPlace, setSearchedPlace] = useState<PlaceSearchResult | null>(null);
  const lastPlaceSearchAt = useRef(0);
  const [mapPlace, setMapPlace] = useState<MapPlace>(preview ? "Rishikesh" : "Live");
  const approved = driver?.profileStatus === "approved";
  const online = preview ? previewOnline : driver?.availabilityStatus === "online";
  const liveActiveRide = useMemo(() => activeRides.find((ride) => ["accepted", "driver_arriving", "driver_arrived", "in_progress"].includes(ride.status)), [activeRides]);
  const activeRide = preview ? previewActiveRide : liveActiveRide;
  const matchingRides = rides.filter((ride) => !passedRideIds.includes(ride.id));
  const offeredRide = activeRide || !online || !approved || activeTab !== "home" ? null : matchingRides[0] ?? null;

  useEffect(() => {
    if (preview) {
      setRides(previewRides);
      return;
    }
    if (!driver?.uid || !approved || !online) {
      setRides([]);
      return;
    }
    let active = true;
    const refresh = async () => {
      try {
        const available = await actions.fetchAvailableRides();
        if (active) setRides(available);
      } catch (error) {
        if (active) setProblem(error instanceof Error ? error.message : "Ride requests could not be loaded.");
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actions.fetchAvailableRides, approved, driver?.uid, online, preview]);

  useEffect(() => {
    if (preview || !driver?.uid || !approved || !online) {
      setLiveOffersConnected(false);
      return;
    }
    let active = true;
    let disconnect = () => {};
    void actions.connectDriverOffers(
      () => {
        void actions.fetchAvailableRides()
          .then((available) => { if (active) setRides(available); })
          .catch((error: unknown) => {
            if (active) setProblem(error instanceof Error ? error.message : "Ride requests could not be refreshed.");
          });
      },
      (connected) => { if (active) setLiveOffersConnected(connected); },
    ).then((close) => {
      if (active) disconnect = close;
      else close();
    }).catch((error: unknown) => {
      if (active) {
        setLiveOffersConnected(false);
        setProblem(error instanceof Error ? error.message : "Live offers could not connect; polling continues.");
      }
    });
    return () => {
      active = false;
      disconnect();
    };
  }, [actions.connectDriverOffers, actions.fetchAvailableRides, approved, driver?.uid, online, preview]);

  useEffect(() => {
    if (preview) {
      setActiveRides([]);
      return;
    }
    if (!driver?.uid) return;
    let active = true;
    const refresh = async () => {
      try {
        const current = await actions.fetchActiveRides();
        if (active) setActiveRides(current);
      } catch (error) {
        if (active) setProblem(error instanceof Error ? error.message : "Active rides could not be loaded.");
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 5000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actions.fetchActiveRides, driver?.uid, preview]);

  useEffect(() => {
    if (preview || !driver?.uid || !activeRide) {
      setPassengerLocation(null);
      return;
    }
    let active = true;
    let disconnect = () => {};
    void actions.connectRideUpdates(
      activeRide.id,
      (message) => {
        if (message.type !== "ride:location:updated" || message.role !== "passenger") return;
        const point = message.location;
        if (typeof point !== "object" || point === null || Array.isArray(point)) return;
        const { latitude, longitude } = point as { latitude?: unknown; longitude?: unknown };
        if (typeof latitude === "number" && typeof longitude === "number"
          && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180) {
          setPassengerLocation({ latitude, longitude });
        }
      },
      (error) => {
        if (active) setProblem(error.message);
      },
    ).then((close) => {
      if (active) disconnect = close;
      else close();
    }).catch((error: unknown) => {
      if (active) setProblem(error instanceof Error ? error.message : "Live ride location could not connect.");
    });
    return () => {
      active = false;
      disconnect();
    };
  }, [actions.connectRideUpdates, activeRide?.id, driver?.uid, preview]);

  useEffect(() => {
    if (preview) {
      setCompletedRides(previewDriver.completedRides);
      setCancelledRides(2);
      setTodayFareEstimate(previewHistory.reduce((total, ride) => (
        ride.status === "completed" ? total + (ride.fare ?? 0) : total
      ), 0));
      setTodayEarnings(previewHistory.reduce((total, ride) => (
        ride.status === "completed" ? total + (ride.fare ?? 0) : total
      ), 0));
      setTotalEarnings(previewHistory.reduce((total, ride) => (
        ride.status === "completed" ? total + (ride.fare ?? 0) : total
      ), 0));
      setTodayCompletedRides(2);
      setStatsLoaded(true);
      return;
    }
    if (!driver?.uid) return;
    let active = true;
    const refresh = async () => {
      try {
        const stats = await actions.fetchStats();
        const earnings = await actions.fetchEarnings();
        if (active) {
          setCompletedRides(stats.completed_rides);
          setCancelledRides(stats.cancelled_rides);
          setTodayFareEstimate(stats.today_fare_estimate);
          setTodayCompletedRides(stats.today_completed_rides);
          setTodayEarnings(earnings.today_earnings);
          setTotalEarnings(earnings.total_earnings);
          setStatsLoaded(true);
        }
      } catch (error) {
        if (active) {
          setProblem(error instanceof Error ? error.message : "Driver stats could not be loaded.");
          setStatsLoaded(true);
        }
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 30000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [actions.fetchStats, actions.fetchEarnings, driver?.uid, preview]);

  useEffect(() => {
    if (activeTab !== "trips") return;
    if (preview) {
      setRideHistory(previewHistory);
      setHistoryProblem("");
      return;
    }
    if (!driver?.uid) return;
    let active = true;
    setHistoryLoading(true);
    setHistoryProblem("");
    void actions.fetchRideHistory()
      .then((history) => { if (active) setRideHistory(history); })
      .catch((error: unknown) => {
        if (active) setHistoryProblem(error instanceof Error ? error.message : "Trip history could not be loaded.");
      })
      .finally(() => { if (active) setHistoryLoading(false); });
    return () => { active = false; };
  }, [actions.fetchRideHistory, activeTab, driver?.uid, preview]);

  useEffect(() => {
    if (!offeredRide) return;
    setSecondsLeft(10);
    const timer = setInterval(() => {
      setSecondsLeft((remaining) => {
        if (remaining <= 1) {
          setPassedRideIds((ids) => ids.includes(offeredRide.id) ? ids : [...ids, offeredRide.id]);
          return 0;
        }
        return remaining - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [offeredRide?.id]);

  useEffect(() => {
    if (preview || (!online && !activeRide)) {
      setLocationSharingState("inactive");
      return;
    }
    let subscription: Location.LocationSubscription | undefined;
    let cancelled = false;
    setLocationSharingState("waiting");
    const publishLocation = (coords: Location.LocationObjectCoords) => {
      setLocation(coords);
      void actions.updateLocation(coords.latitude, coords.longitude)
        .then(() => { if (!cancelled) setLocationSharingState("sharing"); })
        .catch((error: unknown) => {
          if (!cancelled) {
            setLocationSharingState("error");
            setProblem(error instanceof Error ? error.message : "Nearby ride matching could not receive your location.");
          }
        });
    };
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setLocationSharingState("error");
        setProblem("Location permission is required for nearby ride matching while online.");
        return;
      }
      const currentPosition = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced });
      if (cancelled) return;
      publishLocation(currentPosition.coords);
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 30 },
        (position) => publishLocation(position.coords),
      );
      if (cancelled) subscription.remove();
    })().catch((error: unknown) => {
      if (!cancelled) {
        setLocationSharingState("error");
        setProblem(error instanceof Error ? error.message : "Location tracking could not start.");
      }
    });
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [actions.updateLocation, online, activeRide?.id, preview]);

  async function toggleAvailability(value: boolean) {
    if (preview) {
      setPreviewOnline(value);
      return;
    }
    try {
      await actions.setAvailability(value);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Availability not changed", error instanceof Error ? error.message : "Please try again.");
    }
  }

  async function acceptRide(rideId: string) {
    if (preview) {
      const selected = rides.find((ride) => ride.id === rideId);
      if (selected) {
        setPreviewActiveRide({ ...selected, status: "accepted" });
        setRides((current) => current.filter((ride) => ride.id !== rideId));
      }
      return;
    }
    setBusyRide(rideId);
    try {
      await actions.acceptRide(rideId);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Ride is no longer available", error instanceof Error ? error.message : "Refresh and try again.");
    } finally {
      setBusyRide("");
    }
  }

  async function rejectRide(rideId: string) {
    if (preview) {
      setPassedRideIds((ids) => [...ids, rideId]);
      return;
    }
    setBusyRide(rideId);
    try {
      await actions.rejectRide(rideId);
      setRides((current) => current.filter((ride) => ride.id !== rideId));
      setPassedRideIds((ids) => [...ids, rideId]);
    } catch (error) {
      Alert.alert("Ride could not be passed", error instanceof Error ? error.message : "Refresh and try again.");
    } finally {
      setBusyRide("");
    }
  }

  async function updateRide(rideId: string, status: string) {
    if (preview) {
      setPreviewActiveRide((ride) => ride?.id === rideId ? { ...ride, status } : ride);
      if (status === "completed") setPreviewActiveRide(null);
      return;
    }
    setBusyRide(rideId);
    try {
      await actions.updateRide(rideId, status);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Ride status not updated", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setBusyRide("");
    }
  }

  async function openRideDirections(ride: Ride) {
    const target = ride.status === "in_progress"
      ? ride.destinationCoordinates
        ? `${ride.destinationCoordinates.latitude},${ride.destinationCoordinates.longitude}`
        : ride.destination
      : ride.pickupCoordinates
        ? `${ride.pickupCoordinates.latitude},${ride.pickupCoordinates.longitude}`
        : ride.pickup;
    const origin = location ? `&origin=${location.latitude},${location.longitude}` : "";
    const url = `https://www.google.com/maps/dir/?api=1${origin}&destination=${encodeURIComponent(target)}&travelmode=driving`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Navigation unavailable", "Could not open a maps app for this ride.");
    }
  }

  async function leave() {
    if (preview) {
      router.replace("/");
      return;
    }
    try {
      await logout();
    } catch (error) {
      Alert.alert("Unable to sign out", error instanceof Error ? error.message : "Please try again.");
    }
  }

  async function openStreetView() {
    const cityPlace = mapPlace === "Search" ? "Live" : mapPlace;
    const coordinates = mapPlace === "Search" && searchedPlace
      ? searchedPlace
      : cityPlace === "Live" && location
        ? location
        : cityPlace === "Live" ? MAP_REGIONS.Rishikesh : MAP_REGIONS[cityPlace];
    const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${coordinates.latitude},${coordinates.longitude}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Street View unavailable", "Street-level imagery may not be available at this location.");
    }
  }

  async function searchPlaces(category?: PlaceSearchCategory, showCorrection = true) {
    const enteredQuery = searchText.trim();
    const matchedCategory = category ?? categoryForQuery(enteredQuery);
    const categoryOnlySearch = Boolean(matchedCategory?.include);
    const query = matchedCategory && !categoryOnlySearch ? matchedCategory.query : enteredQuery;
    if (!categoryOnlySearch && query.length < 2) {
      setPlaceSearchError("Enter at least 2 characters to search for a place.");
      setPlaceResults([]);
      return;
    }
    if (placeSearchLoading) return;

    setPlaceSearchLoading(true);
    setPlaceSearchError("");
    setPlaceSearchCorrection(
      showCorrection && enteredQuery.length > 0
        && matchedCategory && normalizeSearchText(enteredQuery) !== matchedCategory.query
        ? `Corrected to ${matchedCategory.label}.`
        : "",
    );
    setPlaceResults([]);
    try {
      const waitMs = Math.max(0, 1000 - (Date.now() - lastPlaceSearchAt.current));
      if (waitMs > 0) await new Promise((resolve) => setTimeout(resolve, waitMs));
      lastPlaceSearchAt.current = Date.now();
      const parameters = new URLSearchParams({
        bbox: UTTARAKHAND_BBOX,
        countrycode: "IN",
        lang: "en",
        limit: categoryOnlySearch ? "20" : "10",
      });
      if (categoryOnlySearch && matchedCategory?.include) {
        parameters.set("include", matchedCategory.include);
      } else {
        parameters.set("q", query);
      }
      const response = await fetch(`https://photon.komoot.io/api/?${parameters.toString()}`);
      if (!response.ok) throw new Error("Place search is unavailable. Please try again.");
      const payload: unknown = await response.json();
      if (!isRecord(payload) || !Array.isArray(payload.features)) {
        throw new Error("Place search returned an unexpected response.");
      }
      const parsedResults = payload.features
        .map(parsePlaceSearchResult)
        .filter((result): result is PlaceSearchResult => result !== null);
      const results = matchedCategory?.historicalOnly
        ? parsedResults.filter(isHistoricalResult)
        : parsedResults;
      setPlaceResults(results);
      if (results.length === 0) {
        setPlaceSearchError("No matches found in Uttarakhand. Try a nearby landmark or another spelling.");
      }
    } catch (error) {
      setPlaceSearchError(error instanceof Error ? error.message : "Place search is unavailable. Please try again.");
    } finally {
      setPlaceSearchLoading(false);
    }
  }

  function selectPlace(place: PlaceSearchResult) {
    setSearchedPlace(place);
    setMapPlace("Search");
    setPlaceResults([]);
    setPlaceSearchError("");
    setSearchText("");
    setSearchOpen(false);
  }

  const cityPlace = mapPlace === "Search" ? "Live" : mapPlace;
  const initialRegion = mapPlace === "Search" && searchedPlace
    ? { latitude: searchedPlace.latitude, longitude: searchedPlace.longitude, latitudeDelta: 0.012, longitudeDelta: 0.012 }
    : cityPlace === "Live" && location
      ? { latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.009, longitudeDelta: 0.009 }
      : cityPlace === "Live" ? MAP_REGIONS.Rishikesh : MAP_REGIONS[cityPlace];
  const displayedLocation = mapPlace === "Live" ? location : null;
  const displayedSearchPlace = mapPlace === "Search" ? searchedPlace : null;

  if (sessionLoading) return <SafeAreaView style={styles.loader}><ActivityIndicator color={yellow} size="large" /></SafeAreaView>;
  if (!driver) return <Redirect href="/" />;

  const earnings = preview
    ? previewHistory.reduce((total, ride) => ride.status === "completed" ? total + (ride.fare ?? 0) : total, 0)
    : (todayEarnings ?? todayFareEstimate);
  const todayRides = preview ? 2 : todayCompletedRides;

  return (
    <SafeAreaView style={dashboardStyles.safe}>
      <View style={dashboardStyles.stage}>
        <DriverMap
          location={displayedLocation}
          initialRegion={initialRegion}
          searchPlace={displayedSearchPlace}
          ridePickup={activeRide?.pickupCoordinates
            ? { ...activeRide.pickupCoordinates, label: activeRide.pickup }
            : null}
          rideDestination={activeRide?.destinationCoordinates
            ? { ...activeRide.destinationCoordinates, label: activeRide.destination }
            : null}
          passengerLocation={passengerLocation}
          preview={preview}
        />
        <View style={[dashboardStyles.topBar, online ? dashboardStyles.onlineBar : dashboardStyles.offlineBar]}>
          <View style={dashboardStyles.topBarInner}>
            <View style={dashboardStyles.onlineHeading}>
              <View style={dashboardStyles.onlineStatusCopy}>
                <Text style={dashboardStyles.onlineTitle}>{online ? "You’re online" : "You’re offline"}</Text>
                {online && !preview ? <Text style={dashboardStyles.connectionHint}>{liveOffersConnected ? "Live offers · polling backup" : "Polling offers"}</Text> : null}
              </View>
              {online ? <MaterialCommunityIcons name="check-circle" size={19} color={white} /> : null}
            </View>
            <Switch
              accessibilityLabel="Driver availability"
              value={Boolean(online)}
              onValueChange={(value) => void toggleAvailability(value)}
              disabled={!preview && (!approved || Boolean(activeRide))}
              trackColor={{ false: "#6E7886", true: "#119754" }}
              thumbColor={white}
            />
            <Pressable accessibilityRole="button" accessibilityLabel="Search places" style={dashboardStyles.headerIcon} onPress={() => setSearchOpen((visible) => !visible)}>
              <MaterialCommunityIcons name={searchOpen ? "close" : "magnify"} size={25} color={white} />
            </Pressable>
          </View>
        </View>
        <Pressable
          accessibilityRole="link"
          style={[dashboardStyles.mapAttribution, (offeredRide || activeRide || activeTab !== "home") && dashboardStyles.mapAttributionRaised]}
          onPress={() => void Linking.openURL("https://www.openstreetmap.org/copyright")}
        >
          <Text style={dashboardStyles.mapAttributionText}>© OpenStreetMap contributors</Text>
        </Pressable>

        <View pointerEvents="box-none" style={dashboardStyles.topOverlay}>
          <View style={dashboardStyles.earningsCard}>
            <View style={dashboardStyles.earningsCopy}>
              <Text style={dashboardStyles.earningsLabel}>{preview ? "Sample fare estimates" : "Today’s estimated fares"}</Text>
              <Text style={dashboardStyles.ridesPill}>{todayRides === undefined ? "Trips loading" : `${todayRides} trips today`}</Text>
            </View>
            <Text style={dashboardStyles.earningsValue}>{earnings === undefined ? "N/A" : `~₹${earnings.toFixed(2)}`}</Text>
          </View>
        </View>

        {!searchOpen && mapPlace === "Search" && searchedPlace ? (
          <View style={dashboardStyles.mapCityStripWrap}>
            <View style={dashboardStyles.selectedPlaceStrip}>
              <View style={dashboardStyles.selectedPlaceCopy}>
                <Text style={dashboardStyles.selectedPlaceEyebrow}>MAP LOCATION</Text>
                <Text numberOfLines={1} style={dashboardStyles.selectedPlaceName}>{searchedPlace.displayName}</Text>
              </View>
              <Pressable accessibilityRole="button" style={dashboardStyles.selectedStreetView} onPress={() => void openStreetView()}>
                <MaterialCommunityIcons name="google-street-view" size={16} color={white} />
                <Text style={dashboardStyles.selectedStreetViewText}>Street View</Text>
              </Pressable>
            </View>
          </View>
        ) : null}

        {!searchOpen && mapPlace !== "Search" ? <View style={dashboardStyles.mapCityStripWrap}>
          <View style={dashboardStyles.mapCityStrip}>
            {(["Live", "Rishikesh", "Dehradun", "Haridwar"] as const).map((place) => (
              <Pressable key={place} accessibilityRole="button" accessibilityLabel={`Show ${place} map`} accessibilityState={{ selected: mapPlace === place }} style={[dashboardStyles.mapCityButton, mapPlace === place && dashboardStyles.mapCitySelected]} onPress={() => { setSearchedPlace(null); setMapPlace(place); }}>
                <Text style={[dashboardStyles.mapCityText, mapPlace === place && dashboardStyles.mapCitySelectedText]}>{place}</Text>
              </Pressable>
            ))}
          </View>
        </View> : null}

        {searchOpen ? (
          <View pointerEvents="box-none" style={dashboardStyles.searchOverlay}>
            <View style={dashboardStyles.searchPanel}>
              <MaterialCommunityIcons name="magnify" size={20} color={muted} />
              <TextInput
                value={searchText}
                onChangeText={(text) => {
                  setSearchText(text);
                  setSelectedPlaceCategory(null);
                  setPlaceResults([]);
                  setPlaceSearchError("");
                  setPlaceSearchCorrection("");
                }}
                onSubmitEditing={() => void searchPlaces(selectedPlaceCategory ?? categoryForQuery(searchText))}
                returnKeyType="search"
                autoFocus
                placeholder="Search a place or category"
                placeholderTextColor="#8C95A4"
                style={dashboardStyles.searchInput}
              />
              {searchText ? <Pressable accessibilityRole="button" accessibilityLabel="Clear place search" onPress={() => { setSearchText(""); setSelectedPlaceCategory(null); setPlaceResults([]); setPlaceSearchError(""); setPlaceSearchCorrection(""); }}><MaterialCommunityIcons name="close-circle" size={19} color={muted} /></Pressable> : null}
              <Pressable accessibilityRole="button" accessibilityLabel="Find places" disabled={placeSearchLoading} style={dashboardStyles.searchSubmit} onPress={() => void searchPlaces(selectedPlaceCategory ?? categoryForQuery(searchText))}>
                {placeSearchLoading ? <ActivityIndicator size="small" color={navy} /> : <MaterialCommunityIcons name="arrow-right" size={20} color={navy} />}
              </Pressable>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={dashboardStyles.searchCategoryList} contentContainerStyle={dashboardStyles.searchCategoryContent}>
              {PLACE_SEARCH_CATEGORIES.map((category) => (
                <Pressable
                  key={category.id}
                  accessibilityRole="button"
                  accessibilityLabel={`Search ${category.label.toLowerCase()} in Uttarakhand`}
                  style={[dashboardStyles.searchCategory, selectedPlaceCategory?.id === category.id && dashboardStyles.searchCategorySelected]}
                  onPress={() => {
                    setSearchText(category.query);
                    setSelectedPlaceCategory(category);
                    void searchPlaces(category, false);
                  }}
                >
                  <Text style={[dashboardStyles.searchCategoryText, selectedPlaceCategory?.id === category.id && dashboardStyles.searchCategoryTextSelected]}>{category.label}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <View style={dashboardStyles.searchResults}>
              <Text style={dashboardStyles.searchHint}>Uttarakhand only · typo-tolerant place search.</Text>
              {placeSearchCorrection ? <Text style={dashboardStyles.searchCorrection}>{placeSearchCorrection}</Text> : null}
              {placeSearchError ? <Text style={dashboardStyles.searchError}>{placeSearchError}</Text> : null}
              {placeSearchLoading ? <Text style={dashboardStyles.searchHint}>Searching Uttarakhand places…</Text> : null}
              <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {placeResults.map((place) => (
                  <Pressable key={place.id} accessibilityRole="button" style={dashboardStyles.searchResult} onPress={() => selectPlace(place)}>
                    <MaterialCommunityIcons name="map-marker-outline" size={18} color="#D9534F" />
                    <View style={dashboardStyles.searchResultCopy}>
                      <Text numberOfLines={2} style={dashboardStyles.searchResultText}>{place.displayName}</Text>
                      <Text style={dashboardStyles.searchResultCategory}>{place.category}</Text>
                    </View>
                    <MaterialCommunityIcons name="chevron-right" size={18} color={muted} />
                  </Pressable>
                ))}
              </ScrollView>
            </View>
          </View>
        ) : null}

        <View style={[dashboardStyles.mapControls, offeredRide && dashboardStyles.mapControlsRaised, activeRide && dashboardStyles.mapControlsRaised]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Safety information" style={dashboardStyles.mapButton} onPress={() => Alert.alert("Safety & location", `Driver profile: ${driver.profileStatus}. ${locationSharingState === "sharing" ? "Your location is shared with dispatch for nearby ride matching while online or on a trip." : "Your location is not currently being sent to dispatch."} It is not sent to support.`)}>
            <MaterialCommunityIcons name="shield-check" size={21} color="#16243D" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Open Street View" style={dashboardStyles.mapButton} onPress={() => void openStreetView()}>
            <MaterialCommunityIcons name="google-street-view" size={21} color="#16243D" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Recenter map" style={dashboardStyles.mapButton} onPress={() => { setSearchedPlace(null); setMapPlace("Live"); }}>
            <MaterialCommunityIcons name="crosshairs-gps" size={21} color="#16243D" />
          </Pressable>
        </View>

        {activeTab === "home" && activeRide ? (
          <View pointerEvents="box-none" style={dashboardStyles.bottomOverlay}>
            <View style={dashboardStyles.detailSheet}>
              <View style={dashboardStyles.sheetTopline}>
                <Text style={dashboardStyles.sheetTitle}>Ride detail</Text>
                <View style={dashboardStyles.completedBadge}><Text style={dashboardStyles.completedText}>{activeRide.status.replace("_", " ").toUpperCase()}</Text></View>
              </View>
              <View style={dashboardStyles.detailFareRow}>
                <Text style={dashboardStyles.detailFare}>{activeRide.fare === undefined ? "₹ —" : `₹${activeRide.fare.toFixed(2)}`}</Text>
                <Text style={dashboardStyles.detailDate}>Active ride</Text>
              </View>
              <View style={dashboardStyles.tripFacts}>
                <View style={dashboardStyles.tripFact}><Text style={dashboardStyles.factLabel}>TIME</Text><Text style={dashboardStyles.factValue}>{activeRide.estimatedMinutes ? `${activeRide.estimatedMinutes} min` : "—"}</Text></View>
                <View style={dashboardStyles.tripFact}><Text style={dashboardStyles.factLabel}>LENGTH</Text><Text style={dashboardStyles.factValue}>{activeRide.distanceKm ? `${activeRide.distanceKm} km` : "—"}</Text></View>
                <View style={dashboardStyles.tripFact}><Text style={dashboardStyles.factLabel}>PAYMENT</Text><Text style={dashboardStyles.factValue}>{activeRide.paymentType ?? "—"}</Text></View>
              </View>
              <View style={dashboardStyles.routeDetails}>
                <View style={dashboardStyles.routeStops}>
                  <View style={dashboardStyles.pickupDot} /><View style={dashboardStyles.routeStem} /><View style={dashboardStyles.dropDot} />
                </View>
                <View style={dashboardStyles.routeAddresses}>
                  <Text numberOfLines={2} style={dashboardStyles.routeAddress}>{activeRide.pickup}</Text>
                  <Text numberOfLines={2} style={dashboardStyles.routeAddress}>{activeRide.destination}</Text>
                </View>
              </View>
              {passengerLocation ? (
                <Text style={dashboardStyles.panelHint}>
                  Passenger location: {passengerLocation.latitude.toFixed(5)}, {passengerLocation.longitude.toFixed(5)}
                </Text>
              ) : null}
              <Pressable style={dashboardStyles.historyLink} onPress={() => void openRideDirections(activeRide)}>
                <Text style={dashboardStyles.historyLinkText}>
                  {activeRide.status === "in_progress" ? "Navigate to destination" : "Navigate to pickup"}
                </Text>
                <MaterialCommunityIcons name="open-in-new" size={18} color={navy} />
              </Pressable>
              <Pressable style={dashboardStyles.helpRow} onPress={() => Alert.alert("Ride support", "Contact support if you need help with this trip.")}><Text style={dashboardStyles.helpText}>Having an issue with this customer?</Text><MaterialCommunityIcons name="chevron-right" size={19} color={muted} /></Pressable>
              <Pressable
                style={[dashboardStyles.primaryAction, busyRide === activeRide.id && { opacity: 0.6 }]}
                disabled={busyRide === activeRide.id}
                onPress={() => void updateRide(activeRide.id, activeRide.status === "accepted"
                  ? "driver_arriving"
                  : activeRide.status === "driver_arriving"
                    ? "driver_arrived"
                    : activeRide.status === "driver_arrived"
                      ? "in_progress"
                      : "completed")}
              >
                {busyRide === activeRide.id ? <ActivityIndicator color={white} /> : (
                  <Text style={dashboardStyles.primaryActionText}>
                    {activeRide.status === "accepted"
                      ? "On my way"
                      : activeRide.status === "driver_arriving"
                        ? "I’ve arrived"
                        : activeRide.status === "driver_arrived"
                          ? "Pick Up Passenger / Start Ride"
                          : "End Ride"}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        ) : activeTab === "home" && offeredRide ? (
          <View pointerEvents="box-none" style={dashboardStyles.bottomOverlay}>
            <View style={dashboardStyles.offerSheet}>
              <View style={dashboardStyles.offerHeader}>
                <View style={dashboardStyles.countdownCircle}><Text style={dashboardStyles.countdownText}>{secondsLeft}</Text></View>
                <View style={dashboardStyles.offerFareBlock}>
                  <Text style={dashboardStyles.offerFare}>{offeredRide.fare === undefined ? "₹ —" : `₹${offeredRide.fare.toFixed(2)}`}</Text>
                  <Text style={dashboardStyles.offerMeta}>{offeredRide.estimatedMinutes ? `${offeredRide.estimatedMinutes} min` : "Trip offer"}{offeredRide.distanceKm ? ` · ${offeredRide.distanceKm} km` : ""}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="Pass on ride" disabled={Boolean(busyRide)} style={dashboardStyles.passButton} onPress={() => void rejectRide(offeredRide.id)}>
                  <Text style={dashboardStyles.passText}>Pass</Text><MaterialCommunityIcons name="close" size={18} color={white} />
                </Pressable>
              </View>
              <Text style={dashboardStyles.paymentLine}>{offeredRide.paymentType ?? "Payment details on trip"}{offeredRide.passengerRating ? `  ·  ★ ${offeredRide.passengerRating.toFixed(1)}` : ""}</Text>
              <View style={dashboardStyles.offerRoute}>
                <View style={dashboardStyles.routeStops}><View style={dashboardStyles.pickupDot} /><View style={dashboardStyles.routeStem} /><View style={dashboardStyles.dropDot} /></View>
                <View style={dashboardStyles.routeAddresses}>
                  <Text numberOfLines={1} style={dashboardStyles.offerAddress}>{offeredRide.pickup}</Text>
                  <Text numberOfLines={1} style={dashboardStyles.offerAddress}>{offeredRide.destination}</Text>
                </View>
              </View>
              <Pressable style={dashboardStyles.primaryAction} disabled={Boolean(busyRide)} onPress={() => void acceptRide(offeredRide.id)}>
                {busyRide === offeredRide.id ? <ActivityIndicator color={white} /> : <Text style={dashboardStyles.primaryActionText}>Tap to accept</Text>}
              </Pressable>
            </View>
          </View>
        ) : activeTab === "home" && (!online || !approved || problem) ? (
          <View pointerEvents="box-none" style={dashboardStyles.bottomOverlay}>
            <View style={dashboardStyles.statusSheet}>
              <MaterialCommunityIcons name={!approved ? "shield-lock-outline" : problem ? "alert-circle-outline" : "power"} size={21} color={navy} />
              <View style={dashboardStyles.statusCopy}>
                <Text style={dashboardStyles.statusTitle}>{!approved ? "Approval required" : problem ? "Location or ride update" : "You’re offline"}</Text>
                <Text style={dashboardStyles.statusSub}>{problem || (!approved ? "Your profile needs approval before you can receive requests." : "Switch on availability when you’re ready to drive.")}</Text>
              </View>
            </View>
          </View>
        ) : null}

        {activeTab !== "home" ? (
          <View pointerEvents="box-none" style={dashboardStyles.bottomOverlay}>
            <View style={dashboardStyles.tabPanel}>
              {activeTab === "earnings" ? <>
                <Text style={dashboardStyles.panelEyebrow}>{preview ? "SAMPLE · FARE ESTIMATE" : "FARE ESTIMATE"}</Text>
                <Text style={dashboardStyles.panelTitle}>Today’s completed fares</Text>
                <Text style={dashboardStyles.panelAmount}>{!statsLoaded ? "Loading…" : earnings === undefined ? "Unavailable" : `~₹${earnings.toFixed(2)}`}</Text>
                <Text style={dashboardStyles.panelHint}>{!statsLoaded ? "Loading today’s trip totals." : earnings === undefined ? "Today’s fare estimates are unavailable." : `${todayRides ?? 0} completed trips · Estimate only, not a payout.`}</Text>
                <View style={dashboardStyles.performanceStats}>
                  <View style={dashboardStyles.performanceStat}>
                    <Text style={dashboardStyles.performanceValue}>{completedRides}</Text>
                    <Text style={dashboardStyles.performanceLabel}>COMPLETED</Text>
                  </View>
                  <View style={dashboardStyles.performanceDivider} />
                  <View style={dashboardStyles.performanceStat}>
                    <Text style={dashboardStyles.performanceValue}>{cancelledRides}</Text>
                    <Text style={dashboardStyles.performanceLabel}>CANCELLED</Text>
                  </View>
                </View>
                <Pressable style={dashboardStyles.historyLink} onPress={() => setActiveTab("trips")}>
                  <Text style={dashboardStyles.historyLinkText}>View trip history</Text>
                  <MaterialCommunityIcons name="chevron-right" size={19} color={navy} />
                </Pressable>
              </> : activeTab === "trips" ? <>
                <Text style={dashboardStyles.panelEyebrow}>YOUR ACTIVITY</Text>
                <Text style={dashboardStyles.panelTitle}>Trip history</Text>
                {historyLoading ? <ActivityIndicator style={dashboardStyles.historyLoading} color={navy} /> : null}
                {historyProblem ? <Text style={dashboardStyles.panelHint}>{historyProblem}</Text> : null}
                {!historyLoading && !historyProblem && rideHistory.length === 0 ? (
                  <Text style={dashboardStyles.panelHint}>Completed and cancelled trips will appear here.</Text>
                ) : null}
                <ScrollView style={dashboardStyles.historyList} showsVerticalScrollIndicator={false}>
                  {rideHistory.map((ride) => (
                    <View key={ride.id} style={dashboardStyles.historyRow}>
                      <View style={dashboardStyles.historyIcon}>
                        <MaterialCommunityIcons name={ride.status === "completed" ? "check" : "close"} size={16} color={ride.status === "completed" ? "#228550" : "#B74747"} />
                      </View>
                      <View style={dashboardStyles.historyRoute}>
                        <Text numberOfLines={1} style={dashboardStyles.historyAddress}>{ride.pickup}</Text>
                        <Text numberOfLines={1} style={dashboardStyles.historyDestination}>{ride.destination}</Text>
                        <Text style={dashboardStyles.historyDate}>{formatRideDate(ride.completedAt ?? ride.requestedAt)}</Text>
                      </View>
                      <Text style={dashboardStyles.historyFare}>{ride.fare === undefined ? "—" : `~₹${ride.fare.toFixed(0)}`}</Text>
                    </View>
                  ))}
                </ScrollView>
              </> : activeTab === "alerts" ? <>
                <Text style={dashboardStyles.panelEyebrow}>SAFETY & COMPLIANCE</Text>
                <Text style={dashboardStyles.panelTitle}>Driver status</Text>
                <View style={dashboardStyles.safetyStatus}>
                  <MaterialCommunityIcons name={driver.profileStatus === "approved" ? "shield-check" : "shield-alert-outline"} size={20} color={driver.profileStatus === "approved" ? "#228550" : "#B88616"} />
                  <View style={dashboardStyles.safetyCopy}>
                    <Text style={dashboardStyles.safetyTitle}>Profile {driver.profileStatus}</Text>
                    <Text style={dashboardStyles.safetySubtitle}>{driver.vehicleModel || driver.vehicleType} · {driver.vehicleNumber}</Text>
                  </View>
                </View>
                <Text style={dashboardStyles.panelHint}>{locationSharingState === "sharing" ? "Live location is shared with dispatch for nearby ride matching while online or on a trip." : locationSharingState === "waiting" ? "Waiting to send your current location for nearby ride matching." : locationSharingState === "error" ? "Location sharing is unavailable; nearby ride matching may not work." : "You’re offline; your location is not being sent to dispatch."}</Text>
                <Text style={dashboardStyles.safetyNotice}>Emergency and in-app support services are not connected yet.</Text>
              </> : <>
                <Text style={dashboardStyles.panelEyebrow}>DRIVER PROFILE</Text>
                <Text style={dashboardStyles.panelTitle}>{driver.fullName}</Text>
                <View style={dashboardStyles.profileRows}>
                  <Text style={dashboardStyles.profileLine}>{driver.phone}</Text>
                  <Text style={dashboardStyles.profileLine}>{driver.email || "No email on file"}</Text>
                  <Text style={dashboardStyles.profileLine}>{driver.vehicleModel || driver.vehicleType} · {driver.vehicleNumber}</Text>
                  <Text style={dashboardStyles.profileLine}>Profile {driver.profileStatus}</Text>
                </View>
                <Pressable style={dashboardStyles.profileLink} onPress={() => void leave()}><MaterialCommunityIcons name="logout" size={18} color="#B74747" /><Text style={dashboardStyles.profileLogout}>Sign out</Text></Pressable>
              </>}
            </View>
          </View>
        ) : null}

        <View pointerEvents="box-none" style={dashboardStyles.bottomNavWrap}>
          <View style={dashboardStyles.bottomTabs}>
            {([
              ["home", "home-variant", "Home"],
              ["earnings", "chart-bar", "Earnings"],
              ["trips", "car-multiple", "Trips"],
              ["alerts", "shield-check-outline", "Safety"],
              ["profile", "account-outline", "Profile"],
            ] as const).map(([tab, icon, label]) => (
              <Pressable key={tab} accessibilityRole="button" accessibilityLabel={label} style={dashboardStyles.tabButton} onPress={() => setActiveTab(tab)}>
                <MaterialCommunityIcons name={icon} size={22} color={activeTab === tab ? "#20B66C" : "#727987"} />
                <Text style={[dashboardStyles.tabLabel, activeTab === tab && dashboardStyles.tabLabelActive]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>
      </View>
    </SafeAreaView>
  );
}

const dashboardStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#E9EBF0" },
  stage: { flex: 1, position: "relative", overflow: "hidden", backgroundColor: "#E7EAED" },
  topBar: { minHeight: 62, justifyContent: "center", zIndex: 1000 },
  topBarInner: { width: "100%", maxWidth: 480, minHeight: 62, alignSelf: "center", paddingHorizontal: 16, flexDirection: "row", alignItems: "center", gap: 12 },
  onlineBar: { backgroundColor: "#22B96B" },
  offlineBar: { backgroundColor: "#596477" },
  onlineHeading: { flex: 1, flexDirection: "row", alignItems: "center", gap: 7 },
  onlineStatusCopy: { flex: 1, gap: 2 },
  onlineTitle: { color: white, fontSize: 17, fontWeight: "800" },
  connectionHint: { color: "#E2F8EC", fontSize: 9, fontWeight: "700" },
  headerIcon: { width: 38, height: 38, alignItems: "center", justifyContent: "center" },
  topOverlay: { position: "absolute", top: 74, left: 0, right: 0, paddingHorizontal: 12, alignItems: "center", zIndex: 900 },
  earningsCard: { width: "100%", maxWidth: 460, minHeight: 64, backgroundColor: white, borderRadius: 11, paddingHorizontal: 14, paddingVertical: 10, flexDirection: "row", alignItems: "center", justifyContent: "space-between", elevation: 5, shadowColor: "#14203B", shadowOpacity: 0.14, shadowRadius: 14, shadowOffset: { width: 0, height: 4 } },
  earningsCopy: { gap: 5 },
  earningsLabel: { color: "#1B2028", fontSize: 13, fontWeight: "700" },
  ridesPill: { alignSelf: "flex-start", color: white, backgroundColor: "#25B76E", paddingHorizontal: 7, paddingVertical: 3, borderRadius: 5, overflow: "hidden", fontSize: 9, fontWeight: "700" },
  earningsValue: { backgroundColor: "#111111", borderRadius: 5, overflow: "hidden", paddingHorizontal: 9, paddingVertical: 6, color: white, fontSize: 15, fontWeight: "900" },
  searchOverlay: { position: "absolute", top: 146, left: 0, right: 0, paddingHorizontal: 12, alignItems: "center", zIndex: 950 },
  mapCityStripWrap: { position: "absolute", top: 146, left: 0, right: 0, paddingHorizontal: 12, alignItems: "center", zIndex: 850 },
  mapCityStrip: { width: "100%", maxWidth: 460, minHeight: 34, padding: 3, flexDirection: "row", alignItems: "center", backgroundColor: "rgba(255,255,255,0.96)", borderRadius: 9, elevation: 4 },
  mapCityButton: { flex: 1, minWidth: 0, minHeight: 28, paddingHorizontal: 3, alignItems: "center", justifyContent: "center", borderRadius: 7 },
  mapCitySelected: { backgroundColor: "#22B96B" },
  mapCityText: { color: "#58616E", fontSize: 9, fontWeight: "800" },
  mapCitySelectedText: { color: white },
  selectedPlaceStrip: { width: "100%", maxWidth: 460, minHeight: 48, padding: 8, flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: white, borderRadius: 10, elevation: 5 },
  selectedPlaceCopy: { flex: 1, gap: 3 },
  selectedPlaceEyebrow: { color: "#788291", fontSize: 8, fontWeight: "800" },
  selectedPlaceName: { color: navy, fontSize: 11, fontWeight: "700" },
  selectedStreetView: { minHeight: 34, paddingHorizontal: 9, flexDirection: "row", alignItems: "center", gap: 4, backgroundColor: "#202B3D", borderRadius: 7 },
  selectedStreetViewText: { color: white, fontSize: 10, fontWeight: "700" },
  searchPanel: { width: "100%", maxWidth: 460, minHeight: 48, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: white, borderRadius: 10, elevation: 6 },
  searchInput: { flex: 1, color: navy, fontSize: 13, paddingVertical: 9, outlineStyle: "none" } as never,
  searchSubmit: { width: 30, height: 34, alignItems: "center", justifyContent: "center" },
  searchCategoryList: { width: "100%", maxWidth: 460, maxHeight: 35, marginTop: 5 },
  searchCategoryContent: { alignItems: "center", gap: 6, paddingRight: 8 },
  searchCategory: { minHeight: 29, paddingHorizontal: 10, alignItems: "center", justifyContent: "center", backgroundColor: white, borderRadius: 15, elevation: 3 },
  searchCategorySelected: { backgroundColor: "#22B96B" },
  searchCategoryText: { color: "#58616E", fontSize: 10, fontWeight: "700" },
  searchCategoryTextSelected: { color: white },
  searchResults: { width: "100%", maxWidth: 460, maxHeight: 230, marginTop: 5, paddingHorizontal: 10, backgroundColor: white, borderRadius: 10, elevation: 6 },
  searchError: { paddingVertical: 10, color: "#A42D2D", fontSize: 11, fontWeight: "600" },
  searchHint: { paddingVertical: 10, color: muted, fontSize: 11 },
  searchCorrection: { paddingTop: 8, color: "#16864B", fontSize: 11, fontWeight: "700" },
  searchResult: { minHeight: 45, paddingVertical: 7, flexDirection: "row", alignItems: "center", gap: 8, borderTopWidth: 1, borderTopColor: "#EFF1F4" },
  searchResultCopy: { flex: 1, gap: 2 },
  searchResultText: { flex: 1, color: navy, fontSize: 11, lineHeight: 15 },
  searchResultCategory: { color: muted, fontSize: 9, textTransform: "capitalize" },
  mapControls: { position: "absolute", left: 13, bottom: 81, gap: 8, zIndex: 800 },
  mapControlsRaised: { bottom: 344 },
  mapAttribution: { position: "absolute", right: 12, bottom: 78, zIndex: 700, backgroundColor: "rgba(255,255,255,0.9)", borderRadius: 4, paddingHorizontal: 5, paddingVertical: 3 },
  mapAttributionRaised: { bottom: 342 },
  mapAttributionText: { color: "#38404B", fontSize: 8 },
  mapButton: { width: 42, height: 42, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: white, elevation: 4, shadowColor: "#17233A", shadowOpacity: 0.16, shadowRadius: 6, shadowOffset: { width: 0, height: 2 } },
  bottomOverlay: { position: "absolute", left: 0, right: 0, bottom: 76, paddingHorizontal: 12, alignItems: "center", zIndex: 900 },
  offerSheet: { width: "100%", maxWidth: 460, padding: 13, backgroundColor: white, borderRadius: 15, elevation: 9, shadowColor: "#111827", shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 5 } },
  offerHeader: { flexDirection: "row", alignItems: "center", gap: 11 },
  countdownCircle: { width: 43, height: 43, borderRadius: 22, borderWidth: 2, borderColor: "#25B96E", alignItems: "center", justifyContent: "center" },
  countdownText: { color: "#20B66C", fontSize: 17, fontWeight: "800" },
  offerFareBlock: { flex: 1 },
  offerFare: { color: "#111111", fontSize: 20, fontWeight: "900" },
  offerMeta: { color: "#4E5663", fontSize: 12, marginTop: 2 },
  passButton: { minHeight: 34, paddingHorizontal: 10, borderRadius: 8, backgroundColor: "#5D626A", flexDirection: "row", alignItems: "center", gap: 5 },
  passText: { color: white, fontSize: 11, fontWeight: "800" },
  paymentLine: { color: "#69717D", fontSize: 11, marginTop: 5, marginLeft: 54 },
  offerRoute: { flexDirection: "row", alignItems: "stretch", marginTop: 9, gap: 9 },
  routeStops: { alignItems: "center", justifyContent: "center", width: 11, paddingVertical: 2 },
  pickupDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#27B972" },
  routeStem: { flex: 1, minHeight: 13, width: 1, borderLeftWidth: 1, borderStyle: "dashed", borderColor: "#A8AFB9" },
  dropDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: "#E2644B" },
  routeAddresses: { flex: 1, justifyContent: "space-between", gap: 7 },
  offerAddress: { color: "#454B54", fontSize: 11, lineHeight: 15 },
  primaryAction: { minHeight: 42, marginTop: 11, borderRadius: 9, backgroundColor: "#101010", alignItems: "center", justifyContent: "center" },
  primaryActionText: { color: white, fontSize: 14, fontWeight: "800" },
  detailSheet: { width: "100%", maxWidth: 460, maxHeight: "72%", paddingHorizontal: 14, paddingTop: 13, paddingBottom: 12, backgroundColor: white, borderRadius: 15, elevation: 9, shadowColor: "#111827", shadowOpacity: 0.2, shadowRadius: 18, shadowOffset: { width: 0, height: 5 } },
  sheetTopline: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  sheetTitle: { color: "#111820", fontSize: 15, fontWeight: "800" },
  completedBadge: { backgroundColor: "#26BA70", borderRadius: 12, paddingHorizontal: 9, paddingVertical: 4 },
  completedText: { color: white, fontSize: 10, fontWeight: "800" },
  detailFareRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8 },
  detailFare: { color: "#111111", fontSize: 20, fontWeight: "900" },
  detailDate: { color: muted, fontSize: 11 },
  tripFacts: { flexDirection: "row", justifyContent: "space-between", borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E7E9ED", paddingVertical: 9, marginTop: 7 },
  tripFact: { flex: 1, gap: 3 },
  factLabel: { color: "#777E89", fontSize: 9 },
  factValue: { color: "#232832", fontSize: 11, fontWeight: "700" },
  routeDetails: { flexDirection: "row", alignItems: "stretch", gap: 10, paddingVertical: 10 },
  routeAddress: { color: "#282D35", fontSize: 11, lineHeight: 16 },
  helpRow: { minHeight: 37, flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderColor: "#E7E9ED" },
  helpText: { color: "#3C424B", fontSize: 11 },
  statusSheet: { width: "100%", maxWidth: 460, flexDirection: "row", alignItems: "center", gap: 10, padding: 13, backgroundColor: white, borderRadius: 12, elevation: 5 },
  statusCopy: { flex: 1 },
  statusTitle: { color: navy, fontSize: 12, fontWeight: "800" },
  statusSub: { color: muted, fontSize: 10, lineHeight: 14, marginTop: 3 },
  tabPanel: { width: "100%", maxWidth: 460, maxHeight: "72%", padding: 17, backgroundColor: white, borderRadius: 14, elevation: 6, shadowColor: "#16243D", shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  panelEyebrow: { color: "#727A87", fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  panelTitle: { color: "#141820", fontSize: 18, fontWeight: "900", marginTop: 5 },
  panelAmount: { color: "#111111", fontSize: 28, fontWeight: "900", marginTop: 8 },
  panelHint: { color: muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
  performanceStats: { flexDirection: "row", alignItems: "center", marginTop: 15, paddingVertical: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E7E9ED" },
  performanceStat: { flex: 1, alignItems: "center", gap: 3 },
  performanceValue: { color: navy, fontSize: 19, fontWeight: "900" },
  performanceLabel: { color: muted, fontSize: 8, fontWeight: "800", letterSpacing: 0.6 },
  performanceDivider: { height: 28, width: 1, backgroundColor: "#E7E9ED" },
  historyLink: { minHeight: 40, flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 4 },
  historyLinkText: { color: navy, fontSize: 12, fontWeight: "800" },
  historyLoading: { marginVertical: 18 },
  historyList: { marginTop: 10 },
  historyRow: { minHeight: 69, flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10, borderTopWidth: 1, borderColor: "#E7E9ED" },
  historyIcon: { width: 29, height: 29, borderRadius: 10, alignItems: "center", justifyContent: "center", backgroundColor: "#F0F3F7" },
  historyRoute: { flex: 1, gap: 3 },
  historyAddress: { color: "#282D35", fontSize: 11, fontWeight: "700" },
  historyDestination: { color: muted, fontSize: 10 },
  historyDate: { color: "#9299A5", fontSize: 9, textTransform: "capitalize" },
  historyFare: { color: navy, fontSize: 12, fontWeight: "800" },
  safetyStatus: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 13, marginTop: 12, borderTopWidth: 1, borderBottomWidth: 1, borderColor: "#E7E9ED" },
  safetyCopy: { flex: 1, gap: 3 },
  safetyTitle: { color: navy, fontSize: 12, fontWeight: "800", textTransform: "capitalize" },
  safetySubtitle: { color: muted, fontSize: 10 },
  safetyNotice: { color: muted, fontSize: 10, lineHeight: 15, marginTop: 10 },
  profileRows: { gap: 8, marginTop: 12 },
  profileLine: { color: "#4C5360", fontSize: 12 },
  profileLink: { minHeight: 40, flexDirection: "row", alignItems: "center", gap: 9, borderTopWidth: 1, borderColor: "#E7E9ED", marginTop: 9, paddingTop: 8 },
  profileLinkText: { color: navy, fontSize: 12, fontWeight: "700" },
  profileLogout: { color: "#B74747", fontSize: 12, fontWeight: "700" },
  bottomNavWrap: { position: "absolute", bottom: 0, left: 0, right: 0, alignItems: "center", zIndex: 1000 },
  bottomTabs: { width: "100%", maxWidth: 520, height: 66, backgroundColor: white, flexDirection: "row", alignItems: "center", justifyContent: "space-around", borderTopWidth: 1, borderColor: "#E5E7EB", paddingHorizontal: 6 },
  tabButton: { flex: 1, alignItems: "center", justifyContent: "center", gap: 3, minHeight: 58 },
  tabLabel: { color: "#737984", fontSize: 9, fontWeight: "700" },
  tabLabelActive: { color: "#20B66C" },
});