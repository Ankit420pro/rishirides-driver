import { useEffect, useRef } from "react";
import { Animated, Pressable, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter, Redirect } from "expo-router";
import { ActivityIndicator } from "react-native";
import { useSession } from "../src/session";
import { BrandMark } from "../src/components/BrandMark";
import { styles } from "../src/styles";
import { navy, yellow } from "../src/constants/theme";

export function LandingScreen() {
  const router = useRouter();
  const entrance = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(entrance, { toValue: 1, duration: 420, useNativeDriver: true }).start();
  }, [entrance]);
  return (
    <SafeAreaView style={styles.safe}>
      <Animated.View style={[styles.landing, {
        opacity: entrance,
        transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
      }]}>
        <View style={styles.landingBrand}>
          <BrandMark large />
          <Text style={styles.brandName}>RISHIIDES</Text>
          <Text style={styles.brandSub}>DRIVER PARTNER</Text>
          <Text style={styles.tagline}>Drive. Earn. Grow.</Text>
        </View>
        <View style={styles.hero}>
          <View style={styles.heroPill}><View style={styles.onlineDot} /><Text style={styles.heroPillText}>YOUR NEXT CHAPTER STARTS HERE</Text></View>
          <Text style={styles.heroTitle}>Your drive.{`\n`}Your <Text style={styles.heroHighlight}>growth.</Text></Text>
          <Text style={styles.heroCopy}>Take the wheel, set your pace, and earn on every journey with Rishiides.</Text>
          <View style={styles.heroArt}>
            <View style={styles.sun} />
            <View style={styles.road} />
            <View style={styles.carBody}>
              <MaterialCommunityIcons name="car-side" size={112} color={navy} />
              <View style={styles.carShine} />
            </View>
            <View style={styles.routeBadge}><MaterialCommunityIcons name="map-marker-path" size={18} color={navy} /><Text style={styles.routeBadgeText}>GO YOUR WAY</Text></View>
          </View>
        </View>
        <View style={styles.landingActions}>
          <Pressable style={styles.primaryButton} onPress={() => router.push("/register")}>
            <Text style={styles.primaryButtonText}>Get started</Text>
            <MaterialCommunityIcons name="arrow-right" size={20} color={navy} />
          </Pressable>
          <Pressable style={styles.loginButton} onPress={() => router.push("/login")}>
            <Text style={styles.loginButtonText}>Already driving with us? <Text style={styles.loginButtonBold}>Log in</Text></Text>
          </Pressable>
          <Text style={styles.terms}>By continuing, you agree to our Terms of Service and Privacy Policy.</Text>
        </View>
      </Animated.View>
    </SafeAreaView>
  );
}

export default function Index() {
  const { driver, loading, registrationInProgress } = useSession();
  if (loading) return <SafeAreaView style={styles.loader}><ActivityIndicator color={yellow} size="large" /></SafeAreaView>;
  if (registrationInProgress) return <Redirect href="/register" />;
  if (driver) return <Redirect href="/driver/Driver-dashboard" />;
  return <LandingScreen />;
}
