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
  const { login, loginWithGoogle, register, error } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function submit() {
    setBusy(true);
    setMessage("");
    try {
      await login(email.trim().toLowerCase(), password);
      router.replace("/driver/Driver-dashboard");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "We couldn't sign you in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submitGoogle() {
    setGoogleBusy(true);
    setMessage("");
    try {
      if (await loginWithGoogle()) router.replace("/driver/Driver-dashboard");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Google sign-in failed. Please try again.");
    } finally {
      setGoogleBusy(false);
    }
  }

  async function resetPassword() {
    if (!email.trim()) {
      setMessage("Enter your email address first.");
      return;
    }
    try {
      await register.resetPassword(email.trim().toLowerCase());
      setMessage("Password reset email sent. Check your inbox.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : "Password reset could not be sent.");
    }
  }

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.authScreen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={styles.backButton} onPress={() => router.back()}><MaterialCommunityIcons name="arrow-left" size={22} color={navy} /></Pressable>
        <BrandMark />
        <Text style={styles.authTitle}>Welcome back</Text>
        <Text style={styles.authSubtitle}>Log in to get back on the road.</Text>
        <View style={styles.formCard}>
          <Text style={styles.fieldLabel}>Email address</Text>
          <TextInput style={styles.input} value={email} onChangeText={setEmail} placeholder="you@example.com" placeholderTextColor="#A0A8B6" keyboardType="email-address" autoCapitalize="none" />
          <Text style={[styles.fieldLabel, styles.spacedLabel]}>Password</Text>
          <TextInput style={styles.input} value={password} onChangeText={setPassword} placeholder="Your password" placeholderTextColor="#A0A8B6" secureTextEntry autoCapitalize="none" />
          <Pressable style={styles.forgot} onPress={() => void resetPassword()}><Text style={styles.forgotText}>Forgot password?</Text></Pressable>
          {message || error ? <Text style={styles.fieldError}>{message || error}</Text> : null}
          <Pressable style={[styles.primaryButton, (busy || googleBusy) && styles.disabled]} disabled={busy || googleBusy} onPress={() => void submit()}>
            {busy ? <ActivityIndicator color={navy} /> : <><Text style={styles.primaryButtonText}>Log in</Text><MaterialCommunityIcons name="arrow-right" size={20} color={navy} /></>}
          </Pressable>
          <View style={styles.authDivider}><View style={styles.authDividerLine} /><Text style={styles.authDividerText}>OR</Text><View style={styles.authDividerLine} /></View>
          <Pressable
            accessibilityRole="button"
            style={[styles.googleButton, (busy || googleBusy) && styles.disabled]}
            disabled={busy || googleBusy}
            onPress={() => void submitGoogle()}
          >
            {googleBusy ? <ActivityIndicator color={navy} /> : <><MaterialCommunityIcons name="google" size={19} color={navy} /><Text style={styles.googleButtonText}>Continue with Google</Text></>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
