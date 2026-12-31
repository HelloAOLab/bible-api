CREATE TYPE "public"."publish_target" AS ENUM('free', 'private');--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'retarget';--> statement-breakpoint
-- So far, everything is for the free API. New rows have to say what they are for, so the defaults are dropped.
ALTER TABLE "approvals" ADD COLUMN "targets" "publish_target"[] DEFAULT '{free}' NOT NULL;--> statement-breakpoint
ALTER TABLE "approvals" ALTER COLUMN "targets" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "publish_to" "publish_target"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "remove_from" "publish_target"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "failed_targets" "publish_target"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "targets" "publish_target"[] DEFAULT '{free}' NOT NULL;--> statement-breakpoint
ALTER TABLE "resources" ALTER COLUMN "targets" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "live_targets" "publish_target"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "approved_targets" "publish_target"[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE "resources" SET "live_targets" = '{free}' WHERE "status" = 'published';--> statement-breakpoint
UPDATE "resources" SET "approved_targets" = '{free}' WHERE "approved_at" IS NOT NULL OR "status" = 'published';--> statement-breakpoint
-- Some of these can still be going on. They are compared as text, because the values can be from the same transaction.
UPDATE "jobs" SET "publish_to" = '{free}' WHERE "type"::text = 'publish';--> statement-breakpoint
UPDATE "jobs" SET "remove_from" = '{free}' WHERE "type"::text IN ('unpublish', 'delete');--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_live_targets_check" CHECK (("resources"."status" = 'published') = (cardinality("resources"."live_targets") > 0));--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_targets_check" CHECK (cardinality("resources"."targets") > 0);