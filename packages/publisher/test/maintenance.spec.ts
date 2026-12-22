import { env } from 'cloudflare:workers';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { beforeAll, expect, it } from 'vitest';
import wranglerConfig from '../wrangler.jsonc?raw';
import { connect } from '../src/db/client.js';
import { profiles } from '../src/db/schema.js';
import { UserIdSchema } from '../src/ids.js';
import {
    EXPORTED_TABLES,
    exportSources,
    type ExportManifest,
} from '../src/maintenance/export.js';
import { restoreSources } from '../src/maintenance/restore.js';
import { runSchedule, SCHEDULES } from '../src/maintenance/scheduled.js';
import { SourceRepository } from '../src/storage/source-repository.js';
import type { Sha256 } from '../src/ids.js';
import {
    api,
    client,
    createUser,
    useFakeServices,
} from './helpers/publisher.js';
import {
    bsbFiles,
    createTranslation,
    encode,
    expectOk,
    importFiles,
    metadataFile,
    sha256,
    usfm,
} from './helpers/sources.js';

useFakeServices();

it('runs everything that wrangler.jsonc schedules', async () => {
    const crons = /"crons": \[([^\]]*)\]/.exec(wranglerConfig)?.[1] ?? '';
    expect(
        [...crons.matchAll(/"([^"]+)"/g)].map((match) => match[1]).sort()
    ).toEqual(Object.keys(SCHEDULES).sort());
    for (const cron of Object.keys(SCHEDULES)) {
        await runSchedule(cron, env);
    }
    await expect(runSchedule('0 0 * * *', env)).rejects.toThrow();
});

const restored = postgres(env.TEST_RESTORED_DB.connectionString, {
    fetch_types: false,
});

beforeAll(async () => {
    // The Worker's role can't be used in this database, because it doesn't have to.
    await restored`select 1`;
});

/** The export has times in milliseconds. PostgreSQL has microseconds. */
function toMilliseconds(row: postgres.Row): object {
    const time = (value: unknown) =>
        typeof value === 'string' ? new Date(value).getTime() : value;
    return {
        ...row,
        created_at: time(row.created_at),
        purged_at: time(row.purged_at),
    };
}

it(
    'can restore the repository from an export',
    { timeout: 60_000 },
    async () => {
        const translation = await createTranslation();
        const { id, path } = translation;
        await importFiles(translation, bsbFiles(id));
        await importFiles(
            translation,
            {
                '01GENBSB.usfm': usfm('GEN'),
                'notes/"quotes" é.txt': encode(id),
            },
            { fromVersion: 1, message: 'Line 1\nLine 2' }
        );
        const failing = await createTranslation();
        await importFiles(failing, {
            'metadata.json': metadataFile(crypto.randomUUID()),
        });
        const purged = await createTranslation();
        await importFiles(purged, {
            'metadata.json': metadataFile(purged.id),
            'GEN.usfm': usfm('GEN'),
        });
        await expectOk(
            api(
                await createUser({ admin: true }),
                'POST',
                `${purged.path}/sources/1/purge`,
                { reason: 'Test' }
            )
        );
        await expectOk(
            api(translation.editor, 'PATCH', path, {
                sourcesVisibility: 'public',
            })
        );

        // Enough to need several pages.
        const large = await createTranslation();
        await importFiles(large, {
            'metadata.json': metadataFile(large.id),
            'GEN.usfm': usfm('GEN'),
        });
        await client`
        insert into source_version_files (kind, resource_id, number, path, sha256, size)
        select kind, resource_id, number, 'copies/' || i, sha256, size
        from source_version_files, generate_series(1, 12000) i
        where resource_id = ${large.id} and path = 'GEN.usfm'`;

        const manifest = await exportSources(
            connect(env.HYPERDRIVE.connectionString),
            env.SOURCES_BUCKET,
            new Date('2030-01-02T03:04:05Z')
        );
        const read = async (name: string) => {
            const object = await env.SOURCES_BUCKET.get(
                `exports/2030-01-02/${name}`
            );
            if (!object) {
                throw new Error(`There is no ${name}`);
            }
            return object;
        };
        const saved = await (
            await read('manifest.json')
        ).json<ExportManifest>();
        expect(saved).toEqual(manifest);

        const owner = UserIdSchema.parse(crypto.randomUUID());
        await restored`insert into auth.users (id) values (${owner})`;
        const database = drizzle({ client: restored });
        const readFile = async (name: string) =>
            (await read(name)).body as ReadableStream<Uint8Array>;
        await expect(
            restoreSources(database, readFile, owner, saved)
        ).rejects.toThrow('sign in');
        await database.insert(profiles).values({ userId: owner });
        const wrong = {
            ...saved,
            counts: { ...saved.counts, source_version_files: 1 },
        };
        await expect(
            restoreSources(database, readFile, owner, wrong)
        ).rejects.toThrow('Expected 1 rows');
        const counts = await restoreSources(database, readFile, owner, saved);

        // The manifest was counted while writing, so compare the rows as well.
        expect(counts).toEqual(manifest.counts);
        for (const table of EXPORTED_TABLES) {
            const [row] = await restored<{ count: number }[]>`
            select count(*)::int as count from ${restored(table)}`;
            expect(row?.count, table).toBe(manifest.counts[table]);
        }
        for (const resource of [translation, failing, purged]) {
            for (const table of ['source_versions', 'source_version_files']) {
                const query = (sql: postgres.Sql) => sql`
                select * from ${sql(table)} t where resource_id = ${resource.id}
                order by t::text`;
                const rows = await query(restored);
                expect(rows.map(toMilliseconds), table).toEqual(
                    (await query(client)).map(toMilliseconds)
                );
            }
        }
        const [visibility] = await restored`
        select sources_visibility, status from resources where id = ${id}`;
        expect(visibility).toEqual({
            sources_visibility: 'public',
            status: 'draft',
        });

        // The database and the bucket still fit together.
        const sample = await restored<{ sha256: Sha256; size: string }[]>`
        select f.sha256, f.size from source_version_files f
        where resource_id = ${id} order by random() limit 100`;
        expect(sample).toHaveLength(100);
        for (const file of sample) {
            const blob = await env.SOURCES_BUCKET.get(
                SourceRepository.blobKey(file.sha256)
            );
            const bytes = new Uint8Array(
                (await blob?.arrayBuffer()) ?? new ArrayBuffer()
            );
            expect(await sha256(bytes)).toBe(file.sha256);
            expect(bytes.byteLength).toBe(Number(file.size));
        }

        await expect(
            restoreSources(database, readFile, owner, saved)
        ).rejects.toThrow('already has');
    }
);
