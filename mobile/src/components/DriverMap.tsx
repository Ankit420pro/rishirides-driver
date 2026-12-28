import { useEffect, useState } from "react";
import { Platform } from "react-native";
import MapView, { Marker, UrlTile, type Region } from "react-native-maps";
import type { LocationObjectCoords } from "expo-location";
import { UTTARAKHAND_BOUNDS } from "../constants/uttarakhand";
import { styles } from "../styles";

export function DriverMap({
  location,
  initialRegion,
  searchPlace,
  ridePickup,
  rideDestination,
  rideStatus,
  passengerLocation,
}: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
  searchPlace: { latitude: number; longitude: number; displayName: string } | null;
  ridePickup?: { latitude: number; longitude: number; label: string } | null;
  rideDestination?: { latitude: number; longitude: number; label: string } | null;
  rideStatus?: string;
  passengerLocation?: { latitude: number; longitude: number } | null;
  preview?: boolean;
}) {
  const rideTarget = rideStatus === "in_progress" ? rideDestination : ridePickup;
  const activeRideRegion = ridePickup && rideTarget
    ? regionForRidePoints([
        location,
        rideTarget,
        passengerLocation ? { latitude: passengerLocation.latitude, longitude: passengerLocation.longitude } : null,
      ]) ?? initialRegion
    : initialRegion;
  const [region, setRegion] = useState(() => constrainRegion(activeRideRegion));

  useEffect(() => {
    setRegion(constrainRegion(activeRideRegion));
  }, [
    activeRideRegion.latitude,
    activeRideRegion.longitude,
    activeRideRegion.latitudeDelta,
    activeRideRegion.longitudeDelta,
    initialRegion.latitude,
    initialRegion.longitude,
    initialRegion.latitudeDelta,
    initialRegion.longitudeDelta,
  ]);

  function handleRegionChange(nextRegion: Region) {
    const constrainedRegion = constrainRegion(nextRegion);
    setRegion((currentRegion) => regionsEqual(currentRegion, constrainedRegion) ? currentRegion : constrainedRegion);
  }

  return (
    <MapView
      style={styles.map}
      region={region}
      onRegionChangeComplete={handleRegionChange}
      maxZoomLevel={19}
      mapType={Platform.OS === "android" ? "none" : "standard"}
      showsMyLocationButton={false}
    >
      <UrlTile
        urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maximumZ={19}
        tileSize={256}
        zIndex={2}
        shouldReplaceMapContent={Platform.OS === "ios"}
      />
      {location ? <Marker coordinate={{ latitude: location.latitude, longitude: location.longitude }} title="Your location" /> : null}
      {ridePickup ? (
        <Marker
          coordinate={{ latitude: ridePickup.latitude, longitude: ridePickup.longitude }}
          title={`Pickup: ${ridePickup.label}`}
          pinColor="#257953"
        />
      ) : null}
      {rideDestination ? (
        <Marker
          coordinate={{ latitude: rideDestination.latitude, longitude: rideDestination.longitude }}
          title={`Destination: ${rideDestination.label}`}
          pinColor="#D9534F"
        />
      ) : null}
      {passengerLocation ? (
        <Marker
          coordinate={{ latitude: passengerLocation.latitude, longitude: passengerLocation.longitude }}
          title="Passenger location"
          pinColor="#E7A80B"
        />
      ) : null}
      {searchPlace ? (
        <Marker
          coordinate={{ latitude: searchPlace.latitude, longitude: searchPlace.longitude }}
          title={searchPlace.displayName}
          pinColor="#D9534F"
        />
      ) : null}
    </MapView>
  );
}

function regionForRidePoints(points: Array<{ latitude: number; longitude: number } | LocationObjectCoords | null>) {
  const locations = points.filter((point): point is { latitude: number; longitude: number } => point !== null);
  if (locations.length < 2) return null;
  const latitudes = locations.map((point) => point.latitude);
  const longitudes = locations.map((point) => point.longitude);
  return {
    latitude: (Math.max(...latitudes) + Math.min(...latitudes)) / 2,
    longitude: (Math.max(...longitudes) + Math.min(...longitudes)) / 2,
    latitudeDelta: Math.max(0.012, (Math.max(...latitudes) - Math.min(...latitudes)) * 1.6),
    longitudeDelta: Math.max(0.012, (Math.max(...longitudes) - Math.min(...longitudes)) * 1.6),
  };
}

function constrainRegion(region: Region): Region {
  const latitudeDelta = Math.min(region.latitudeDelta, UTTARAKHAND_BOUNDS.north - UTTARAKHAND_BOUNDS.south);
  const longitudeDelta = Math.min(region.longitudeDelta, UTTARAKHAND_BOUNDS.east - UTTARAKHAND_BOUNDS.west);
  return {
    latitude: Math.max(
      UTTARAKHAND_BOUNDS.south + latitudeDelta / 2,
      Math.min(UTTARAKHAND_BOUNDS.north - latitudeDelta / 2, region.latitude),
    ),
    longitude: Math.max(
      UTTARAKHAND_BOUNDS.west + longitudeDelta / 2,
      Math.min(UTTARAKHAND_BOUNDS.east - longitudeDelta / 2, region.longitude),
    ),
    latitudeDelta,
    longitudeDelta,
  };
}

function regionsEqual(first: Region, second: Region): boolean {
  return Math.abs(first.latitude - second.latitude) < 0.00001
    && Math.abs(first.longitude - second.longitude) < 0.00001
    && Math.abs(first.latitudeDelta - second.latitudeDelta) < 0.00001
    && Math.abs(first.longitudeDelta - second.longitudeDelta) < 0.00001;
}