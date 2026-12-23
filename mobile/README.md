# Rishiides Driver (Expo)

The Expo driver app uses the FastAPI backend in `backend/` for driver login, availability, ride requests, ride status, trip history, and driver stats. Today's fare total is an estimate based on completed ride fare estimates in India local time; it is not a payout, wallet balance, or net earnings figure. Passenger ride requests are stored in MongoDB, so the app polls the authenticated driver endpoints rather than listening to Firestore.

## Run locally

1. Start MongoDB and the FastAPI server from the repository's `backend/` setup instructions.
2. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL` to the backend `/api` URL. Use `http://localhost:8000/api` for web, `http://10.0.2.2:8000/api` for the Android emulator, or your computer's LAN IP for a physical device.
3. Install packages and start Expo:

	```sh
	npm install
	npm start
	```

Drivers sign in with the phone number and password registered in the backend. Tokens are stored in SecureStore on native devices and local app storage on web. A driver profile must already exist in MongoDB and be approved before ride offers can be received.

## Ride flow

- Available offers poll `GET /api/rides/available` every five seconds while the driver is approved and online.
- Accepting, status changes, availability, active rides, and completed counts use the authenticated FastAPI driver endpoints.
- The dashboard shows completed/cancelled trip counts and today's completed-fare estimate. Trip history shows completed and cancelled rides; the fare amounts are estimates, not payout records.
- While online or on an active ride, location is sent to FastAPI and stored as a GeoJSON point for 3 km nearby matching; locations older than 60 seconds are excluded, and the point is cleared when the driver goes offline. Location is not sent to support.
- Connected foreground drivers receive authenticated WebSocket offer signals. Five-second polling remains the fallback; background push notifications are not configured.
- Safety status shows driver approval and on-device map location availability. Emergency calling and in-app support are not connected.
- The web map uses OpenStreetMap tiles via Leaflet; native maps use the same OSM tile source through `react-native-maps`. Attribution is displayed in-app.
- The driver map is constrained to Uttarakhand's rectangular geographic extent (not a state-shaped mask). Place search uses Photon/OpenStreetMap for typo-tolerant place lookup, with category shortcuts for schools, hospitals, restaurants, cafes, historical sites and police. Results are filtered to Uttarakhand; selecting one recenters the map and marks it. Use the existing OpenStreetMap attribution and keep public Photon searches occasional.
- The Street View control opens Google Maps at the selected place, city, or current coordinates. Panoramic imagery is subject to Google coverage and is not part of OpenStreetMap.
- In development, `/driver/Driver-dashboard?preview=1` shows sample Rishikesh, Dehradun, and Haridwar rides. Preview actions do not call the API.

## Registration

Driver registration uses the persistent WhatsApp verification flow. It requests a code from `POST /api/auth/driver/signup/otp`, then submits the verified phone, password, license, and vehicle details to `POST /api/auth/driver/signup`. The backend stores the driver with `profile_status: pending`; the new account can sign in by phone and password while it waits for admin approval. WhatsApp delivery requires a configured Meta WhatsApp Cloud API access token, phone number ID, and approved authentication template in `backend/.env`. Without those provider settings, the API returns `503 WhatsApp OTP is not configured on the server`; it does not pretend to send a code or create an unverified account.

If the app reports that the server cannot be reached, start the FastAPI server and check `EXPO_PUBLIC_API_URL`. It must point to a reachable backend host; use the computer's LAN IP for a physical device, not `localhost`. The client appends `/api` if it is omitted.

Set `EXPO_PUBLIC_API_URL` in the app's local `.env` to the backend `/api` URL. Android emulator: `http://10.0.2.2:8000/api`; iOS simulator or web: `http://localhost:8000/api`; physical phone: `http://<computer-LAN-IP>:8000/api`. The API client appends `/api` if the configured URL only contains the server origin.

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
