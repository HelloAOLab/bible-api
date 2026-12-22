-- The role that the Worker connects as. It can't log in until someone sets a password (see README.md),
-- so that no password is ever committed.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'publisher_app') THEN
        CREATE ROLE publisher_app NOLOGIN;
    END IF;
END
$$;
