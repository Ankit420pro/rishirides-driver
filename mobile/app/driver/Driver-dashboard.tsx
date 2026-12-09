import DashboardScreen from "../dashboard";
import { useLocalSearchParams } from "expo-router";

export default function DriverDashboardRoute() {
	const { preview } = useLocalSearchParams<{ preview?: string }>();
	return <DashboardScreen preview={__DEV__ && preview === "1"} />;
    
}
