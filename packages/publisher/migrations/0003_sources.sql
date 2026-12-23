CREATE TYPE "public"."import_state" AS ENUM('pending', 'ready', 'failed');--> statement-breakpoint
CREATE TYPE "public"."job_state" AS ENUM('queued', 'running', 'succeeded', 'failed');--> statement-breakpoint
CREATE TYPE "public"."job_type" AS ENUM('import');--> statement-breakpoint
CREATE TYPE "public"."revision_state" AS ENUM('open', 'queued', 'processing', 'ready', 'failed', 'published', 'superseded', 'purged');--> statement-breakpoint
CREATE TYPE "public"."source_format" AS ENUM('usfm', 'usx', 'codex', 'mixed');--> statement-breakpoint
CREATE TYPE "public"."sources_visibility" AS ENUM('group', 'public');--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "job_type" NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"revision_id" uuid NOT NULL,
	"state" "job_state" DEFAULT 'queued' NOT NULL,
	"steps_done" integer DEFAULT 0 NOT NULL,
	"steps_total" integer,
	"error" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "revision_files" (
	"revision_id" uuid NOT NULL,
	"path" text NOT NULL,
	"upload_key" text,
	"sha256" text,
	"size" bigint NOT NULL,
	CONSTRAINT "revision_files_revision_id_path_pk" PRIMARY KEY("revision_id","path"),
	CONSTRAINT "revision_files_one_source" CHECK (num_nonnulls("revision_files"."upload_key", "revision_files"."sha256") = 1)
);
--> statement-breakpoint
ALTER TABLE "revision_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "revisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"number" integer NOT NULL,
	"from_version" integer,
	"message" text DEFAULT '' NOT NULL,
	"state" "revision_state" DEFAULT 'open' NOT NULL,
	"content_sha256" text,
	"unchanged" boolean DEFAULT false NOT NULL,
	"report" jsonb,
	"parsed_books" jsonb,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "revisions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "source_blobs" (
	"sha256" text PRIMARY KEY NOT NULL,
	"size" bigint NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stored_at" timestamp with time zone,
	"deleting_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "source_blobs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "source_version_files" (
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"number" integer NOT NULL,
	"path" text NOT NULL,
	"sha256" text NOT NULL,
	"size" bigint NOT NULL,
	CONSTRAINT "source_version_files_kind_resource_id_number_path_pk" PRIMARY KEY("kind","resource_id","number","path")
);
--> statement-breakpoint
ALTER TABLE "source_version_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "source_versions" (
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"number" integer NOT NULL,
	"revision_id" uuid NOT NULL,
	"created_by" uuid NOT NULL,
	"from_version" integer,
	"message" text NOT NULL,
	"import_state" "import_state" DEFAULT 'pending' NOT NULL,
	"source_format" "source_format",
	"processor_version" text,
	"content_sha256" text,
	"file_count" integer NOT NULL,
	"total_bytes" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"purged_at" timestamp with time zone,
	"purged_by" uuid,
	"purge_reason" text,
	CONSTRAINT "source_versions_kind_resource_id_number_pk" PRIMARY KEY("kind","resource_id","number"),
	CONSTRAINT "source_versions_revision_id_unique" UNIQUE("revision_id")
);
--> statement-breakpoint
ALTER TABLE "source_versions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "sources_visibility" "sources_visibility" DEFAULT 'group' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_created_by_profiles_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "revision_files" ADD CONSTRAINT "revision_files_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revision_files" ADD CONSTRAINT "revision_files_sha256_source_blobs_sha256_fk" FOREIGN KEY ("sha256") REFERENCES "public"."source_blobs"("sha256") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_created_by_profiles_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "revisions" ADD CONSTRAINT "revisions_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "source_version_files" ADD CONSTRAINT "source_version_files_sha256_source_blobs_sha256_fk" FOREIGN KEY ("sha256") REFERENCES "public"."source_blobs"("sha256") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "source_version_files" ADD CONSTRAINT "source_version_files_kind_resource_id_number_source_versions_kind_resource_id_number_fk" FOREIGN KEY ("kind","resource_id","number") REFERENCES "public"."source_versions"("kind","resource_id","number") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "source_versions" ADD CONSTRAINT "source_versions_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_active_idx" ON "jobs" USING btree ("kind","resource_id") WHERE "jobs"."state" in ('queued', 'running');--> statement-breakpoint
CREATE INDEX "revision_files_sha256_idx" ON "revision_files" USING btree ("sha256");--> statement-breakpoint
CREATE UNIQUE INDEX "revisions_number_idx" ON "revisions" USING btree ("kind","resource_id","number");--> statement-breakpoint
CREATE INDEX "source_version_files_sha256_idx" ON "source_version_files" USING btree ("sha256");--> statement-breakpoint
ALTER TABLE "resources" ADD CONSTRAINT "resources_live_revision_id_revisions_id_fk" FOREIGN KEY ("live_revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "jobs" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "revision_files" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "revisions" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "source_blobs" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "source_version_files" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "source_versions" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);