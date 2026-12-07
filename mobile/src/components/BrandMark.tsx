import { MaterialCommunityIcons } from "@expo/vector-icons";
import { View } from "react-native";
import { styles } from "../styles";
import { navy } from "../constants/theme";

export function BrandMark({ large = false }: { large?: boolean }) {
  return (
    <View style={[styles.brandMark, large && styles.brandMarkLarge]}>
      <MaterialCommunityIcons name="steering" size={large ? 34 : 24} color={navy} />
      <View style={styles.brandDot} />
    </View>
  );
}
