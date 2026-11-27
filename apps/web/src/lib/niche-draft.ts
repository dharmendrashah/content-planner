import type { NicheProfile } from "@planner/domain";

export interface NicheDraft {
  readonly description: string;
  readonly keywords: string;
  readonly hashtags: string;
  readonly subreddits: string;
  readonly audience: string;
  readonly voiceNotes: string;
  readonly seedAccounts: string;
}

export const toDraft = (profile: NicheProfile): NicheDraft => ({
  description: profile.description,
  keywords: profile.keywords.join("\n"),
  hashtags: profile.hashtags.join("\n"),
  subreddits: profile.subreddits.join("\n"),
  audience: profile.audience,
  voiceNotes: profile.voiceNotes,
  seedAccounts: profile.seedAccounts.map((s) => `${s.platform}:${s.handle}`).join("\n"),
});

/** Splits a textarea into clean items. Accepts newlines or commas and strips a leading #, @ or r/. */
export const toList = (value: string): string[] =>
  value
    .split(/\r?\n|,/)
    .map((line) => line.trim().replace(/^[#@]|^r\//i, ""))
    .filter((line) => line.length > 0);
