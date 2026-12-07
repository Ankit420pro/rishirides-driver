import { useEffect } from "react";
import { CircleMarker, MapContainer, TileLayer, ZoomControl, useMap } from "react-leaflet";
import "leaflet/dist/leaflet.css";
import type { LocationObjectCoords } from "expo-location";
import type { CSSProperties } from "react";
import type { Region } from "react-native-maps";

export function DriverMap({ location, initialRegion, preview = false }: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
  preview?: boolean;
}) {
  const center: [number, number] = location
    ? [location.latitude, location.longitude]
    : [initialRegion.latitude, initialRegion.longitude];
  const showMarker = Boolean(location) || preview;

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