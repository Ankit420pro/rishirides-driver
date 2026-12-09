import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useSession } from "../src/session";
import { BrandMark } from "../src/components/BrandMark";
import { styles } from "../src/styles";
import { navy } from "../src/constants/theme";

export default function LoginScreen() {
  const router = useRouter();
  const { login, error } = useSession();
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      await login(phone.trim(), password);
      router.replace("/driver/Driver-dashboard");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.authScreen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={styles.backButton} onPress={() => router.back()}><MaterialCommunityIcons name="arrow-left" size={22} color={navy} /></Pressable>
        <BrandMark />
        <Text style={styles.authTitle}>Welcome back</Text>
        <Text style={styles.authSubtitle}>Use your registered mobile number to get back on the road.</Text>
        <View style={styles.formCard}>
          <Text style={styles.fieldLabel}>Mobile number</Text>
          <TextInput style={styles.input} value={phone} onChangeText={setPhone} placeholder="+91 98765 43210" placeholderTextColor="#A0A8B6" keyboardType="phone-pad" autoCapitalize="none" />
          <Text style={[styles.fieldLabel, styles.spacedLabel]}>Password</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="Your password" placeholderTextColor="#A0A8B6" secureTextEntry autoCapitalize="none" />
          {message || error ? <Text style={styles.fieldError}>{message || error}</Text> : null}
          <Pressable style={[styles.primaryButton, busy && styles.disabled]} disabled={busy} onPress={() => void submit()}>
            {busy ? <ActivityIndicator color={navy} /> : <><Text style={styles.primaryButtonText}>Log in</Text><MaterialCommunityIcons name="arrow-right" size={20} color={navy} /></>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
