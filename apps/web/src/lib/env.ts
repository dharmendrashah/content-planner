import { z } from "zod";

const WebEnvSchema = z.object({
  ADMIN_PASSWORD: z.string().min(8, "ADMIN_PASSWORD must be at least 8 characters"),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
});

export type WebEnv = z.infer<typeof WebEnvSchema>;

export const getWebEnv = (): WebEnv => {
  const result = WebEnvSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Invalid web environment: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return result.data;
};
