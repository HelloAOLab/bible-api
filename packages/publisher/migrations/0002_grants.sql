GRANT USAGE ON SCHEMA public TO publisher_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON profiles, groups, api_tokens, resources TO publisher_app;--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON group_members, group_invites TO publisher_app;--> statement-breakpoint
-- The audit log can only be appended to.
GRANT SELECT, INSERT ON audit_log TO publisher_app;--> statement-breakpoint
GRANT USAGE ON SEQUENCE audit_log_id_seq TO publisher_app;--> statement-breakpoint

-- Supabase's Data API only serves the schemas that it is configured to, so nothing in this schema can be called through it.
CREATE SCHEMA publisher_private;--> statement-breakpoint
REVOKE ALL ON SCHEMA publisher_private FROM PUBLIC;--> statement-breakpoint
GRANT USAGE ON SCHEMA publisher_private TO publisher_app;--> statement-breakpoint

-- The Worker needs people's email addresses, but not the rest of auth.users.
CREATE FUNCTION publisher_private.user_emails(user_ids uuid[])
RETURNS TABLE (user_id uuid, email text, verified boolean)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT u.id, lower(u.email::text), u.email_confirmed_at IS NOT NULL
    FROM auth.users u
    WHERE u.id = ANY (user_ids)
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION publisher_private.user_emails(uuid[]) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION publisher_private.user_emails(uuid[]) TO publisher_app;
