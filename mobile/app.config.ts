import { existsSync } from "node:fs";
import { resolve } from "node:path";
import type { ExpoConfig, ConfigContext } from "expo/config";

const existingConfigFile = (path?: string) =>
  path && existsSync(resolve(process.cwd(), path)) ? path : undefined;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: "Rishiides Driver",
  slug: "rishiides-driver",
  scheme: "rishiidesdriver",
  version: "1.0.0",
  extra: {
    ...config.extra,
    eas: {
      ...config.extra?.eas,
      projectId: "4de14551-6f35-49f3-a597-56a51dce544c",
    },
  },
  orientation: "portrait",
  userInterfaceStyle: "light",
  plugins: [
    "expo-router",
    "expo-status-bar",
    "expo-font",
    "expo-secure-store",
    "@react-native-google-signin/google-signin",
    ["expo-image-picker", {
      photosPermission: "Allow Rishiides Driver to select your verification and vehicle photos.",
    }],
    ["expo-location", {
      locationWhenInUsePermission: "Rishiides Driver uses your location to show nearby rides and share your position during active work.",
    }],
    ["expo-notifications", {
      defaultChannel: "driver-rides",
      enableBackgroundRemoteNotifications: false,
    }],
  ],
  android: {
    package: "com.rishiides.driver",
    adaptiveIcon: {
      backgroundColor: "#F5BE35",
    },
    ...(existingConfigFile(process.env.GOOGLE_SERVICES_JSON_PATH)
      ? { googleServicesFile: existingConfigFile(process.env.GOOGLE_SERVICES_JSON_PATH) }
      : {}),
    config: {
      googleMaps: {
        apiKey: process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY ?? "",
      },
    },
  },
  ios: {
    bundleIdentifier: "com.rishiides.driver",
    supportsTablet: false,
    ...(existingConfigFile(process.env.GOOGLE_SERVICES_PLIST_PATH)
      ? { googleServicesFile: existingConfigFile(process.env.GOOGLE_SERVICES_PLIST_PATH) }
      : {}),
  },
  experiments: { typedRoutes: true },
});
