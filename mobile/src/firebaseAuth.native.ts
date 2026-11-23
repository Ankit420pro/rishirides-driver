import {
  getAuth,
  getReactNativePersistence,
  initializeAuth,
  type Auth,
} from "@firebase/auth";
import * as SecureStore from "expo-secure-store";
import { app } from "./firebaseApp";

const persistence = getReactNativePersistence({
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  removeItem: (key) => SecureStore.deleteItemAsync(key),
});

let auth: Auth;
try {
  auth = initializeAuth(app, { persistence });
} catch (error) {
  if (error instanceof Error && error.message.includes("already been initialized")) {
    auth = getAuth(app);
  } else {
    throw error;
  }
}

export { auth };
