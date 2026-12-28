import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, TileLayer, Tooltip, ZoomControl, useMap } from "react-leaflet";
import type { LocationObjectCoords } from "expo-location";
import type { CSSProperties } from "react";
import type { LatLngBoundsExpression } from "leaflet";
import type { Region } from "react-native-maps";
import { UTTARAKHAND_BOUNDS } from "../constants/uttarakhand";

const leafletStylesheetUrl = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
const uttarakhandBounds: LatLngBoundsExpression = [
  [UTTARAKHAND_BOUNDS.south, UTTARAKHAND_BOUNDS.west],
  [UTTARAKHAND_BOUNDS.north, UTTARAKHAND_BOUNDS.east],
];

export function DriverMap({
  location,
  initialRegion,
  searchPlace,
  ridePickup,
  rideDestination,
  rideStatus,
  passengerLocation,
  preview = false,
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
  const [stylesheetStatus, setStylesheetStatus] = useState<"loading" | "loaded" | "error">("loading");
  const center: [number, number] = searchPlace
    ? [searchPlace.latitude, searchPlace.longitude]
    : location ? [location.latitude, location.longitude]
    : [initialRegion.latitude, initialRegion.longitude];
  const showMarker = Boolean(location) || (preview && !searchPlace);
  const rideTarget = rideStatus === "in_progress" ? rideDestination : ridePickup;
  const focusPoints = ridePickup && rideTarget
    ? [
        ...(location ? [[location.latitude, location.longitude] as [number, number]] : []),
        [rideTarget.latitude, rideTarget.longitude] as [number, number],
        ...(passengerLocation ? [[passengerLocation.latitude, passengerLocation.longitude] as [number, number]] : []),
      ]
    : [];
  const focusKey = focusPoints.map((point) => point.join(",")).join(";");

  useEffect(() => {
    const stylesheet = document.createElement("link");
    stylesheet.rel = "stylesheet";
    stylesheet.href = leafletStylesheetUrl;
    stylesheet.onload = () => setStylesheetStatus("loaded");
    stylesheet.onerror = () => setStylesheetStatus("error");
    document.head.append(stylesheet);

    return () => stylesheet.remove();
  }, []);

  if (stylesheetStatus === "error") {
    return <div role="alert" style={mapContainerStyle}>Unable to load map styles. Check your internet connection.</div>;
  }

  if (stylesheetStatus === "loading") {
    return <div aria-label="Loading map" style={mapContainerStyle} />;
  }

  return (
    <MapContainer
      center={center}
      zoom={16}
      maxBounds={uttarakhandBounds}
      maxBoundsViscosity={1}
      zoomControl={false}
      attributionControl={false}
      scrollWheelZoom
      style={mapContainerStyle}
    >
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ZoomControl position="bottomright" />
      <MapCamera center={center} focusPoints={focusPoints} focusKey={focusKey} focusZoom={location || searchPlace ? 15 : undefined} />
      {showMarker ? <>
        <CircleMarker center={center} radius={27} pathOptions={{ color: "#2BBF76", weight: 1, opacity: 0.1, fillColor: "#2BBF76", fillOpacity: 0.15 }} />
        <CircleMarker center={center} radius={10} pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#20B96D", fillOpacity: 1 }} />
      </> : null}
      {searchPlace ? (
        <CircleMarker
          center={[searchPlace.latitude, searchPlace.longitude]}
          radius={10}
          pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#D9534F", fillOpacity: 1 }}
        >
          <Tooltip direction="top">{searchPlace.displayName}</Tooltip>
        </CircleMarker>
      ) : null}
      {ridePickup ? (
        <CircleMarker
          center={[ridePickup.latitude, ridePickup.longitude]}
          radius={9}
          pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#257953", fillOpacity: 1 }}
        >
          <Tooltip direction="top">Pickup: {ridePickup.label}</Tooltip>
        </CircleMarker>
      ) : null}
      {rideDestination ? (
        <CircleMarker
          center={[rideDestination.latitude, rideDestination.longitude]}
          radius={9}
          pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#D9534F", fillOpacity: 1 }}
        >
          <Tooltip direction="top">Destination: {rideDestination.label}</Tooltip>
        </CircleMarker>
      ) : null}
      {passengerLocation ? (
        <CircleMarker
          center={[passengerLocation.latitude, passengerLocation.longitude]}
          radius={10}
          pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#E7A80B", fillOpacity: 1 }}
        >
          <Tooltip direction="top">Passenger location</Tooltip>
        </CircleMarker>
      ) : null}
    </MapContainer>
  );
}

function MapCamera({ center, focusPoints, focusKey, focusZoom }: {
  center: [number, number];
  focusPoints: [number, number][];
  focusKey: string;
  focusZoom?: number;
}) {
  const map = useMap();
  useEffect(() => {
    if (focusPoints.length > 1) {
      map.fitBounds(focusPoints, { padding: [40, 40], maxZoom: 15, animate: false });
      return;
    }
    const constrainMap = () => {
      const minimumZoom = map.getBoundsZoom(uttarakhandBounds, true);
      map.setMinZoom(minimumZoom);
      map.setMaxBounds(uttarakhandBounds);
      map.setView(center, Math.max(map.getZoom(), minimumZoom, focusZoom ?? 0), { animate: false });
    };
    constrainMap();
    map.on("resize", constrainMap);
    return () => {
      map.off("resize", constrainMap);
    };
  }, [center[0], center[1], focusKey, focusZoom, map]);
  return null;
}

const mapContainerStyle: CSSProperties = {
  position: "absolute",
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  backgroundColor: "#E9ECEF",
};