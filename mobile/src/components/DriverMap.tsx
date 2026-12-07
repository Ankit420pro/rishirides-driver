import MapView, { Marker, type Region } from "react-native-maps";
import type { LocationObjectCoords } from "expo-location";
import { styles } from "../styles";

export function DriverMap({ location, initialRegion }: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
}) {
  const region = location
    ? { latitude: location.latitude, longitude: location.longitude, latitudeDelta: 0.02, longitudeDelta: 0.02 }
    : initialRegion;

  return (
    <MapView style={styles.map} region={region} showsMyLocationButton={false}>
      {location ? <Marker coordinate={{ latitude: location.latitude, longitude: location.longitude }} title="Your location" /> : null}
    </MapView>
  );
}