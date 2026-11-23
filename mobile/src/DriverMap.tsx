import { StyleSheet, Text, View } from "react-native";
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
  const coordinates = location ?? initialRegion;

  return (
    <View style={[style, styles.map]}>
      <Text style={styles.pin}>●</Text>
      <Text style={styles.coordinates}>
        {coordinates.latitude.toFixed(4)}, {coordinates.longitude.toFixed(4)}
      </Text>
      <Text style={styles.label}>{location ? "Live location" : "Map preview"}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  map: {
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "#E8EDF4",
  },
  pin: {
    color: "#F5BE35",
    fontSize: 28,
    lineHeight: 34,
  },
  coordinates: {
    color: "#101E3B",
    fontSize: 12,
    fontWeight: "700",
  },
  label: {
    color: "#778198",
    fontSize: 10,
    marginTop: 4,
  },
});
