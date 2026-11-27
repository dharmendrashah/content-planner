DROP INDEX "tasks_date_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_date_platform_idx" ON "tasks" USING btree ("date","platform");