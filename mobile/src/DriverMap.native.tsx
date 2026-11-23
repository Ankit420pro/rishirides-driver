import MapView, { Marker } from "react-native-maps";
import type { StyleProp, ViewStyle } from "react-native";

type DriverMapProps = {
  style: StyleProp<ViewStyle>;
  initialRegion: {
    latitude: number;
    longitude: number;
    latitudeDelta: number;
    longitudeDelta: number;
  };
  location: { latitude: number; longitude: number } | null;
};

export default function DriverMap({ style, initialRegion, location }: DriverMapProps) {
  return (
    <MapView style={style} initialRegion={initialRegion} showsUserLocation={Boolean(location)} showsMyLocationButton={false}>
      {location ? <Marker coordinate={{ latitude: location.latitude, longitude: location.longitude }} title="Your location" /> : null}
    </MapView>
  );
}
