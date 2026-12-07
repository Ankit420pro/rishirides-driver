import { Platform } from "react-native";
import MapView, { Marker, UrlTile, type Region } from "react-native-maps";
import type { LocationObjectCoords } from "expo-location";
import { styles } from "../styles";

export function DriverMap({ location, initialRegion }: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
  preview?: boolean;
}) {
  return (
    <MapView
      style={styles.map}
      region={initialRegion}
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
    </MapView>
  );
}