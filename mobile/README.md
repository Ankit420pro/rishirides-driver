# Rishiides Driver (Expo)

For shared passenger/driver rides, this Expo app connects to the FastAPI backend in `Ankit3213/Rishi-Rdies/rishirides-backend`. Do not point it at this repository's separate `backend/` for the shared ride flow: that backend has a different user/ride store. Both apps must use accounts, bearer access/refresh tokens, and ride IDs from the shared backend.

## Run locally

1. Start MongoDB and the FastAPI server from the passenger/backend repository.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to that backend origin. Use `http://10.0.2.2:8000` for an Android emulator and the computer's LAN IP for a physical device. Do not include `/api`; the app adds it.
3. Install packages and start Expo:

	```sh
	npm install
	npm start -- --dev-client --lan
	```

Drivers sign in with the phone number and password registered in the shared backend. Access and rotating refresh tokens are stored in SecureStore on native devices and local app storage on web. The driver profile must exist in the shared backend and be approved before ride offers can be received.

## Android development build

The native Google Sign-In module is not included in Expo Go. Build and install the internal development APK with EAS:

```sh
eas build -p android --profile development
```

The development profile points to the shared backend at `http://192.168.0.108:8000`. Update `eas.json` if the development machine's LAN address changes. After installing the APK, start Metro with `npm start -- --dev-client --lan` and keep the phone and computer on the same Wi-Fi network. `.easignore` excludes local environment and native credential files from the cloud build upload.

## Ride flow

- The canonical ride states are `searching`, `accepted`, `in_progress`, `completed`, `cancelled`, and `no_driver_found`. Offers include pickup/destination, the server's INR estimated fare and trip distance/duration, plus approximate straight-line pickup distance and ETA.
- Available offers poll `GET /api/rides/available`; connected drivers also receive authenticated WebSocket offer signals. Polling remains the fallback.
- `POST /api/rides/{ride_id}/accept` only assigns the ride. The assigned driver starts it with `POST /api/rides/{ride_id}/start` from the explicit **Pick Up Passenger / Start Ride** action, then ends it with `POST /api/rides/{ride_id}/complete`. The completion summary prompts **Collect ₹<finalFare> externally (Cash / UPI)**.
- While online or on an active ride, location is sent to the shared backend. During a ride it is relayed over the authenticated `/api/ws/rides/{ride_id}` channel. Only the assigned driver and passenger can read/publish ride locations; the passenger app controls whether its own location is shared.
- Unaccepted rides time out after five minutes by default. Search radius expands from 2 km to 10 km during `RIDE_REQUEST_TIMEOUT_SECONDS` (configurable in the backend); if nobody accepts, the status becomes `no_driver_found`.
- The shared backend requires coordinates for both pickup and destination within its configurable Rishikesh service radius; missing coordinates or out-of-area points return HTTP 400. In the Flutter passenger app, enter a destination name and choose its pin on the map before booking.
- Fare rates are configured in the shared backend with `BASE_FARE`, `PER_KM_RATE`, `PER_MIN_RATE`, and `MINIMUM_FARE`, all in INR. Final fare is based on tracked trip distance/duration when available and otherwise uses the estimate. The completed ride record is the idempotent source for driver earnings; passengers pay the driver directly in cash or UPI.
- Safety status shows driver approval and on-device map location availability. Emergency calling and in-app support are not connected.
- The web map uses OpenStreetMap tiles via Leaflet; native maps use the same OSM tile source through `react-native-maps`. Attribution is displayed in-app.
- The driver map is constrained to Uttarakhand's rectangular geographic extent (not a state-shaped mask). Place search uses Photon/OpenStreetMap for typo-tolerant place lookup, with category shortcuts for schools, hospitals, restaurants, cafes, historical sites and police. Results are filtered to Uttarakhand; selecting one recenters the map and marks it. Use the existing OpenStreetMap attribution and keep public Photon searches occasional.
- The Street View control opens Google Maps at the selected place, city, or current coordinates. Panoramic imagery is subject to Google coverage and is not part of OpenStreetMap.
- In development, `/driver/Driver-dashboard?preview=1` shows sample Rishikesh, Dehradun, and Haridwar rides. Preview actions do not call the API.

## Registration

Registration calls the shared backend's `POST /api/auth/driver/signup/otp` and `/api/auth/driver/signup` endpoints. The shared backend must be configured for a real verification provider in production; development OTP simulator mode is not suitable for deployment. New driver profiles remain pending until approved.

If the app reports that the server cannot be reached, start the FastAPI server and check `EXPO_PUBLIC_API_URL`. It must point to a reachable backend host; use the computer's LAN IP for a physical device, not `localhost`. The client appends `/api` if it is omitted.

Set `EXPO_PUBLIC_API_URL` in the app's local `.env` to the shared backend origin without `/api`. Physical phone: `http://<computer-LAN-IP>:8000`; Android emulator: `http://10.0.2.2:8000`; iOS simulator or web: `http://localhost:8000`.

Set `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` before building if using native Google Maps. Because `app.config.ts` injects this key into native configuration, changing it requires a new native build (`npx expo run:android` or an EAS build); restarting Metro alone does not update an installed binary. The current map also uses OpenStreetMap tiles.

## Legacy Firebase project

`FIREBASE_SETUP.md`, the `functions/` directory, and `rishiides_driver/` describe the separate legacy Firebase/Flutter integration. They are not the data source for rides shown by the Expo dashboard.
# Rishiides Driver App — separated screens

This folder separates the original single-file code into Expo Router screens and shared modules.

## File layout

- `app/index.tsx` — landing / welcome screen and initial session redirect
- `app/login.tsx` — login screen
- `app/register.tsx` — multi-step driver registration and email OTP verification
- `app/dashboard.tsx` — driver dashboard, map, availability, ride requests and ride status
- `src/components/BrandMark.tsx` — shared logo mark
- `src/components/RegistrationFields.tsx` — reusable form field and image picker
- `src/components/RideCard.tsx` — reusable ride card
- `src/forms/registration.ts` — registration schema, types and defaults
- `src/constants/theme.ts` — shared colors
- `src/styles.ts` — shared styles

## Integration notes

1. Copy these files into your existing Expo project, merging with existing `app/` and `src/` folders.
2. Keep your existing `src/firebase.ts` and `src/session.ts` implementations. This code expects them to export the same values/types used in your original file.
3. Make sure your Expo Router routes are named `index`, `login`, `register`, and `dashboard`.
4. The original source imports some modules that were not used in the extracted screens; those unused imports were left out.
5. The original dashboard still uses the fallback map coordinates from the supplied code when the device location is not yet available.

The split preserves the behavior and UI from the supplied source; it does not implement or validate the Firebase backend/session module.
