import { z } from "zod";

const WebEnvSchema = z.object({
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  AUTHENTIK_ISSUER: z.url(),
  AUTHENTIK_CLIENT_ID: z.string().min(1),
  AUTHENTIK_CLIENT_SECRET: z.string().min(1),
  /** The address people use, such as https://daybook.example.com. Sign-in always returns here. */
  PUBLIC_URL: z.url(),
});

export type WebEnv = z.infer<typeof WebEnvSchema>;

export const getWebEnv = (): WebEnv => {
  const result = WebEnvSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(`Invalid web environment: ${result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return result.data;
};

export const oidcConfig = (env: WebEnv) => ({
  issuer: env.AUTHENTIK_ISSUER.endsWith("/") ? env.AUTHENTIK_ISSUER : `${env.AUTHENTIK_ISSUER}/`,
  clientId: env.AUTHENTIK_CLIENT_ID,
  clientSecret: env.AUTHENTIK_CLIENT_SECRET,
  redirectUri: new URL("/auth/callback", env.PUBLIC_URL).toString(),
});

export const secureCookies = (): boolean => process.env["NODE_ENV"] === "production" && process.env["COOKIE_SECURE"] !== "false";
