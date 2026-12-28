CREATE TYPE "public"."review_reason" AS ENUM('first', 'edited', 'conflict', 'license', 'removed', 'many_changes', 'warnings', 'approval', 'publish_failed');--> statement-breakpoint
CREATE TYPE "public"."update_mode" AS ENUM('off', 'review', 'publish');--> statement-breakpoint
CREATE TYPE "public"."upstream_provider" AS ENUM('bsb', 'ebible', 'fetch-bible');--> statement-breakpoint
CREATE TYPE "public"."upstream_state" AS ENUM('idle', 'importing', 'waiting', 'publishing', 'failed');--> statement-breakpoint
CREATE TABLE "resource_upstreams" (
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"provider" "upstream_provider" NOT NULL,
	"source_id" text NOT NULL,
	"mode" "update_mode" NOT NULL,
	"user_id" uuid NOT NULL,
	"state" "upstream_state" DEFAULT 'idle' NOT NULL,
	"error" text,
	"seen_fingerprint" text,
	"base" jsonb,
	"base_revision_id" uuid,
	"pending" jsonb,
	"pending_revision_id" uuid,
	"pending_from" uuid,
	"reasons" "review_reason"[] DEFAULT '{}' NOT NULL,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_upstreams_kind_resource_id_pk" PRIMARY KEY("kind","resource_id")
);
--> statement-breakpoint
ALTER TABLE "resource_upstreams" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "upstream_providers" (
	"provider" "upstream_provider" PRIMARY KEY NOT NULL,
	"refreshed_at" timestamp with time zone,
	"error" text,
	"new_group_id" uuid,
	"new_user_id" uuid,
	"new_since" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "upstream_providers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "upstream_translations" (
	"provider" "upstream_provider" NOT NULL,
	"source_id" text NOT NULL,
	"translation_id" text NOT NULL,
	"name" text NOT NULL,
	"language" text NOT NULL,
	"website" text NOT NULL,
	"fingerprint" text NOT NULL,
	"details" jsonb NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"gone_at" timestamp with time zone,
	CONSTRAINT "upstream_translations_provider_source_id_pk" PRIMARY KEY("provider","source_id")
);
--> statement-breakpoint
ALTER TABLE "upstream_translations" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "resource_upstreams" ADD CONSTRAINT "resource_upstreams_user_id_profiles_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_upstreams" ADD CONSTRAINT "resource_upstreams_base_revision_id_revisions_id_fk" FOREIGN KEY ("base_revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_upstreams" ADD CONSTRAINT "resource_upstreams_pending_revision_id_revisions_id_fk" FOREIGN KEY ("pending_revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_upstreams" ADD CONSTRAINT "resource_upstreams_pending_from_revisions_id_fk" FOREIGN KEY ("pending_from") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_upstreams" ADD CONSTRAINT "resource_upstreams_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
ALTER TABLE "upstream_providers" ADD CONSTRAINT "upstream_providers_new_group_id_groups_id_fk" FOREIGN KEY ("new_group_id") REFERENCES "public"."groups"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upstream_providers" ADD CONSTRAINT "upstream_providers_new_user_id_profiles_user_id_fk" FOREIGN KEY ("new_user_id") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "resource_upstreams_source_idx" ON "resource_upstreams" USING btree ("provider","source_id");--> statement-breakpoint
CREATE INDEX "resource_upstreams_state_idx" ON "resource_upstreams" USING btree ("state");--> statement-breakpoint
CREATE INDEX "upstream_translations_translation_id_idx" ON "upstream_translations" USING btree ("translation_id");--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "resource_upstreams" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "upstream_providers" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "upstream_translations" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON upstream_providers, upstream_translations TO publisher_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON resource_upstreams TO publisher_app;
