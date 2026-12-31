ALTER TYPE "public"."source_format" ADD VALUE 'csv';--> statement-breakpoint
ALTER TYPE "public"."source_format" ADD VALUE 'tyndale';--> statement-breakpoint
ALTER TYPE "public"."source_format" ADD VALUE 'sword';--> statement-breakpoint
ALTER TABLE "revisions" ADD COLUMN "parsed_profiles" text;