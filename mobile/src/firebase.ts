import AsyncStorage from "@react-native-async-storage/async-storage";
import { getApp, getApps, initializeApp } from "firebase/app";
import { getReactNativePersistence, initializeAuth, getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getFunctions } from "firebase/functions";
import { getStorage } from "firebase/storage";

declare module "firebase/auth" {
  export function getReactNativePersistence(storage: typeof AsyncStorage): import("firebase/auth").Persistence;
}

const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};
const firebaseConfigured = Object.values(config).every((value) => Boolean(value?.trim()));
const app = firebaseConfigured
  ? getApps().length > 0 ? getApp() : initializeApp(config)
  : null;

export const auth = app ? (() => {
  try {
    return initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) });
  } catch {
    return getAuth(app);
  }
})() : null;

export const db = app ? getFirestore(app) : null;
export const functions = app
  ? getFunctions(app, process.env.EXPO_PUBLIC_FIREBASE_FUNCTIONS_REGION || "asia-south1")
  : null;
export const storage = app ? getStorage(app) : null;