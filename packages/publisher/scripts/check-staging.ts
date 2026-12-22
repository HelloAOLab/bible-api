/**
 * Checks a deployed publisher against the acceptance criteria that can't be checked locally:
 * /healthz, the latency of the common reads, and that Supabase's Data API returns nothing.
 *
 * Settings (environment variables):
 *   PUBLISHER_URL    the publisher, such as https://fubapi-publisher-staging.<subdomain>.workers.dev
 *   PUBLISHER_TOKEN  a personal access token with the read scope
 *   REQUESTS         how many requests to time, split over the routes (default 1000, which takes 2 minutes)
 *   SUPABASE_PROJECT_URL, SUPABASE_ANON_KEY, SUPABASE_USER_JWT  for the Data API check, which is skipped without them
 */
import { setTimeout } from 'node:timers/promises';

// The generated types say that these are set, but only to the Worker.
const settings: Record<string, string | undefined> = process.env;
const { PUBLISHER_URL, PUBLISHER_TOKEN, REQUESTS = '1000' } = settings;
const { SUPABASE_PROJECT_URL, SUPABASE_ANON_KEY, SUPABASE_USER_JWT } = settings;
if (!PUBLISHER_URL || !PUBLISHER_TOKEN) {
    throw new Error('PUBLISHER_URL and PUBLISHER_TOKEN are required');
}

/** Users can make 600 reads per minute, so stay just below that. */
const INTERVAL_MS = 105;
const MAX_P95_MS = 300;
const TABLES = [
    'api_tokens',
    'approvals',
    'audit_log',
    'destinations',
    'group_invites',
    'group_members',
    'groups',
    'jobs',
    'pending_deletes',
    'profiles',
    'publications',
    'resources',
    'revision_files',
    'revisions',
    'source_blobs',
    'source_version_files',
    'source_versions',
];

function report(passed: boolean, message: string) {
    console.log(`${passed ? 'PASS' : 'FAIL'}  ${message}`);
    if (!passed) {
        process.exitCode = 1;
    }
}

const health = await fetch(`${PUBLISHER_URL}/healthz`);
report(health.ok, `/healthz: ${await health.text()}`);

async function time(path: string): Promise<number> {
    const start = performance.now();
    const response = await fetch(`${PUBLISHER_URL ?? ''}${path}`, {
        headers: { Authorization: `Bearer ${PUBLISHER_TOKEN ?? ''}` },
    });
    await response.arrayBuffer();
    if (!response.ok) {
        throw new Error(`${path} responded with ${response.status}`);
    }
    return performance.now() - start;
}

const PATHS = ['/v1/me', '/v1/resources'];
const requests = PATHS.map((): Promise<number>[] => []);
for (let i = 0; i < Number(REQUESTS); i++) {
    const route = i % PATHS.length;
    requests[route]?.push(time(PATHS[route] ?? ''));
    await setTimeout(INTERVAL_MS);
}
for (const [route, path] of PATHS.entries()) {
    const times = (await Promise.all(requests[route] ?? [])).sort(
        (a, b) => a - b
    );
    const p95 = times[Math.ceil(times.length * 0.95) - 1] ?? Infinity;
    report(
        p95 < MAX_P95_MS,
        `${path}: p95 ${p95.toFixed(0)} ms over ${times.length} requests`
    );
}

if (SUPABASE_PROJECT_URL && SUPABASE_ANON_KEY && SUPABASE_USER_JWT) {
    const credentials = {
        'anon key': SUPABASE_ANON_KEY,
        'user token': SUPABASE_USER_JWT,
    };
    for (const [name, token] of Object.entries(credentials)) {
        for (const table of TABLES) {
            const response = await fetch(
                `${SUPABASE_PROJECT_URL}/rest/v1/${table}?limit=1`,
                {
                    headers: {
                        apikey: SUPABASE_ANON_KEY,
                        Authorization: `Bearer ${token}`,
                    },
                }
            );
            const text = await response.text();
            report(
                response.ok && text.trim() === '[]',
                `Data API, ${table} with the ${name}: ${response.status} ${text}`
            );
        }
    }
} else {
    console.log('SKIP  Data API: SUPABASE_* is not set');
}
