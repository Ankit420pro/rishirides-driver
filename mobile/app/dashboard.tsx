import { useEffect, useMemo, useState } from "react";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as Location from "expo-location";
import * as Notifications from "expo-notifications";
import { LinearGradient } from "expo-linear-gradient";
import { Redirect, useRouter } from "expo-router";
import { ActivityIndicator, Alert, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { collection, onSnapshot, query, where } from "firebase/firestore";
import { db } from "../src/firebase";
import { Ride, useSession } from "../src/session";
import { DriverMap } from "../src/components/DriverMap";
import { RideCard } from "../src/components/RideCard";
import { styles } from "../src/styles";
import { navy, navySoft, yellow, white, muted } from "../src/constants/theme";

export default function DashboardScreen() {
  const { driver, loading: sessionLoading, logout, register: actions, refreshDriver, linkGoogle, googleLinked } = useSession();
  const router = useRouter();
  const [rides, setRides] = useState<Ride[]>([]);
  const [activeRides, setActiveRides] = useState<Ride[]>([]);
  const [location, setLocation] = useState<Location.LocationObjectCoords | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyRide, setBusyRide] = useState("");
  const [googleBusy, setGoogleBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const approved = driver?.profileStatus === "approved";
  const online = driver?.availabilityStatus === "online";
  const activeRide = useMemo(() => activeRides.find((ride) => ["accepted", "driver_arriving", "in_progress"].includes(ride.status)), [activeRides]);
  const greetingName = driver?.fullName.split(" ")[0] ?? "Driver";

  useEffect(() => {
    if (!db || !driver?.uid || !approved || !online) {
      setRides([]);
      setLoading(false);
      return;
    }
    const unsubscribe = onSnapshot(
      query(collection(db, "rides"), where("status", "==", "requested")),
      (snapshot) => {
        setRides(snapshot.docs.map((item) => ({ id: item.id, ...item.data() } as Ride)));
        setLoading(false);
      },
      (error) => {
        setProblem(error.message);
        setLoading(false);
      },
    );
    return unsubscribe;
  }, [approved, driver?.uid, online]);

  useEffect(() => {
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
  }, [driver?.uid]);

  useEffect(() => {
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
  }, [online, activeRide?.id]);

  useEffect(() => {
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
  }, [driver?.uid]);

  async function toggleAvailability(value: boolean) {
    try {
      await actions.setAvailability(value);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Availability not changed", error instanceof Error ? error.message : "Please try again.");
    }
  }

  async function acceptRide(rideId: string) {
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
    try {
      await actions.updateRide(rideId, status);
      await refreshDriver();
    } catch (error) {
      Alert.alert("Ride status not updated", error instanceof Error ? error.message : "Please try again.");
    }
  }

  async function leave() {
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

  const initialRegion = location
    ? { latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 }
    : { latitude: 12.9716, longitude: 77.5946, latitudeDelta: 0.08, longitudeDelta: 0.08 };

  if (sessionLoading) return <SafeAreaView style={styles.loader}><ActivityIndicator color={yellow} size="large" /></SafeAreaView>;
  if (!driver) return <Redirect href="/" />;

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView style={styles.dashboard} contentContainerStyle={styles.dashboardContent}>
        <View style={styles.dashboardTop}>
          <View><Text style={styles.dashboardEyebrow}>RISHIIDES DRIVER</Text><Text style={styles.dashboardHello}>Hello, {greetingName}</Text></View>
          <Pressable style={styles.avatarButton} onPress={() => void leave()}><MaterialCommunityIcons name="logout" size={20} color={navy} /></Pressable>
        </View>
        {!driver || driver.registrationComplete === false ? (
          <View style={styles.noticeCard}><View style={styles.noticeIcon}><MaterialCommunityIcons name="file-alert-outline" size={25} color={navy} /></View><Text style={styles.noticeTitle}>Finish your driver application</Text><Text style={styles.noticeCopy}>Your account is secure. Complete the remaining document uploads to submit your application.</Text><Pressable onPress={() => router.push("/register")} style={styles.resumeAction}><Text style={styles.resumeActionText}>Continue application</Text></Pressable><Pressable onPress={() => void leave()} style={styles.incompleteLogout}><Text style={styles.incompleteLogoutText}>Sign out</Text></Pressable></View>
        ) : !approved ? (
          <View style={styles.noticeCard}>
            <View style={styles.noticeIcon}><MaterialCommunityIcons name="shield-check-outline" size={25} color={navy} /></View>
            <Text style={styles.noticeTitle}>{driver?.profileStatus === "rejected" ? "Application needs an update" : "Your profile is under review"}</Text>
            <Text style={styles.noticeCopy}>{driver?.profileStatus === "rejected" ? "Please contact Rishiides support for next steps." : "We’ll notify you as soon as verification is complete. You can go online once approved."}</Text>
          </View>
        ) : null}
        <View style={styles.mapCard}>
          <DriverMap location={location} initialRegion={initialRegion} />
          <View style={styles.mapOverlay}><MaterialCommunityIcons name="crosshairs-gps" size={17} color={navy} /><Text style={styles.mapOverlayText}>{location ? "Live location" : "Your area"}</Text></View>
        </View>
        <LinearGradient colors={[navy, navySoft]} style={styles.availabilityCard}>
          <View style={styles.availabilityCopy}>
            <View style={styles.availabilityStatus}><View style={[styles.statusDot, online && styles.statusDotOnline]} /><Text style={styles.availabilityEyebrow}>{online ? "YOU'RE ONLINE" : "YOU'RE OFFLINE"}</Text></View>
            <Text style={styles.availabilityTitle}>{online ? "Ready for your next ride?" : "Ready when you are."}</Text>
            <Text style={styles.availabilitySubtitle}>{online ? "Ride requests will appear here." : "Go online to start receiving requests."}</Text>
          </View>
          <Switch value={Boolean(online)} onValueChange={(value) => void toggleAvailability(value)} disabled={!approved || Boolean(activeRide)} trackColor={{ false: "#59647A", true: yellow }} thumbColor={white} />
        </LinearGradient>
        <View style={styles.statsCard}>
          <View style={styles.stat}><Text style={styles.statValue}>{driver?.completedRides ?? 0}</Text><Text style={styles.statLabel}>TRIPS</Text></View>
          <View style={styles.statDivider} />
          <View style={styles.stat}><Text style={styles.statValue}>{activeRides.filter((ride) => ["accepted", "driver_arriving", "in_progress"].includes(ride.status)).length}</Text><Text style={styles.statLabel}>ACTIVE</Text></View>
          <View style={styles.statDivider} />
          <View style={styles.stat}><Text style={styles.statValue}>{driver?.profileStatus === "approved" ? "OK" : "—"}</Text><Text style={styles.statLabel}>PROFILE</Text></View>
        </View>
        {!googleLinked ? (
          <Pressable style={styles.linkGoogleCard} disabled={googleBusy} onPress={() => void connectGoogle()}>
            {googleBusy ? <ActivityIndicator color={navy} /> : <MaterialCommunityIcons name="google" size={22} color={navy} />}
            <View style={styles.linkGoogleCopy}>
              <Text style={styles.linkGoogleTitle}>Link Google sign-in</Text>
              <Text style={styles.linkGoogleSubtitle}>Connect your Google account for quicker login.</Text>
            </View>
            {!googleBusy ? <MaterialCommunityIcons name="chevron-right" size={21} color={muted} /> : null}
          </Pressable>
        ) : null}
        {problem ? <Text style={styles.errorBanner}>{problem}</Text> : null}
        {activeRide ? <View style={styles.section}><Text style={styles.sectionTitle}>Your current ride</Text><RideCard ride={activeRide} onStatus={(status) => void updateRide(activeRide.id, status)} /></View> : null}
        <View style={styles.section}>
          <View style={styles.sectionHead}><Text style={styles.sectionTitle}>Ride requests</Text><View style={styles.liveTag}><View style={styles.onlineDot} /><Text style={styles.liveText}>LIVE</Text></View></View>
          {!approved ? <View style={styles.emptyCard}><MaterialCommunityIcons name="shield-lock-outline" size={25} color={muted} /><Text style={styles.emptyTitle}>Approval required</Text><Text style={styles.emptyCopy}>Ride requests will be available once your profile is approved.</Text></View>
            : !online ? <View style={styles.emptyCard}><MaterialCommunityIcons name="power" size={25} color={muted} /><Text style={styles.emptyTitle}>Go online when you're ready</Text><Text style={styles.emptyCopy}>Switch on availability to receive nearby ride requests.</Text></View>
            : loading ? <ActivityIndicator style={{ margin: 30 }} color={navy} />
              : rides.length === 0 ? <View style={styles.emptyCard}><MaterialCommunityIcons name="map-marker-radius-outline" size={25} color={muted} /><Text style={styles.emptyTitle}>No rides nearby just yet</Text><Text style={styles.emptyCopy}>Keep the app open. New requests arrive here.</Text></View>
                : rides.map((ride) => <RideCard key={ride.id} ride={ride} busy={busyRide === ride.id} onAccept={() => void acceptRide(ride.id)} />)}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}