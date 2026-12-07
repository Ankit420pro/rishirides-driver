import { MaterialCommunityIcons } from "@expo/vector-icons";
import type { LocationObjectCoords } from "expo-location";
import { StyleSheet, View } from "react-native";
import type { Region } from "react-native-maps";
import { styles } from "../styles";

export function DriverMap({ location }: {
  location: LocationObjectCoords | null;
  initialRegion: Region;
}) {
  return (
    <View style={[styles.map, mapStyles.canvas]}>
      <View style={[mapStyles.road, mapStyles.roadA]} />
      <View style={[mapStyles.road, mapStyles.roadB]} />
      <View style={[mapStyles.road, mapStyles.roadC]} />
      <View style={mapStyles.marker}>
        <MaterialCommunityIcons name={location ? "crosshairs-gps" : "map-marker"} size={30} color="#18334A" />
      </View>
    </View>
  );
}

const mapStyles = StyleSheet.create({
  canvas: { backgroundColor: "#E5EDE6", overflow: "hidden" },
  road: { position: "absolute", height: 8, backgroundColor: "#FFFFFF", borderColor: "#D6E0D9", borderWidth: 1 },
  roadA: { width: "125%", top: "32%", left: "-10%", transform: [{ rotate: "-14deg" }] },
  roadB: { width: "130%", top: "64%", left: "-8%", transform: [{ rotate: "18deg" }] },
  roadC: { width: "90%", top: "43%", left: "24%", transform: [{ rotate: "72deg" }] },
  marker: { position: "absolute", left: "51%", top: "42%", width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: "#F5BE35", borderWidth: 2, borderColor: "#FFFFFF" },
});