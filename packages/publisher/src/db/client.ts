import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';

export type Database = PostgresJsDatabase;
export type Transaction = Parameters<Parameters<Database['transaction']>[0]>[0];

/**
 * Connects to the database. Workers can't share connections between requests, so every request makes its own.
 * Hyperdrive keeps the real connections open, which makes this cheap. The runtime closes them when the request ends.
 */
export function connect(
    connectionString: string
): Database & { $client: postgres.Sql } {
    const client = postgres(connectionString, {
        max: 5,
        // Saves a query per connection. Drizzle converts the array columns itself.
        fetch_types: false,
    });
    return drizzle({ client });
}

/** Whether the error was caused by a unique constraint. */
export function isUniqueViolation(error: unknown): boolean {
    for (let e = error; e instanceof Error; e = e.cause) {
        if ('code' in e && e.code === '23505') {
            return true;
        }
    }
    return false;
}
