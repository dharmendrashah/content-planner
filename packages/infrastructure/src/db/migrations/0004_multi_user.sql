-- Daybook becomes multi-user. Existing data belongs to one owner, created here with a placeholder email
-- (the migrate command replaces it with OWNER_EMAIL). Order matters: add the columns empty, fill them, then enforce.

CREATE TABLE "users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"authentik_id" text,
	"email" text NOT NULL,
	"name" text,
	"role" text DEFAULT 'user' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"timezone" text DEFAULT 'UTC' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	CONSTRAINT "users_authentik_id_unique" UNIQUE("authentik_id"),
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "user_posts" (
	"user_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_posts_user_id_post_id_pk" PRIMARY KEY("user_id","post_id")
);
--> statement-breakpoint
INSERT INTO "users" ("id", "email", "name", "role", "status")
SELECT '00000000-0000-7000-8000-000000000001', 'owner@daybook.invalid', 'Owner', 'admin', 'active'
WHERE EXISTS (SELECT 1 FROM "niche_profiles") OR EXISTS (SELECT 1 FROM "playbooks") OR EXISTS (SELECT 1 FROM "tasks")
	OR EXISTS (SELECT 1 FROM "collector_runs") OR EXISTS (SELECT 1 FROM "posts") OR EXISTS (SELECT 1 FROM "post_analyses");
--> statement-breakpoint
ALTER TABLE "niche_profiles" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "playbooks" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "collector_runs" ADD COLUMN "user_id" uuid;--> statement-breakpoint
ALTER TABLE "post_analyses" ADD COLUMN "user_id" uuid;--> statement-breakpoint
UPDATE "niche_profiles" SET "user_id" = '00000000-0000-7000-8000-000000000001' WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "playbooks" SET "user_id" = '00000000-0000-7000-8000-000000000001' WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "tasks" SET "user_id" = '00000000-0000-7000-8000-000000000001' WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "collector_runs" SET "user_id" = '00000000-0000-7000-8000-000000000001' WHERE "user_id" IS NULL;--> statement-breakpoint
UPDATE "post_analyses" SET "user_id" = '00000000-0000-7000-8000-000000000001' WHERE "user_id" IS NULL;--> statement-breakpoint
INSERT INTO "user_posts" ("user_id", "post_id", "kind")
SELECT '00000000-0000-7000-8000-000000000001', "id", "source" FROM "posts"
WHERE EXISTS (SELECT 1 FROM "users" WHERE "id" = '00000000-0000-7000-8000-000000000001');--> statement-breakpoint
ALTER TABLE "niche_profiles" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "playbooks" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "collector_runs" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "post_analyses" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "post_analyses" DROP CONSTRAINT "post_analyses_pkey";--> statement-breakpoint
ALTER TABLE "post_analyses" ADD CONSTRAINT "post_analyses_user_id_post_id_pk" PRIMARY KEY("user_id","post_id");--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_posts" ADD CONSTRAINT "user_posts_post_id_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collector_runs" ADD CONSTRAINT "collector_runs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "niche_profiles" ADD CONSTRAINT "niche_profiles_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "playbooks" ADD CONSTRAINT "playbooks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "post_analyses" ADD CONSTRAINT "post_analyses_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
DROP INDEX "collector_runs_platform_time_idx";--> statement-breakpoint
DROP INDEX "tasks_date_platform_idx";--> statement-breakpoint
CREATE INDEX "user_posts_user_kind_idx" ON "user_posts" USING btree ("user_id","kind");--> statement-breakpoint
CREATE INDEX "collector_runs_user_platform_time_idx" ON "collector_runs" USING btree ("user_id","platform","finished_at");--> statement-breakpoint
CREATE INDEX "niche_profiles_user_idx" ON "niche_profiles" USING btree ("user_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_user_date_platform_idx" ON "tasks" USING btree ("user_id","date","platform");
