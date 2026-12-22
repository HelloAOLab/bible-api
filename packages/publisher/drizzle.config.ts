import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    dialect: 'postgresql',
    schema: './src/db/schema.ts',
    out: process.env.DRIZZLE_OUT ?? './migrations',
    // Connect as the `postgres` user of the Supabase project, not as the Worker's role.
    dbCredentials: { url: process.env.DATABASE_URL ?? '' },
});
