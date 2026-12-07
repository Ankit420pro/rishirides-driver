import { useEffect, useMemo, useState } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Linking, Platform, Pressable, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../src/firebase";
import { useSession, type Driver, type Ride } from "../src/session";
import { DriverMap } from "../src/components/DriverMap";
import { styles } from "../src/styles";
import { navy, yellow, white, muted } from "../src/constants/theme";

type DashboardTab = "home" | "earnings" | "alerts" | "profile";
type MapPlace = "Live" | "Rishikesh" | "Dehradun" | "Haridwar";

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

export default function DashboardScreen({ preview = false }: { preview?: boolean }) {
  const { driver: sessionDriver, loading: sessionLoading, logout, register: actions, refreshDriver, linkGoogle, googleLinked } = useSession();
  const driver = sessionDriver ?? (preview ? previewDriver : null);
  const router = useRouter();
  const [rides, setRides] = useState<Ride[]>([]);
  const [activeRides, setActiveRides] = useState<Ride[]>([]);
  const [location, setLocation] = useState<Location.LocationObjectCoords | null>(null);
  const [busyRide, setBusyRide] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [activeTab, setActiveTab] = useState<DashboardTab>("home");
  const [previewOnline, setPreviewOnline] = useState(true);
  const [previewActiveRide, setPreviewActiveRide] = useState<Ride | null>(null);
  const [passedRideIds, setPassedRideIds] = useState<string[]>([]);
  const [secondsLeft, setSecondsLeft] = useState(10);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchText, setSearchText] = useState("");
  const [mapPlace, setMapPlace] = useState<MapPlace>(preview ? "Rishikesh" : "Live");
  const approved = driver?.profileStatus === "approved";
  const online = preview ? previewOnline : driver?.availabilityStatus === "online";
  const liveActiveRide = useMemo(() => activeRides.find((ride) => ["accepted", "driver_arriving", "in_progress"].includes(ride.status)), [activeRides]);
  const activeRide = preview ? previewActiveRide : liveActiveRide;
  const matchingRides = rides.filter((ride) => !passedRideIds.includes(ride.id)
    && (!searchText || `${ride.pickup} ${ride.destination}`.toLowerCase().includes(searchText.toLowerCase())));
  const offeredRide = activeRide || !online || !approved || activeTab !== "home" ? null : matchingRides[0] ?? null;

  useEffect(() => {
    if (preview) {
      setRides(previewRides);
      return;
    }
    if (!db || !driver?.uid || !approved || !online) {
      setRides([]);
      return;
    }
    const unsubscribe = onSnapshot(
      query(collection(db, "rides"), where("status", "==", "requested")),
      (snapshot) => {
        setRides(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Ride)));
      },
      (error) => {
        setProblem(error.message);
      },
    );
    return unsubscribe;
  }, [approved, driver?.uid, online, preview]);

  useEffect(() => {
    if (preview) {
      setActiveRides([]);
      return;
    }
    if (!db || !driver?.uid) return;
    const unsubscribe = onSnapshot(
      query(
        collection(db, "rides"),
        where("driverUid", "==", driver.uid),
        where("status", "in", ["accepted", "driver_arriving", "in_progress"]),
      ),
      (snapshot) => setActiveRides(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Ride))),
      (error) => setProblem(error.message),
    );
    return unsubscribe;
  }, [driver?.uid, preview]);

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
    if (preview) return;
    if (!online && !activeRide) return;
    let subscription: Location.LocationSubscription | undefined;
    let cancelled = false;
    void (async () => {
      const permission = await Location.requestForegroundPermissionsAsync();
      if (!permission.granted) {
        setProblem("Location permission is needed to share your live position while available for rides.");
        return;
      }
      subscription = await Location.watchPositionAsync(
        { accuracy: Location.Accuracy.Balanced, timeInterval: 15000, distanceInterval: 30 },
        (position) => {
          setLocation(position.coords);
          void actions.updateLocation(position.coords.latitude, position.coords.longitude).catch((error: unknown) => {
            setProblem(error instanceof Error ? error.message : "Location could not be updated.");
          });
        },
      );
      if (cancelled) subscription.remove();
    })().catch((error: unknown) => setProblem(error instanceof Error ? error.message : "Location tracking could not start."));
    return () => {
      cancelled = true;
      subscription?.remove();
    };
  }, [online, activeRide?.id, preview]);

  useEffect(() => {
    if (preview) return;
    void (async () => {
      if (Platform.OS === "android") {
        await Notifications.setNotificationChannelAsync("driver-rides", {
          name: "Ride requests",
          importance: Notifications.AndroidImportance.HIGH,
          vibrationPattern: [0, 250, 250, 250],
          lightColor: yellow,
        });
      }
      const permission = await Notifications.requestPermissionsAsync();
      if (!permission.granted) return;
      const token = await Notifications.getDevicePushTokenAsync();
      await actions.registerPushToken(token.data);
    })().catch((error: unknown) => setProblem(error instanceof Error ? error.message : "Notifications could not be enabled."));
  }, [driver?.uid, preview]);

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

  async function updateRide(rideId: string, status: string) {
    if (preview) {
      setPreviewActiveRide((ride) => ride?.id === rideId ? { ...ride, status } : ride);
      if (status === "completed") setPreviewActiveRide(null);
      return;
    }
    try {
      await actions.updateRide(rideId, status);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Ride status not updated", error instanceof Error ? error.message : "Please try again.");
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

  async function connectGoogle() {
    setGoogleBusy(true);
    try {
      if (await linkGoogle()) Alert.alert("Google sign-in connected", "You can now use Google to sign in to Rishiides Driver.");
    } catch (error) {
      Alert.alert("Google sign-in not connected", error instanceof Error ? error.message : "Please try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  async function openStreetView() {
    const coordinates = mapPlace === "Live" && location
      ? location
      : mapPlace === "Live" ? MAP_REGIONS.Rishikesh : MAP_REGIONS[mapPlace];
    const url = `https://www.google.com/maps/@?api=1&map_action=pano&viewpoint=${coordinates.latitude},${coordinates.longitude}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert("Street View unavailable", "Street-level imagery may not be available at this location.");
    }
  }

  const initialRegion = mapPlace === "Live" && location
    ? { latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.009, longitudeDelta: 0.009 }
    : mapPlace === "Live" ? MAP_REGIONS.Rishikesh : MAP_REGIONS[mapPlace];
  const displayedLocation = mapPlace === "Live" ? location : null;

  if (sessionLoading) return <SafeAreaView style={styles.loader}><ActivityIndicator color={yellow} size="large" /></SafeAreaView>;
  if (!driver) return <Redirect href="/" />;

  const earnings = preview ? 304.54 : (driver as Driver & { todayEarnings?: number }).todayEarnings;
  const todayRides = preview ? 8 : (driver as Driver & { ridesToday?: number }).ridesToday;

  return (
    <SafeAreaView style={dashboardStyles.safe}>
      <View style={dashboardStyles.stage}>
        <DriverMap location={displayedLocation} initialRegion={initialRegion} preview={preview} />
        <View style={[dashboardStyles.topBar, online ? dashboardStyles.onlineBar : dashboardStyles.offlineBar]}>
          <View style={dashboardStyles.topBarInner}>
            <View style={dashboardStyles.onlineHeading}>
              <Text style={dashboardStyles.onlineTitle}>{online ? "You’re online" : "You’re offline"}</Text>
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
            <Pressable accessibilityRole="button" accessibilityLabel="Search ride requests" style={dashboardStyles.headerIcon} onPress={() => setSearchOpen((visible) => !visible)}>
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
              <Text style={dashboardStyles.earningsLabel}>Today’s earnings</Text>
              <Text style={dashboardStyles.ridesPill}>{todayRides === undefined ? `${driver.completedRides} completed` : `${todayRides} rides`}</Text>
            </View>
            <Text style={dashboardStyles.earningsValue}>{earnings === undefined ? "₹ —" : `₹${earnings.toFixed(2)}`}</Text>
          </View>
        </View>

        {!searchOpen ? <View style={dashboardStyles.mapCityStripWrap}>
          <View style={dashboardStyles.mapCityStrip}>
            {(["Live", "Rishikesh", "Dehradun", "Haridwar"] as const).map((place) => (
              <Pressable key={place} accessibilityRole="button" accessibilityLabel={`Show ${place} map`} accessibilityState={{ selected: mapPlace === place }} style={[dashboardStyles.mapCityButton, mapPlace === place && dashboardStyles.mapCitySelected]} onPress={() => setMapPlace(place)}>
                <Text style={[dashboardStyles.mapCityText, mapPlace === place && dashboardStyles.mapCitySelectedText]}>{place}</Text>
              </Pressable>
            ))}
          </View>
        </View> : null}

        {searchOpen ? (
          <View pointerEvents="box-none" style={dashboardStyles.searchOverlay}>
            <View style={dashboardStyles.searchPanel}>
              <MaterialCommunityIcons name="magnify" size={20} color={muted} />
              <TextInput value={searchText} onChangeText={setSearchText} autoFocus placeholder="Search pickup or destination" placeholderTextColor="#8C95A4" style={dashboardStyles.searchInput} />
              {searchText ? <Pressable onPress={() => setSearchText("")}><MaterialCommunityIcons name="close-circle" size={19} color={muted} /></Pressable> : null}
            </View>
          </View>
        ) : null}

        <View style={[dashboardStyles.mapControls, offeredRide && dashboardStyles.mapControlsRaised, activeRide && dashboardStyles.mapControlsRaised]}>
          <Pressable accessibilityRole="button" accessibilityLabel="Safety information" style={dashboardStyles.mapButton} onPress={() => Alert.alert("Safety", "Your location is shared while you’re online or on an active ride.")}>
            <MaterialCommunityIcons name="shield-check" size={21} color="#16243D" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Open Street View" style={dashboardStyles.mapButton} onPress={() => void openStreetView()}>
            <MaterialCommunityIcons name="google-street-view" size={21} color="#16243D" />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Recenter map" style={dashboardStyles.mapButton} onPress={() => setMapPlace("Live")}>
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
              <Pressable style={dashboardStyles.helpRow} onPress={() => Alert.alert("Ride support", "Contact support if you need help with this trip.")}><Text style={dashboardStyles.helpText}>Having an issue with this customer?</Text><MaterialCommunityIcons name="chevron-right" size={19} color={muted} /></Pressable>
              <Pressable style={dashboardStyles.primaryAction} onPress={() => void updateRide(activeRide.id, activeRide.status === "accepted" ? "driver_arriving" : activeRide.status === "driver_arriving" ? "in_progress" : "completed")}>
                <Text style={dashboardStyles.primaryActionText}>{activeRide.status === "accepted" ? "On my way" : activeRide.status === "driver_arriving" ? "Start ride" : "Complete ride"}</Text>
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
                <Pressable accessibilityRole="button" accessibilityLabel="Pass on ride" style={dashboardStyles.passButton} onPress={() => setPassedRideIds((ids) => [...ids, offeredRide.id])}>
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
                <Text style={dashboardStyles.panelEyebrow}>YOUR DAY</Text>
                <Text style={dashboardStyles.panelTitle}>Today’s earnings</Text>
                <Text style={dashboardStyles.panelAmount}>{earnings === undefined ? "₹ —" : `₹${earnings.toFixed(2)}`}</Text>
                <Text style={dashboardStyles.panelHint}>{todayRides === undefined ? "Earnings will appear when trip totals sync." : `${todayRides} completed rides today`}</Text>
              </> : activeTab === "alerts" ? <>
                <Text style={dashboardStyles.panelEyebrow}>UPDATES</Text>
                <Text style={dashboardStyles.panelTitle}>Notifications</Text>
                <Text style={dashboardStyles.panelHint}>{problem || "You’re all caught up. New ride and account updates will appear here."}</Text>
              </> : <>
                <Text style={dashboardStyles.panelEyebrow}>DRIVER PROFILE</Text>
                <Text style={dashboardStyles.panelTitle}>{driver.fullName}</Text>
                <View style={dashboardStyles.profileRows}>
                  <Text style={dashboardStyles.profileLine}>{driver.phone}</Text>
                  <Text style={dashboardStyles.profileLine}>{driver.email}</Text>
                  <Text style={dashboardStyles.profileLine}>{driver.vehicleModel} · {driver.vehicleNumber}</Text>
                  <Text style={dashboardStyles.profileLine}>Profile {driver.profileStatus}</Text>
                </View>
                {!preview && !googleLinked ? <Pressable style={dashboardStyles.profileLink} disabled={googleBusy} onPress={() => void connectGoogle()}><MaterialCommunityIcons name="google" size={18} color={navy} /><Text style={dashboardStyles.profileLinkText}>{googleBusy ? "Connecting…" : "Link Google sign-in"}</Text></Pressable> : null}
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
              ["alerts", "bell-outline", "Alerts"],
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
  onlineHeading: { flex: 1, flexDirection: "row", alignItems: "center", gap: 5 },
  onlineTitle: { color: white, fontSize: 17, fontWeight: "800" },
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
  searchPanel: { width: "100%", maxWidth: 460, minHeight: 48, paddingHorizontal: 12, flexDirection: "row", alignItems: "center", gap: 9, backgroundColor: white, borderRadius: 10, elevation: 6 },
  searchInput: { flex: 1, color: navy, fontSize: 13, paddingVertical: 9, outlineStyle: "none" } as never,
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
  tabPanel: { width: "100%", maxWidth: 460, padding: 17, backgroundColor: white, borderRadius: 14, elevation: 6, shadowColor: "#16243D", shadowOpacity: 0.15, shadowRadius: 12, shadowOffset: { width: 0, height: 3 } },
  panelEyebrow: { color: "#727A87", fontSize: 9, fontWeight: "900", letterSpacing: 0.8 },
  panelTitle: { color: "#141820", fontSize: 18, fontWeight: "900", marginTop: 5 },
  panelAmount: { color: "#111111", fontSize: 28, fontWeight: "900", marginTop: 8 },
  panelHint: { color: muted, fontSize: 11, lineHeight: 16, marginTop: 5 },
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