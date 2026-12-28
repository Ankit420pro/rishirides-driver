import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Pressable, Text, View } from "react-native";
import type { Ride } from "../session";
import { styles } from "../styles";
import { muted, navy, yellow } from "../constants/theme";

export function RideCard({ ride, onAccept, onStatus, busy }: { ride: Ride; onAccept?: () => void; onStatus?: (status: string) => void; busy?: boolean }) {
  const active = Boolean(onStatus);
  return (
    <View style={styles.rideCard}>
      <View style={styles.rideCardTop}><View style={styles.rideRequestLabel}><View style={styles.onlineDot} /><Text style={styles.rideRequestText}>{active ? ride.status.replace("_", " ").toUpperCase() : "NEW RIDE REQUEST"}</Text></View><Text style={styles.rideFare}>{ride.fare === undefined ? "Fare unavailable" : `₹${Math.round(ride.fare)}`}</Text></View>
      <View style={styles.routePoint}><View style={styles.pickupPin} /><View style={styles.routeInfo}><Text style={styles.routeLabel}>PICKUP</Text><Text style={styles.routeAddress}>{ride.pickup}</Text></View></View>
      <View style={styles.routeConnector} />
      <View style={styles.routePoint}><View style={styles.dropPin} /><View style={styles.routeInfo}><Text style={styles.routeLabel}>DROP-OFF</Text><Text style={styles.routeAddress}>{ride.destination}</Text></View></View>
      {ride.passengerName ? <Text style={styles.riderName}><MaterialCommunityIcons name="account-outline" size={17} color={muted} />  {ride.passengerName}</Text> : null}
      {onAccept ? <Pressable style={[styles.rideAction, busy && styles.disabled]} disabled={busy} onPress={onAccept}><Text style={styles.rideActionText}>{busy ? "Accepting…" : "Accept ride"}</Text><MaterialCommunityIcons name="arrow-right" size={19} color={navy} /></Pressable> : null}
      {onStatus && <View style={styles.rideActionRow}>
        {ride.status === "accepted" && <Pressable style={styles.rideAction} onPress={() => onStatus("driver_arriving")}><Text style={styles.rideActionText}>On my way</Text></Pressable>}
        {ride.status === "driver_arriving" && <Pressable style={styles.rideAction} onPress={() => onStatus("driver_arrived")}><Text style={styles.rideActionText}>I’ve arrived</Text></Pressable>}
        {ride.status === "driver_arrived" && <Pressable style={styles.rideAction} onPress={() => onStatus("in_progress")}><Text style={styles.rideActionText}>Pick Up Passenger / Start Ride</Text></Pressable>}
        {ride.status === "in_progress" && <Pressable style={styles.rideAction} onPress={() => onStatus("completed")}><Text style={styles.rideActionText}>End ride</Text></Pressable>}
      </View>}
    </View>
  );
}