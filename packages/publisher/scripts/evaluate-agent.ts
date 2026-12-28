/**
 * Checks whether an agent can publish a translation from raw USFM, with nothing but the MCP server to help it. Runs
 * Claude Code several times on a folder with a few short books, and checks what was published. It should work in at
 * least 4 of 5 runs.
 *
 * It needs the `claude` command, signed in. Each run uses your Claude plan or API credits.
 *
 * Settings (environment variables): the same as for e2e-mcp.ts, and
 *   RUNS   how often to run it (default 5)
 *   MODEL  which model to use (default: the one that Claude Code uses)
 */
import { spawn } from 'node:child_process';
import { cp, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
    connect,
    newId,
    readSettings,
    removeTranslation,
} from './mcp-client.js';

/** Short ones, because the agent has to write them all out. */
const BOOKS = {
    OBA: '31OBABSB.usfm',
    PHM: '58PHMBSB.usfm',
    '2JN': '642JNBSB.usfm',
    '3JN': '653JNBSB.usfm',
    JUD: '66JUDBSB.usfm',
};
const SOURCES = fileURLToPath(new URL('../../../bible/bsb/', import.meta.url));
const MAX_RUN_MS = 15 * 60_000;
const REQUIRED = 0.8;

const { url, token, group } = await readSettings();
const settings: Record<string, string | undefined> = process.env;
const runs = Number(settings.RUNS ?? '5');
const model = settings.MODEL;

const promptFor = (id: string) =>
    `Publish the translation in this folder to the Free Use Bible API with the publisher's tools, in the group "${group}", with the ID ${id}.
It's an excerpt of the Berean Standard Bible (BSB) in English, for a test. It's in the public domain. The website is https://berean.bible and the license is at https://berean.bible/licensing.htm.
Only these books are there, and that's fine. Don't change the text. I agree to publishing it, so don't ask me again. If it needs an approval, approve it if you can. You're done once it's live.`;

function runClaude(directory: string, config: string, id: string) {
    return new Promise<string>((resolve, reject) => {
        const child = spawn(
            'claude',
            [
                '-p',
                promptFor(id),
                '--mcp-config',
                config,
                '--strict-mcp-config',
                '--allowedTools',
                'mcp__publisher,Read,Glob',
                ...(model ? ['--model', model] : []),
            ],
            {
                cwd: directory,
                stdio: ['ignore', 'pipe', 'inherit'],
                timeout: MAX_RUN_MS,
            }
        );
        let output = '';
        child.stdout.on('data', (data: Buffer) => {
            output += data.toString();
        });
        child.on('error', reject);
        child.on('close', () => {
            resolve(output);
        });
    });
}

async function evaluate(run: number): Promise<boolean> {
    const id = newId();
    const directory = await mkdtemp(join(tmpdir(), 'publisher-evaluation-'));
    const secrets = await mkdtemp(join(tmpdir(), 'publisher-evaluation-'));
    const { call, close } = await connect(url, token);
    const start = Date.now();
    try {
        for (const [book, file] of Object.entries(BOOKS)) {
            await cp(join(SOURCES, file), join(directory, `${book}.usfm`));
        }
        // Outside of the folder that the agent works in, because it has the token.
        const config = join(secrets, 'mcp.json');
        await writeFile(
            config,
            JSON.stringify({
                mcpServers: {
                    publisher: {
                        type: 'http',
                        url,
                        headers: { Authorization: `Bearer ${token}` },
                    },
                },
            }),
            { mode: 0o600 }
        );
        const output = await runClaude(directory, config, id);

        const problems: string[] = [];
        const { status, liveRevisionId } = await call<{
            status: string;
            liveRevisionId: string | null;
        }>('get_resource', { id }).catch(() => ({
            status: 'missing',
            liveRevisionId: null,
        }));
        if (status !== 'published' || !liveRevisionId) {
            problems.push(`it is ${status}`);
        } else {
            const { content } = await call<{
                content: { books: { id: string }[] };
            }>('get_preview', { revisionId: liveRevisionId });
            const books = content.books.map((b) => b.id).sort();
            if (books.join() !== Object.keys(BOOKS).sort().join()) {
                problems.push(`it has the books ${books.join(', ')}`);
            }
            const chapter = await call('get_preview', {
                revisionId: liveRevisionId,
                path: 'JUD/1.json',
            });
            if (!JSON.stringify(chapter).includes('contend earnestly')) {
                problems.push('the text of Jude is not the same');
            }
        }
        const minutes = ((Date.now() - start) / 60_000).toFixed(1);
        console.log(
            problems.length === 0
                ? `PASS  run ${run}: ${id} (${minutes} min)`
                : `FAIL  run ${run}: ${problems.join(', ')} (${minutes} min)\n${output}`
        );
        if (status !== 'missing') {
            await removeTranslation(call, id);
        }
        return problems.length === 0;
    } catch (error) {
        console.log(`FAIL  run ${run} (${id}): ${String(error)}`);
        return false;
    } finally {
        await close();
        await rm(directory, { recursive: true });
        await rm(secrets, { recursive: true });
    }
}

const results = await Promise.all(
    Array.from({ length: runs }, (_, i) => evaluate(i + 1))
);
const passed = results.filter(Boolean).length;
console.log(`${passed} of ${runs} runs passed`);
if (passed < runs * REQUIRED) {
    process.exitCode = 1;
}
