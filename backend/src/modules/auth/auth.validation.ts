import { z } from "zod";

const NAME_REGEX = /^[a-zA-Z ]+$/;

// min 8, ≥1 upper, ≥1 lower, ≥1 digit, ≥1 special (non-alphanumeric non-space)
const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^a-zA-Z\d\s]).{8,}$/;

export const signupSchema = z.object({
  name: z
    .string()
    .min(1, "Name is required")
    .regex(NAME_REGEX, "Name must contain only alphabetic characters and spaces"),
  email: z.string().email("Invalid email format"),
  password: z
    .string()
    .min(8, "Password must be at least 8 characters")
    .regex(
      PASSWORD_REGEX,
      "Password must contain at least 1 uppercase, 1 lowercase, 1 digit, and 1 special character",
    ),
  role: z.enum(["author", "reader"]),
});

export const loginSchema = z.object({
  email: z.string().email("Invalid email format"),
  password: z.string().min(1, "Password is required"),
});

export type SignupInput = z.infer<typeof signupSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
