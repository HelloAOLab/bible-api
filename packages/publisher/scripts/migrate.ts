/**
 * Applies the migrations that the database doesn't have yet. It does the same as `drizzle-kit migrate`,
 * which doesn't say what went wrong. Never prints the connection string.
 *
 * Usage: DATABASE_URL=<the connection string of the project's postgres user> pnpm db:migrate
 */
import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const url = process.env.DATABASE_URL;
if (!url) {
    console.error('DATABASE_URL is not set');
    process.exit(1);
}

/** What happens when a computer without IPv6 uses Supabase's direct connection. */
const NO_ROUTE = ['ENETUNREACH', 'EHOSTUNREACH', 'ENOTFOUND', 'EAI_AGAIN'];

try {
    const sql = postgres(url, { max: 1, connect_timeout: 30, onnotice() {} });
    try {
        await migrate(drizzle({ client: sql }), {
            migrationsFolder: fileURLToPath(
                new URL('../migrations', import.meta.url)
            ),
        });
    } finally {
        await sql.end();
    }
    console.log('The database has all migrations.');
} catch (error) {
    // Drizzle's errors have the statement, and the reason is in their cause.
    for (let e = error; e instanceof Error; e = e.cause) {
        const { code } = e as { code?: unknown };
        console.error(
            typeof code === 'string' ? `${code}: ${e.message}` : e.message
        );
        if (typeof code === 'string' && NO_ROUTE.includes(code)) {
            console.error(
                "Supabase's direct connection needs IPv6, which GitHub Actions doesn't have. Use the connection string of the session pooler instead (port 5432)."
            );
        }
    }
    process.exitCode = 1;
}
