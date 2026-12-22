CREATE TYPE "public"."approval_state" AS ENUM('pending', 'approved', 'rejected', 'withdrawn');--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'publish';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'unpublish';--> statement-breakpoint
ALTER TYPE "public"."job_type" ADD VALUE 'delete';--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"revision_id" uuid NOT NULL,
	"state" "approval_state" DEFAULT 'pending' NOT NULL,
	"requested_by" uuid NOT NULL,
	"requested_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason" text
);
--> statement-breakpoint
ALTER TABLE "approvals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "destinations" (
	"url" text PRIMARY KEY NOT NULL,
	"requested" bigint DEFAULT 0 NOT NULL,
	"built" bigint DEFAULT 0 NOT NULL,
	"empty_files" json DEFAULT '{}'::json NOT NULL,
	"lease_holder" uuid,
	"lease_expires_at" timestamp with time zone,
	"built_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "destinations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "pending_deletes" (
	"destination" text NOT NULL,
	"path" text NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"request" bigint NOT NULL,
	CONSTRAINT "pending_deletes_destination_path_pk" PRIMARY KEY("destination","path")
);
--> statement-breakpoint
ALTER TABLE "pending_deletes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "publications" (
	"destination" text NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"revision_id" uuid,
	"sha256" text NOT NULL,
	"generator_version" text NOT NULL,
	"files" json NOT NULL,
	"merged" json NOT NULL,
	"changing_job_id" uuid,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "publications_destination_kind_resource_id_pk" PRIMARY KEY("destination","kind","resource_id")
);
--> statement-breakpoint
ALTER TABLE "publications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "jobs" ALTER COLUMN "revision_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "resources" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_requested_by_profiles_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_profiles_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "pending_deletes" ADD CONSTRAINT "pending_deletes_destination_destinations_url_fk" FOREIGN KEY ("destination") REFERENCES "public"."destinations"("url") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_destination_destinations_url_fk" FOREIGN KEY ("destination") REFERENCES "public"."destinations"("url") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publications" ADD CONSTRAINT "publications_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE UNIQUE INDEX "approvals_pending_idx" ON "approvals" USING btree ("kind","resource_id") WHERE "approvals"."state" = 'pending';--> statement-breakpoint
CREATE INDEX "pending_deletes_resource_idx" ON "pending_deletes" USING btree ("kind","resource_id");--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "approvals" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "destinations" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "pending_deletes" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "publications" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);