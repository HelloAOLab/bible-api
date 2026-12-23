/**
 * Rebuilds the records of all source versions from an export, in a new database.
 * The README says when and how to use it.
 *
 * Usage: DATABASE_URL=<the connection string of the project's postgres user> pnpm db:restore-sources <folder> <email>
 * The folder has the files of one export. The email is that of the user who gets the restored group.
 */
import { createReadStream } from 'node:fs';
import { access, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { UserIdSchema } from '../src/ids.js';
import type { ExportManifest } from '../src/maintenance/export.js';
import { RESTORED_GROUP, restoreSources } from '../src/maintenance/restore.js';

const [folder, address] = process.argv.slice(2);
const email = address?.toLowerCase();
const url = process.env.DATABASE_URL;
if (!folder || !email || !url) {
    console.error(
        'Usage: DATABASE_URL=<url> pnpm db:restore-sources <folder> <email>'
    );
    process.exit(1);
}

// It's written last, so an export without it is not complete.
const manifest = JSON.parse(
    await readFile(join(folder, 'manifest.json'), 'utf-8')
) as ExportManifest;
for (const table of Object.keys(manifest.counts)) {
    await access(join(folder, `${table}.jsonl.gz`));
}

const sql = postgres(url, { max: 1 });
try {
    const [user] = await sql<{ id: string }[]>`
        select id from auth.users
        where lower(email) = ${email} and email_confirmed_at is not null`;
    if (!user) {
        throw new Error(`There is no user with the verified email ${email}`);
    }
    const counts = await restoreSources(
        drizzle({ client: sql }),
        (name) =>
            Promise.resolve(
                Readable.toWeb(
                    createReadStream(join(folder, name))
                ) as ReadableStream<Uint8Array>
            ),
        UserIdSchema.parse(user.id),
        manifest
    );
    console.table(counts);
    console.log(
        `Restored the export of ${manifest.exportedAt} into the group ${RESTORED_GROUP}.`
    );
} finally {
    await sql.end();
}
