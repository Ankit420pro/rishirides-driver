import { MaterialCommunityIcons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { Controller } from "react-hook-form";
import type { Control } from "react-hook-form";
import { Alert, Image, Pressable, Text, TextInput, View } from "react-native";
import type { Photo, Registration } from "../forms/registration";
import { styles } from "../styles";
import { navy, muted } from "../constants/theme";

export function Field({
  label,
  control,
  name,
  placeholder,
  secureTextEntry,
  keyboardType,
  autoCapitalize = "none",
}: {
  label: string;
  control: Control<Registration>;
  name: keyof Registration;
  placeholder: string;
  secureTextEntry?: boolean;
  keyboardType?: "default" | "email-address" | "phone-pad" | "number-pad";
  autoCapitalize?: "none" | "words" | "characters";
}) {
  return (
    <Controller
      control={control}
      name={name}
      render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
        <View style={styles.fieldWrap}>
          <Text style={styles.fieldLabel}>{label}</Text>
          <TextInput
            style={[styles.input, error && styles.inputError]}
            value={typeof value === "string" ? value : ""}
            onChangeText={onChange}
            onBlur={onBlur}
            placeholder={placeholder}
            placeholderTextColor="#A0A8B6"
            secureTextEntry={secureTextEntry}
            keyboardType={keyboardType ?? "default"}
            autoCapitalize={autoCapitalize}
            autoCorrect={false}
          />
          {error?.message ? <Text style={styles.fieldError}>{error.message}</Text> : null}
        </View>
      )}
    />
  );
}

export function PhotoPicker({
  label,
  value,
  onChange,
  error,
}: {
  label: string;
  value: Photo;
  onChange: (photo: Photo) => void;
  error?: string;
}) {
  async function choose() {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) {
      Alert.alert("Photo access needed", "Allow photo access to upload your verification images.");
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsEditing: true,
      quality: 0.8,
    });
    if (!result.canceled) onChange(result.assets[0]);
  }

  return (
    <View style={styles.photoField}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <Pressable onPress={choose} style={[styles.photoButton, error && styles.inputError]}>
        {value ? (
          <Image source={{ uri: value.uri }} style={styles.photoPreview} />
        ) : (
          <MaterialCommunityIcons name="camera-plus-outline" size={23} color={navy} />
        )}
        <Text style={styles.photoButtonText}>{value ? "Change photo" : "Upload photo"}</Text>
        <MaterialCommunityIcons name="chevron-right" size={20} color={muted} />
      </Pressable>
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}