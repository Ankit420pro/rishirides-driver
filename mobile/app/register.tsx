import { useEffect, useState } from "react";
import { zodResolver } from "@hookform/resolvers/zod";
import { MaterialCommunityIcons } from "@expo/vector-icons";
import { Controller, useForm } from "react-hook-form";
import { useRouter } from "expo-router";
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "../src/session";
import { Field } from "../src/components/RegistrationFields";
import { defaults, registrationSchema } from "../src/forms/registration";
import type { Registration } from "../src/forms/registration";
import { styles } from "../src/styles";
import { navy, navySoft, muted, yellow } from "../src/constants/theme";

export default function RegistrationScreen() {
  const router = useRouter();
  const { register: actions } = useSession();
  const [step, setStep] = useState(0);
  const [busy, setBusy] = useState(false);
  const [otpSent, setOtpSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  const [complete, setComplete] = useState(false);
  const [verificationSkipped, setVerificationSkipped] = useState(false);
  const {
    control,
    getValues,
    trigger,
    handleSubmit,
  } = useForm<Registration>({
    defaultValues: defaults,
    resolver: zodResolver(registrationSchema),
    mode: "onTouched",
  });

  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => setCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const steps = ["Personal", "Vehicle", "Verify"];
  const fields: (keyof Registration)[][] = [
    ["fullName", "phone", "email"],
    ["vehicleType", "vehicleNumber", "vehicleModel", "vehicleColour"],
    ["otp"],
  ];

  async function next() {
    const valid = await trigger(fields[step]);
    if (valid) {
      setErrorMessage("");
      setStep((value) => Math.min(value + 1, 2));
    }
  }

  async function sendOtp() {
    if (cooldown > 0) return;
    const valid = await trigger(["phone"]);
    if (!valid) {
      setStep(0);
      return;
    }
    setBusy(true);
    setErrorMessage("");
    try {
      await actions.requestOtp(getValues("phone"));
      setOtpSent(true);
      setCooldown(60);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "We couldn't send your code.");
    } finally {
      setBusy(false);
    }
  }

  async function finish(values: Registration) {
    if (!otpSent) {
      setErrorMessage("Request a WhatsApp code before verifying your phone.");
      return;
    }
    setBusy(true);
    setErrorMessage("");
    try {
      const result = await actions.submitRegistration({
        full_name: values.fullName.trim(),
        phone: values.phone,
        email: values.email.trim().toLowerCase(),
        otp: values.otp,
        vehicle_type: values.vehicleType,
        vehicle_number: values.vehicleNumber.trim().toUpperCase(),
        vehicle_model: values.vehicleModel.trim(),
        vehicle_colour: values.vehicleColour.trim(),
      });
      setSuccessMessage(result.detail);
      setComplete(true);
    } catch (cause) {
      setErrorMessage(cause instanceof Error ? cause.message : "Registration could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function skipVerificationForPreview() {
    setErrorMessage("");
    setVerificationSkipped(true);
    setSuccessMessage("Development preview only. Your phone was not verified, and no registration data or account was saved.");
    setComplete(true);
  }

  if (complete) return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.authScreen}>
        <View style={styles.noticeIcon}><MaterialCommunityIcons name="check-circle-outline" size={27} color={navy} /></View>
        <Text style={styles.authTitle}>{verificationSkipped ? "Verification skipped" : "Phone verified"}</Text>
        <Text style={styles.authSubtitle}>{successMessage}</Text>
        <Pressable style={styles.primaryButton} onPress={() => router.replace("/")}>
          <Text style={styles.primaryButtonText}>Back to home</Text>
          <MaterialCommunityIcons name="arrow-right" size={20} color={navy} />
        </Pressable>
      </View>
    </SafeAreaView>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.registrationScreen} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={styles.registrationHeader}>
          <Pressable style={styles.backButton} onPress={step > 0 ? () => setStep((value) => value - 1) : () => router.back()}>
            <MaterialCommunityIcons name="arrow-left" size={22} color={navy} />
          </Pressable>
          <View style={styles.stepCount}><Text style={styles.stepCountText}>{step + 1} <Text style={styles.stepCountMuted}>/ 3</Text></Text></View>
        </View>
        <View style={styles.progressTrack}>{steps.map((item, index) => <View key={item} style={[styles.progressSegment, index <= step && styles.progressActive]} />)}</View>
        <ScrollView contentContainerStyle={styles.registrationContent} keyboardShouldPersistTaps="handled">
          <Text style={styles.stepEyebrow}>DRIVER SIGN-UP · {steps[step].toUpperCase()}</Text>
          <Text style={styles.authTitle}>{["Let's get to know you.", "Tell us about your ride.", "Verify your phone."][step]}</Text>
          <Text style={styles.authSubtitle}>{["Add your contact details to begin.", "Share the vehicle details you plan to drive.", "We'll send a six-digit code to your WhatsApp number."][step]}</Text>
          <View style={styles.formCard}>
            {step === 0 && <>
              <Field control={control} name="fullName" label="Full name" placeholder="As shown on your ID" autoCapitalize="words" />
              <Field control={control} name="phone" label="Mobile number" placeholder="+91 98765 43210" keyboardType="phone-pad" />
              <Field control={control} name="email" label="Email address" placeholder="you@example.com" keyboardType="email-address" />
            </>}
            {step === 1 && <>
              <Text style={styles.fieldLabel}>Vehicle type</Text>
              <Controller control={control} name="vehicleType" render={({ field: { value, onChange } }) => (
                <View style={styles.vehicleTypes}>{(["car", "bike", "auto"] as const).map((type) => (
                  <Pressable key={type} onPress={() => onChange(type)} style={[styles.vehicleType, value === type && styles.vehicleTypeSelected]}>
                    <MaterialCommunityIcons name={type === "car" ? "car-side" : type === "bike" ? "motorbike" : "rickshaw"} size={22} color={value === type ? navy : muted} />
                    <Text style={[styles.vehicleTypeText, value === type && styles.vehicleTypeTextSelected]}>{type.toUpperCase()}</Text>
                  </Pressable>
                ))}</View>
              )} />
              <Field control={control} name="vehicleNumber" label="Registration number" placeholder="e.g. KA 03 AB 1234" autoCapitalize="characters" />
              <Field control={control} name="vehicleModel" label="Vehicle model" placeholder="e.g. Maruti Swift" autoCapitalize="words" />
              <Field control={control} name="vehicleColour" label="Vehicle colour" placeholder="e.g. Pearl white" autoCapitalize="words" />
            </>}
            {step === 2 && <>
              <View style={styles.emailBadge}><MaterialCommunityIcons name="whatsapp" size={24} color={navy} /><View style={{ flex: 1 }}><Text style={styles.emailBadgeLabel}>CODE WILL BE SENT TO</Text><Text style={styles.emailBadgeAddress}>{getValues("phone")}</Text></View></View>
              <Text style={styles.otpIntro}>Enter the six-digit code sent to your WhatsApp.</Text>
              <Field control={control} name="otp" label="WhatsApp verification code" placeholder="000000" keyboardType="number-pad" />
              <Pressable style={styles.resendButton} disabled={busy || cooldown > 0} onPress={() => void sendOtp()}>
                <Text style={[styles.resendText, cooldown > 0 && styles.resendDisabled]}>{cooldown > 0 ? `Resend code in ${cooldown}s` : otpSent ? "Resend WhatsApp code" : "Send WhatsApp code"}</Text>
              </Pressable>
              {__DEV__ ? <Pressable style={styles.resendButton} onPress={skipVerificationForPreview}>
                <Text style={styles.resendText}>Skip code for development preview</Text>
              </Pressable> : null}
              {!otpSent ? <Text style={styles.otpHint}>A code is valid for five minutes. Request another if it expires.</Text> : <Text style={styles.otpHint}>Code sent. Check WhatsApp on this number.</Text>}
            </>}
            {errorMessage ? <Text style={styles.fieldError}>{errorMessage}</Text> : null}
            <Pressable
              style={[styles.primaryButton, busy && styles.disabled]}
              disabled={busy}
              onPress={step < 2 ? () => void next() : () => void handleSubmit((values) => finish(values))()}
            >
              {busy ? <ActivityIndicator color={navy} /> : <><Text style={styles.primaryButtonText}>{step === 2 ? "Verify phone" : "Continue"}</Text><MaterialCommunityIcons name="arrow-right" size={20} color={navy} /></>}
            </Pressable>
            {step === 2 ? <Text style={styles.terms}>This temporary check verifies your phone only. No account or driver application will be saved.</Text> : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
