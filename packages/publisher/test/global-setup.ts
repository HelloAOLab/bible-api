import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
    export interface ProvidedContext {
        adminDatabaseUrl: string;
        appDatabaseUrl: string;
        /** Empty, for testing that the sources can be restored. */
        restoredDatabaseUrl: string;
    }
}

const SERVER_URL =
    process.env.TEST_DATABASE_URL ??
    'postgres://postgres:postgres@127.0.0.1:5432/postgres';

/** The parts of a new Supabase project that the migrations and tests rely on. */
const SUPABASE_SQL = `
    DO $$ BEGIN CREATE ROLE anon NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
    DO $$ BEGIN CREATE ROLE authenticated NOLOGIN; EXCEPTION WHEN duplicate_object OR unique_violation THEN NULL; END $$;
    GRANT USAGE ON SCHEMA public TO anon, authenticated;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
    CREATE SCHEMA auth;
    CREATE TABLE auth.users (
        id uuid PRIMARY KEY,
        email varchar(255),
        email_confirmed_at timestamptz
    );
`;

const APP_PASSWORD = 'publisher_app';

/** Creates a database like the one of a new Supabase project, and applies the migrations to it. */
async function createDatabase(server: postgres.Sql, name: string) {
    await server.unsafe(`CREATE DATABASE ${name}`);
    const url = new URL(SERVER_URL);
    url.pathname = `/${name}`;

    const database = postgres(url.href, { max: 1, onnotice: () => undefined });
    await database.unsafe(SUPABASE_SQL);
    await migrate(drizzle({ client: database }), {
        migrationsFolder: './migrations',
    });
    await database.end();
    return url;
}

export default async function setup(project: TestProject) {
    const name = `publisher_test_${randomBytes(6).toString('hex')}`;
    const restoredName = `${name}_restored`;
    const server = postgres(SERVER_URL, { onnotice: () => undefined });

    const url = await createDatabase(server, name);
    const restoredUrl = await createDatabase(server, restoredName);
    // Roles belong to the whole server, and another run may be changing this one too.
    await server.begin(async (tx) => {
        await tx`select pg_advisory_xact_lock(7301)`;
        await tx.unsafe(
            `ALTER ROLE publisher_app LOGIN PASSWORD '${APP_PASSWORD}'`
        );
    });
    const appUrl = new URL(url);
    appUrl.username = 'publisher_app';
    appUrl.password = APP_PASSWORD;

    project.provide('adminDatabaseUrl', url.href);
    project.provide('restoredDatabaseUrl', restoredUrl.href);
    project.provide('appDatabaseUrl', appUrl.href);

    return async () => {
        await server.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);
        await server.unsafe(`DROP DATABASE ${restoredName} WITH (FORCE)`);
        await server.end();
    };
}
