GRANT SELECT, INSERT, UPDATE ON revisions, source_versions, jobs TO publisher_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON revision_files, source_blobs TO publisher_app;--> statement-breakpoint
-- The files of a version never change. They can only be removed, by a purge.
GRANT SELECT, INSERT, DELETE ON source_version_files TO publisher_app;
