import type { OwnPostReader } from "@planner/application";
import { type Platform, type Post, PostSchema } from "@planner/domain";
import type { MindcaseClient } from "./client";
import { PLATFORM_SPECS } from "./platforms";

export class MindcasePostReader implements OwnPostReader {
  constructor(private readonly client: Pick<MindcaseClient, "run">) {}

  async read(platform: Platform, url: string): Promise<Post | null> {
    const spec = PLATFORM_SPECS[platform];
    const params = spec.forUrl(url);
    if (!params) return null;
    const rows = await this.client.run(spec.agent, params);
    for (const row of rows) {
      const candidate = spec.map(row);
      const parsed = candidate ? PostSchema.safeParse(candidate) : null;
      if (parsed?.success) return parsed.data;
    }
    return null;
  }
}
