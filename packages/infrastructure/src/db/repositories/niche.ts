import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { type NicheProfile, NicheProfileSchema } from "@planner/domain";
import type { NicheRepository } from "@planner/application";
import type { Database } from "../client";
import { nicheProfiles } from "../schema";

export class DrizzleNicheRepository implements NicheRepository {
  constructor(
    private readonly db: Database,
    private readonly userId: string,
  ) {}

  async getApproved(): Promise<NicheProfile | null> {
    const [row] = await this.db
      .select()
      .from(nicheProfiles)
      .where(and(eq(nicheProfiles.userId, this.userId), isNotNull(nicheProfiles.approvedAt)))
      .orderBy(desc(nicheProfiles.version))
      .limit(1);
    return row ? NicheProfileSchema.parse(row.profile) : null;
  }

  async save(profile: NicheProfile, approved: boolean): Promise<void> {
    await this.db.insert(nicheProfiles).values({
      userId: this.userId,
      version: sql`(SELECT coalesce(max(version), 0) + 1 FROM niche_profiles WHERE user_id = ${this.userId})`,
      profile,
      approvedAt: approved ? new Date() : null,
    });
  }
}
