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
