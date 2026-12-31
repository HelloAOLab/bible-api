ALTER TYPE "public"."job_type" ADD VALUE 'refresh';--> statement-breakpoint
ALTER TABLE "publications" ADD COLUMN "links_sha256" text;--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "author_index" jsonb;