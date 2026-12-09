import { useEffect, useState } from "react";
import { CircleMarker, MapContainer, TileLayer, ZoomControl, useMap } from "react-leaflet";
import type { LocationObjectCoords } from "expo-location";
import type { CSSProperties } from "react";
import type { Region } from "react-native-maps";

const leafletStylesheetUrl = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";

export function DriverMap({ location, initialRegion, preview = false }: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
  preview?: boolean;
}) {
  const [stylesheetStatus, setStylesheetStatus] = useState<"loading" | "loaded" | "error">("loading");
  const center: [number, number] = location
    ? [location.latitude, location.longitude]
    : [initialRegion.latitude, initialRegion.longitude];
  const showMarker = Boolean(location) || preview;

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
    <MapContainer center={center} zoom={16} zoomControl={false} attributionControl={false} scrollWheelZoom style={mapContainerStyle}>
      <TileLayer
        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
        maxZoom={19}
      />
      <ZoomControl position="bottomright" />
      <MapCamera center={center} />
      {showMarker ? <>
        <CircleMarker center={center} radius={27} pathOptions={{ color: "#2BBF76", weight: 1, opacity: 0.1, fillColor: "#2BBF76", fillOpacity: 0.15 }} />
        <CircleMarker center={center} radius={10} pathOptions={{ color: "#FFFFFF", weight: 3, fillColor: "#20B96D", fillOpacity: 1 }} />
      </> : null}
    </MapContainer>
  );
}

function MapCamera({ center }: { center: [number, number] }) {
  const map = useMap();
  useEffect(() => {
    map.setView(center, map.getZoom(), { animate: false });
  }, [center[0], center[1], map]);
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