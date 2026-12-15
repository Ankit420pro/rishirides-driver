import * as ImagePicker from "expo-image-picker";
import { z } from "zod";

export type Photo = ImagePicker.ImagePickerAsset | null;
export const registrationSchema = z.object({
  fullName: z.string().trim().min(2, "Enter your full name"),
  phone: z.string().transform((value) => value.replace(/[\s().-]/g, "")).pipe(
    z.string().regex(/^\+91[6-9]\d{9}$/, "Enter a valid Indian mobile number"),
  ),
  password: z.string().min(12, "Use at least 12 characters for your password"),
  vehicleType: z.enum(["car", "bike", "auto"]),
  vehicleNumber: z.string().trim().min(5, "Enter your vehicle registration number"),
  vehicleModel: z.string().trim().min(2, "Enter your vehicle model"),
  vehicleColour: z.string().trim().min(2, "Enter your vehicle colour"),
  drivingLicenseNumber: z.string().trim().min(4, "Enter your driving license number"),
  otp: z.string().regex(/^\d{6}$/, "Enter the six-digit code"),
});
export type Registration = z.infer<typeof registrationSchema>;

export const defaults: Registration = {
  fullName: "",
  phone: "+91",
  password: "",
  vehicleType: "car",
  vehicleNumber: "",
  vehicleModel: "",
  vehicleColour: "",
  drivingLicenseNumber: "",
  otp: "",
};