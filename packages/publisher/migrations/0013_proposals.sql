CREATE TYPE "public"."proposal_state" AS ENUM('open', 'submitted', 'accepted', 'rejected', 'withdrawn', 'expired');--> statement-breakpoint
CREATE TABLE "proposal_files" (
	"proposal_id" uuid NOT NULL,
	"path" text NOT NULL,
	"upload_key" text NOT NULL,
	"size" bigint NOT NULL,
	CONSTRAINT "proposal_files_proposal_id_path_pk" PRIMARY KEY("proposal_id","path")
);
--> statement-breakpoint
ALTER TABLE "proposal_files" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "resource_kind" NOT NULL,
	"resource_id" text NOT NULL,
	"state" "proposal_state" DEFAULT 'open' NOT NULL,
	"message" text NOT NULL,
	"summary" jsonb,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_at" timestamp with time zone,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	"reason" text,
	"revision_id" uuid,
	CONSTRAINT "proposals_revision_id_unique" UNIQUE("revision_id"),
	CONSTRAINT "proposals_accepted_check" CHECK (("proposals"."state" = 'accepted') = ("proposals"."revision_id" is not null))
);
--> statement-breakpoint
ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "proposal_files" ADD CONSTRAINT "proposal_files_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_created_by_profiles_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_decided_by_profiles_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("user_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_revision_id_revisions_id_fk" FOREIGN KEY ("revision_id") REFERENCES "public"."revisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_kind_resource_id_resources_kind_id_fk" FOREIGN KEY ("kind","resource_id") REFERENCES "public"."resources"("kind","id") ON DELETE no action ON UPDATE cascade;--> statement-breakpoint
CREATE INDEX "proposals_resource_idx" ON "proposals" USING btree ("kind","resource_id");--> statement-breakpoint
CREATE INDEX "proposals_created_by_idx" ON "proposals" USING btree ("created_by");--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "proposal_files" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "publisher_app_all" ON "proposals" AS PERMISSIVE FOR ALL TO "publisher_app" USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON proposals TO publisher_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON proposal_files TO publisher_app;
