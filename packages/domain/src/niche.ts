import { z } from "zod";
import { PlatformSchema } from "./platform";

export const SeedAccountSchema = z.object({
  platform: PlatformSchema,
  handle: z.string().min(1),
});

export const NicheProfileSchema = z.object({
  description: z.string().min(1),
  keywords: z.array(z.string().min(1)).min(1),
  hashtags: z.array(z.string().min(1)),
  subreddits: z.array(z.string().min(1)),
  seedAccounts: z.array(SeedAccountSchema),
  audience: z.string(),
  voiceNotes: z.string(),
});
export type NicheProfile = z.infer<typeof NicheProfileSchema>;
