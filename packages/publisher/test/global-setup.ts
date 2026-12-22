import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
    export interface ProvidedContext {
        adminDatabaseUrl: string;
        appDatabaseUrl: string;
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

/** Creates an empty database for this test run, and applies the migrations to it. */
export default async function setup(project: TestProject) {
    const name = `publisher_test_${randomBytes(6).toString('hex')}`;
    const password = 'publisher_app';
    const urlFor = (user?: string) => {
        const url = new URL(SERVER_URL);
        url.pathname = `/${name}`;
        if (user) {
            url.username = user;
            url.password = password;
        }
        return url.href;
    };

    const server = postgres(SERVER_URL, { onnotice: () => undefined });
    await server.unsafe(`CREATE DATABASE ${name}`);

    const database = postgres(urlFor(), { max: 1, onnotice: () => undefined });
    await database.unsafe(SUPABASE_SQL);
    await migrate(drizzle({ client: database }), {
        migrationsFolder: './migrations',
    });
    await database.unsafe(
        `ALTER ROLE publisher_app LOGIN PASSWORD '${password}'`
    );
    await database.end();

    project.provide('adminDatabaseUrl', urlFor());
    project.provide('appDatabaseUrl', urlFor('publisher_app'));

    return async () => {
        await server.unsafe(`DROP DATABASE ${name} WITH (FORCE)`);
        await server.end();
    };
}
