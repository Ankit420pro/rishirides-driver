# Rishiides Driver (Expo)

The Expo driver app uses the FastAPI backend in `backend/` for driver login, availability, ride requests, ride status, and completed-ride counts. Passenger ride requests are stored in MongoDB, so the app polls the authenticated driver endpoints rather than listening to Firestore.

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
- Location permission is used to center the local map while working. The current FastAPI backend does not persist live driver coordinates.
- The web map uses OpenStreetMap tiles via Leaflet; native maps use the same OSM tile source through `react-native-maps`. Attribution is displayed in-app.
- The Street View control opens Google Maps at the selected city or current coordinates. Panoramic imagery is subject to Google coverage and is not part of OpenStreetMap.
- In development, `/driver/Driver-dashboard?preview=1` shows sample Rishikesh, Dehradun, and Haridwar rides. Preview actions do not call the API.

## Registration

The current registration screen uses the temporary WhatsApp verification endpoints. That flow verifies a phone number but intentionally does not create an account or save an application. New driver accounts must be created through the backend's full `/api/auth/driver/signup/otp` and `/api/auth/driver/signup` flow before they can sign in.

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
