import { z } from "zod";
import bcrypt from "bcryptjs";

// bcrypt only uses the first 72 bytes, so longer passwords are refused rather than silently cut.
export const newPassword = z.string().min(8, "Use at least 8 characters.")
  .refine((p) => Buffer.byteLength(p, "utf8") <= 72, "Use at most 72 characters.");

export const hashPassword = (p: string) => bcrypt.hash(p, 10);
export const checkPassword = (p: string, h: string) => bcrypt.compare(p, h);
