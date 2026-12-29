import {
    generateApiForDataset,
    generateFilesForApi,
} from '@helloao/tools/generation/api.js';
import {
    buildAuthorTexts,
    type AuthorSourceDirectory,
} from '@helloao/tools/generation/texts.js';
import { getEnglishName, getNativeName } from 'all-iso-language-codes';
import { env } from 'cloudflare:workers';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it } from 'vitest';
import type { z } from 'zod';
import type {
    BookDiffSchema,
    PreviewLinkSchema,
    ProposalDetailsSchema,
    ProposalSchema,
    RevisionDiffSchema,
    ResourceTargetSchema,
} from '../src/api-schemas.js';
import { publications, resources, revisions } from '../src/db/schema.js';
import type { RevisionId } from '../src/ids.js';
import { parseTextPath } from '../src/imports/text-paths.js';
import { PUBLISH_OPTIONS } from '../src/publishing/destination.js';
import { diffParagraphs } from '../src/services/text-diff.js';
import {
    authorFile,
    createAuthor,
    newAuthorId,
    textFiles,
    waitForRefresh,
} from './helpers/authors.js';
import {
    api,
    bucket,
    createUser,
    db,
    privateBucket,
    send,
    useFakeServices,
} from './helpers/publisher.js';
import { finishJob, publish, publishFiles } from './helpers/publishing.js';
import {
    encode,
    expectOk,
    importFiles,
    importRevision,
    newRevision,
    putFiles,
    type Files,
    type JobBody,
} from './helpers/sources.js';

useFakeServices();
afterEach(() => {
    bucket.intercept = () => null;
});

const mp3 = (size = 200) => {
    const bytes = crypto.getRandomValues(new Uint8Array(size));
    bytes.set(encode('ID3'));
    return bytes;
};
const json = (value: unknown) => encode(JSON.stringify(value));
const read = (path: string, from = bucket) =>
    from.json(path) as Record<string, unknown>;
const folderOf = (id: string) => `/api/t/${id}/`;
/** Different in every test, because the parsed files are shared. */
const unique = (text: string) => `${text} ${crypto.randomUUID()}`;

const codesOf = (issues: { code: string }[] = []) => issues.map((i) => i.code);

describe('the paths of texts', () => {
    it('say what a file is', () => {
        expect(parseTextPath('on-prayer/text.json')).toEqual({
            type: 'metadata',
            textId: 'on-prayer',
        });
        expect(parseTextPath('on_prayer/12.txt')).toEqual({
            type: 'part',
            textId: 'on_prayer',
            part: 12,
        });
        expect(parseTextPath('a/1.original.mp3')).toEqual({
            type: 'recording',
            textId: 'a',
            part: 1,
            audio: 'original',
        });
        expect(parseTextPath('a/1.original.timings.json')).toEqual({
            type: 'timings',
            textId: 'a',
            part: 1,
            audio: 'original',
        });
    });

    it.each([
        'author.json',
        '1.txt',
        'A/1.txt',
        'a/0.txt',
        'a/01.txt',
        'a/10000.txt',
        'a/1.x.txt',
        'a/1.mp3',
        'a/1.A.mp3',
        'a/b/1.txt',
        'a/1.timings.json',
        'a/notes.txt',
    ])('do not accept %s', (path) => {
        expect(parseTextPath(path)).toBeNull();
    });
});

describe('checking an author', () => {
    it('reports the texts like the books of a translation', async () => {
        const author = await createAuthor();
        const { revision } = await importFiles(author, {
            ...authorFile('A. Uthor'),
            ...textFiles('sermon', [unique('One\n\nTwo'), unique('Three')]),
        });
        expect(revision.state).toBe('ready');
        expect(revision.report).toMatchObject({
            books: [
                {
                    id: 'sermon',
                    name: 'About sermon',
                    path: 'sermon/text.json',
                    chapters: 2,
                    verses: 3,
                },
            ],
            chapterCount: 2,
            verseCount: 3,
            errors: [],
            warnings: [],
        });
    });

    it('accepts an author without texts, who is only credited', async () => {
        const author = await createAuthor();
        const { revision } = await importFiles(author, authorFile('Editor'));
        expect(revision.state).toBe('ready');
        await publish(author.editor, revision.id);
        expect(read(`${folderOf(author.id)}texts.json`)).toMatchObject({
            author: { name: 'Editor' },
            texts: [],
        });
    });

    it('finds everything that is wrong', async () => {
        const author = await createAuthor();
        const { revision } = await importFiles(author, {
            ...authorFile('A. Uthor', { website: 'javascript:alert(1)' }),
            ...textFiles('broken', ['x'], { language: 'xx' }),
            ...textFiles('gap', ['x']),
            'gap/3.txt': encode(unique('Three')),
            ...textFiles('linked', ['x'], { licenseUrl: 'ftp://example.com' }),
            ...textFiles('timed', ['One two']),
            'timed/1.reader.timings.json': encode(unique('{')),
            ...textFiles('spoken', ['One two']),
            'spoken/1.reader.mp3': encode(unique('not an mp3')),
            'Upper/1.reader.mp3': mp3(),
            'notes.md': encode(unique('hello')),
            'missing/1.txt': encode(unique('Without text.json')),
        });
        expect(revision.state).toBe('failed');
        const { errors = [], warnings } = revision.report ?? {};
        const at = (path: string) =>
            errors.filter((e) => e.path?.startsWith(path)).map((e) => e.code);
        expect(at('author.json')).toEqual(['metadata_invalid']);
        expect(at('broken/')).toEqual(['text_invalid']);
        expect(at('gap')).toEqual(['text_invalid']);
        expect(at('linked/')).toEqual(['license_required']);
        expect(at('timed/')).toEqual(['timings_invalid']);
        expect(at('spoken/')).toEqual(['audio_invalid']);
        expect(at('Upper/')).toEqual(['audio_path']);
        expect(at('missing/')).toEqual(['text_invalid']);
        expect(codesOf(warnings)).toEqual(['ignored_file']);
    });

    it('needs an author.json', async () => {
        const author = await createAuthor();
        const { revision } = await importFiles(
            author,
            textFiles('sermon', ['One'])
        );
        expect(codesOf(revision.report?.errors)).toEqual(['metadata_missing']);
    });

    it('checks the links between its own texts', async () => {
        const author = await createAuthor();
        const translationOf = { authorId: author.id, id: 'sermon' };
        const files = {
            ...authorFile('A. Uthor'),
            ...textFiles('sermon', ['One', 'Two']),
            ...textFiles('predigt', ['Eins'], {
                language: 'deu',
                translationOf,
            }),
        };
        const { revision } = await importFiles(author, files);
        expect(revision.report?.errors).toEqual([
            expect.objectContaining({
                code: 'text_invalid',
                book: 'predigt',
                message: expect.stringContaining('1 parts') as string,
            }),
        ]);
    });

    it('warns about authors who are not there, and does not publish then', async () => {
        const author = await createAuthor();
        const missing = newAuthorId('missing');
        const { revision } = await importFiles(author, {
            ...authorFile('A. Uthor'),
            ...textFiles('sermon', [unique('One')], {
                authors: [{ id: author.id }, { id: missing, role: 'editor' }],
            }),
        });
        expect(revision.state).toBe('ready');
        expect(codesOf(revision.report?.warnings)).toEqual(['author_links']);
        const { status, body } = await api(
            author.editor,
            'POST',
            `/v1/revisions/${revision.id}/publish`
        );
        expect(status).toBe(409);
        expect(body).toMatchObject({
            error: {
                code: 'author_links',
                message: expect.stringContaining(missing) as string,
            },
        });
    });

    it('only parses texts again that change', async () => {
        const author = await createAuthor();
        const first = await importFiles(author, {
            ...authorFile('A. Uthor'),
            ...textFiles('one', [unique('One')]),
            ...textFiles('two', [unique('Two')]),
        });
        const next = await newRevision(author.editor, author.path, {
            fromVersion: first.revision.number,
        });
        await putFiles(author.editor, next.id, { 'one/1.txt': encode('Uno') });
        await importRevision(author.editor, next.id);
        const rows = await db
            .select({ parsed: revisions.parsedBooks })
            .from(revisions)
            .where(eq(revisions.resourceId, author.id))
            .orderBy(revisions.number);
        const [a, b] = rows.map((r) => r.parsed ?? []);
        expect(a?.[0]?.key).not.toBe(b?.[0]?.key);
        expect(a?.[1]?.key).toBe(b?.[1]?.key);
    });
});

/** What the CLI makes from the same files. */
function filesOfCli(authors: Record<string, Files>) {
    const decode = (bytes: Uint8Array | undefined) =>
        new TextDecoder().decode(bytes);
    const source = Object.entries(authors).map(
        ([id, files]): AuthorSourceDirectory => {
            const texts = new Map<
                string,
                AuthorSourceDirectory['texts'][number]
            >();
            for (const [path, bytes] of Object.entries(files)) {
                const file = parseTextPath(path);
                if (!file) {
                    continue;
                }
                const text = texts.get(file.textId) ?? {
                    id: file.textId,
                    path: `${id}/${file.textId}`,
                    metadata: undefined,
                    parts: {},
                    timings: {},
                };
                texts.set(file.textId, text);
                if (file.type === 'metadata') {
                    text.metadata = JSON.parse(decode(bytes));
                } else if (file.type === 'part') {
                    text.parts[file.part] = decode(bytes);
                } else if (file.type === 'timings') {
                    (text.timings[file.part] ??= {})[file.audio] = JSON.parse(
                        decode(bytes)
                    );
                }
            }
            return {
                id,
                path: id,
                metadata: JSON.parse(decode(files['author.json'])),
                texts: [...texts.values()],
            };
        }
    );
    const { authors: built } = buildAuthorTexts({ authors: source });
    const generated = generateFilesForApi(
        generateApiForDataset(
            { translations: [], commentaries: [], authors: built },
            { ...PUBLISH_OPTIONS, getEnglishName, getNativeName }
        )
    );
    return new Map(
        generated.map((f) => [f.path, JSON.stringify(f.content)] as const)
    );
}

describe('publishing authors', () => {
    it('makes the same files as the CLI, with links between authors', async () => {
        const [writer, translator, editor] = [
            await createAuthor({ id: newAuthorId('writer') }),
            await createAuthor({ id: newAuthorId('translator') }),
            await createAuthor({ id: newAuthorId('editor') }),
        ];
        const files = {
            [editor.id]: authorFile('The Editor'),
            [writer.id]: {
                ...authorFile('The Writer', {
                    website: 'https://example.com',
                    description: 'Wrote a lot',
                }),
                ...textFiles(
                    'zeal',
                    [
                        'First paragraph\nwith a line break.\n\nSecond one.',
                        'The other part.',
                    ],
                    {
                        date: '1850-02',
                        location: { name: 'A church', country: 'GB' },
                        additionalLanguages: ['lat'],
                        description: 'About zeal',
                        license: {
                            publicDomain: true,
                            commercialUse: 'allowed',
                            derivatives: 'allowed',
                            attribution: 'not-required',
                            copyleft: false,
                        },
                        authors: [
                            { id: writer.id },
                            { id: editor.id, role: 'editor' },
                        ],
                        audio: {
                            original: {
                                type: 'url',
                                urls: { 1: 'https://example.com/1.mp3' },
                                durations: { 1: 12.5 },
                                isTranscriptSource: true,
                            },
                        },
                        parts: { 2: { title: 'The end', date: '1851' } },
                    }
                ),
                'zeal/1.original.timings.json': json({
                    words: 'First paragraph with a line break. Second one.'
                        .split(' ')
                        .map((text, i) => ({ text, start: i, end: i + 0.5 })),
                }),
                ...textFiles('undated', ['No date']),
                ...textFiles('new', ['Newer'], {
                    date: '1860',
                    licenseNotice: 'Say who wrote it',
                }),
            },
            [translator.id]: {
                ...authorFile('The Translator'),
                ...textFiles('eifer', ['Erster Absatz', 'Zweiter'], {
                    language: 'deu',
                    translationOf: { authorId: writer.id, id: 'zeal' },
                    authors: [
                        { id: writer.id },
                        { id: translator.id, role: 'translator' },
                    ],
                }),
            },
        } satisfies Record<string, Files>;
        await publishFiles(editor, files[editor.id] ?? {});
        await publishFiles(writer, files[writer.id] ?? {});
        await waitForRefresh(editor.id);
        await publishFiles(translator, files[translator.id] ?? {});
        await waitForRefresh(writer.id);

        const expected = filesOfCli(files);
        const lists = '/api/available_authors.json';
        for (const { id } of [writer, translator, editor]) {
            const own = [...expected.keys()].filter((p) =>
                p.startsWith(folderOf(id))
            );
            expect(own.length).toBeGreaterThan(0);
            expect(bucket.paths(folderOf(id)).sort()).toEqual(own.sort());
            for (const path of own) {
                expect(bucket.files.get(path)?.text, path).toBe(
                    expected.get(path)
                );
            }
        }
        const ids = [writer.id, translator.id, editor.id] as string[];
        const { authors } = bucket.json(lists) as { authors: { id: string }[] };
        expect(authors.filter((a) => ids.includes(a.id))).toEqual(
            (
                JSON.parse(expected.get(lists) ?? '') as {
                    authors: { id: string }[];
                }
            ).authors
        );
        // Nothing is left to do, and another publish says so.
        const [row] = await db
            .select({ id: resources.liveRevisionId })
            .from(resources)
            .where(eq(resources.id, writer.id));
        expect(
            await api(
                writer.editor,
                'POST',
                `/v1/revisions/${row?.id ?? ''}/publish`
            )
        ).toMatchObject({ code: 'unchanged' });
    });

    it('publishes authors again when something changes that they show', async () => {
        const writer = await createAuthor();
        const other = await createAuthor();
        await publishFiles(other, authorFile('Old Name'));
        await publishFiles(writer, {
            ...authorFile('Writer'),
            ...textFiles('sermon', [unique('One')], {
                authors: [{ id: writer.id }, { id: other.id }],
            }),
            ...textFiles('own', [unique('One')]),
        });
        await waitForRefresh(other.id);
        const texts = `${folderOf(other.id)}texts.json`;
        expect(JSON.stringify(read(texts))).toContain('About sermon');

        bucket.log.length = 0;
        const { id } = await publishFiles(other, authorFile('New Name'));
        const [job] = await waitForRefresh(writer.id);
        const part = `${folderOf(writer.id)}sermon/1.json`;
        expect(JSON.stringify(read(part))).toContain('New Name');
        // The files of the other text stay the same.
        expect(
            bucket.log.filter(
                (l) => l.path === `${folderOf(writer.id)}own/1.json`
            )
        ).toEqual([]);
        // The group doesn't learn who has changed the other author.
        expect(job?.createdBy).toBe(writer.editor.userId);

        const [state] = await db
            .select()
            .from(resources)
            .where(eq(resources.id, other.id));
        expect(state?.liveRevisionId).toBe(id);
    });

    it('takes out links before the files that they lead to', async () => {
        const writer = await createAuthor();
        const translator = await createAuthor();
        await publishFiles(writer, {
            ...authorFile('Writer'),
            ...textFiles('sermon', [unique('One')]),
        });
        await publishFiles(translator, {
            ...authorFile('Translator'),
            ...textFiles('predigt', [unique('Eins')], {
                language: 'deu',
                translationOf: { authorId: writer.id, id: 'sermon' },
            }),
        });
        await waitForRefresh(writer.id);
        const part = `${folderOf(translator.id)}predigt/1.json`;
        expect(JSON.stringify(read(part))).toContain(`${writer.id}/sermon`);

        bucket.log.length = 0;
        const { id } = await expectOk(
            api<JobBody>(writer.owner, 'POST', `${writer.path}/unpublish`)
        );
        await finishJob(writer.owner, id);
        expect(JSON.stringify(read(part))).not.toContain(writer.id);
        expect(bucket.paths(folderOf(writer.id))).toEqual([]);
        const changes = bucket.log.map((l) => `${l.method} ${l.path}`);
        expect(changes.indexOf(`PUT ${part}`)).toBeLessThan(
            changes.indexOf(`DELETE ${folderOf(writer.id)}sermon/1.json`)
        );
    });

    it('keeps authors that others credit', async () => {
        const writer = await createAuthor();
        const other = await createAuthor();
        await publishFiles(other, authorFile('Other'));
        await publishFiles(writer, {
            ...authorFile('Writer'),
            ...textFiles('sermon', [unique('One')], {
                authors: [{ id: writer.id }, { id: other.id }],
            }),
        });
        await waitForRefresh(other.id);
        for (const [method, path] of [
            ['POST', `${other.path}/unpublish`],
            ['DELETE', other.path],
        ] as const) {
            expect(await api(other.owner, method, path)).toMatchObject({
                status: 409,
                code: 'author_credited',
                body: {
                    error: {
                        message: expect.stringContaining(
                            `${writer.id}/sermon`
                        ) as string,
                    },
                },
            });
        }
        const admin = await createUser({ admin: true });
        const { id } = await expectOk(
            api<JobBody>(admin, 'POST', `${other.path}/unpublish`)
        );
        await finishJob(admin, id);
        await waitForRefresh(writer.id);
        const part = read(`${folderOf(writer.id)}sermon/1.json`);
        expect(JSON.stringify(part)).not.toContain('"Other"');
    });

    it('never says in the free API what is only in the private one', async () => {
        const secret = await createAuthor({ targets: ['private'] });
        const writer = await createAuthor({ targets: ['free', 'private'] });
        await publishFiles(writer, {
            ...authorFile('Writer'),
            ...textFiles('sermon', [unique('One')]),
        });
        await publishFiles(secret, {
            ...authorFile('Secret Name'),
            ...textFiles('predigt', [unique('Eins')], {
                title: 'Secret Title',
                language: 'deu',
                translationOf: { authorId: writer.id, id: 'sermon' },
                authors: [{ id: writer.id }, { id: secret.id }],
            }),
        });
        await waitForRefresh(writer.id);
        const paths = bucket.paths(folderOf(writer.id));
        const all = (from: typeof bucket) =>
            paths.map((p) => from.files.get(p)?.text).join('\n');
        expect(all(privateBucket)).toContain('Secret Title');
        expect(all(bucket)).not.toContain('Secret');
        expect(all(bucket)).not.toContain(secret.id);

        // Neither does a preview tell other groups.
        const [live] = await db
            .select({ id: resources.liveRevisionId })
            .from(resources)
            .where(eq(resources.id, writer.id));
        const preview = await send(
            writer.editor,
            'GET',
            `/preview/${live?.id ?? ''}${folderOf(writer.id)}texts.json`
        );
        expect(await preview.text()).not.toContain('Secret');

        const spy = await createAuthor({ targets: ['private'] });
        const { revision } = await importFiles(spy, {
            ...authorFile('Spy'),
            ...textFiles('copy', [unique('x'), 'y'], {
                language: 'fra',
                translationOf: { authorId: secret.id, id: 'predigt' },
                authors: [{ id: spy.id }, { id: secret.id }],
            }),
        });
        const text = await send(
            spy.editor,
            'GET',
            `/preview/${revision.id}${folderOf(spy.id)}copy/1.json`
        );
        const shown = (await text.text()) + JSON.stringify(revision.report);
        expect(shown).not.toContain('Secret');
        expect(shown).not.toContain(`${writer.id}/sermon`);
    });

    it('finds authors again that nobody has refreshed', async () => {
        const writer = await createAuthor();
        const other = await createAuthor();
        await publishFiles(other, authorFile('Other'));
        await db
            .update(publications)
            .set({ linksSha256: 'something else' })
            .where(eq(publications.resourceId, other.id));
        await publishFiles(writer, authorFile('Writer'));
        await waitForRefresh(other.id);
        const [row] = await db
            .select()
            .from(publications)
            .where(eq(publications.resourceId, other.id));
        expect(row?.linksSha256).not.toBe('something else');
        expect(row?.changingJobId).toBeNull();
    });

    it('says where the texts are', async () => {
        const author = await createAuthor();
        const { targets } = await expectOk(
            api<{ targets: z.infer<typeof ResourceTargetSchema>[] }>(
                author.editor,
                'GET',
                `${author.path}/targets`
            )
        );
        expect(targets[0]?.booksUrl).toMatch(
            new RegExp(`/api/t/${author.id}/texts\\.json$`)
        );
    });
});

describe('the audio of texts', () => {
    it('is published next to the parts', async () => {
        const author = await createAuthor({ targets: ['free', 'private'] });
        const recording = mp3();
        await publishFiles(author, {
            ...authorFile('Speaker'),
            ...textFiles('talk', [unique('Hello world')]),
            'talk/1.original.mp3': recording,
        });
        const path = `${folderOf(author.id)}talk/1.original.mp3`;
        for (const [from, origin] of [
            [bucket, env.API_URL],
            [privateBucket, env.PRIVATE_API_URL],
        ] as const) {
            expect(from.files.has(path)).toBe(true);
            expect(from.contentType.get(path)).toBe('audio/mpeg');
            expect(
                JSON.stringify(read(`${folderOf(author.id)}talk/1.json`, from))
            ).toContain(`${origin.replace(/\/$/, '')}${path}`);
        }
    });

    it('can be played in a preview', async () => {
        const author = await createAuthor();
        const { revision } = await importFiles(author, {
            ...authorFile('Speaker'),
            ...textFiles('talk', [unique('Hello world')]),
            'talk/1.original.mp3': mp3(321),
        });
        const path = `${folderOf(author.id)}talk/1.original.mp3`;
        const response = await send(
            author.editor,
            'GET',
            `/preview/${revision.id}${path}`
        );
        expect(response.headers.get('Content-Type')).toBe('audio/mpeg');
        expect((await response.arrayBuffer()).byteLength).toBe(321);

        const { booksUrl, seedBibleUrl } = await expectOk(
            api<z.infer<typeof PreviewLinkSchema>>(
                author.editor,
                'POST',
                `/v1/revisions/${revision.id}/preview-link`
            )
        );
        expect(seedBibleUrl).toBeNull();
        const list = await send(null, 'GET', new URL(booksUrl).pathname);
        expect(await list.json()).toMatchObject({
            author: { name: 'Speaker' },
        });
    });

    it('can be proposed by anyone', async () => {
        const author = await createAuthor();
        await publishFiles(author, {
            ...authorFile('Writer'),
            ...textFiles('sermon', [unique('Hello world')]),
        });
        const reader = await createUser();
        const { id } = await expectOk(
            api<z.infer<typeof ProposalSchema>>(
                reader,
                'POST',
                `${author.path}/proposals`,
                { message: 'Read by me, and free for everybody' }
            )
        );
        const put = (path: string, bytes: Uint8Array<ArrayBuffer>) =>
            api(
                reader,
                'PUT',
                `/v1/proposals/${id}/files/${encodeURIComponent(path)}`,
                bytes
            );
        for (const path of [
            'sermon/1.txt',
            'sermon/text.json',
            'audio/ann/GEN/1.mp3',
        ]) {
            expect(await put(path, mp3())).toMatchObject({
                code: 'invalid_path',
            });
        }
        await expectOk(put('sermon/1.ann.mp3', mp3()));
        await expectOk(api(reader, 'POST', `/v1/proposals/${id}/submit`));
        const { proposal } = await expectOk(
            api<z.infer<typeof ProposalDetailsSchema>>(
                author.editor,
                'GET',
                `/v1/proposals/${id}`
            )
        );
        expect(proposal.summary?.readers).toEqual([
            { reader: 'ann', chapters: 1, timings: 0 },
        ]);
        const { job } = await expectOk(
            api<{ job: JobBody }>(
                author.editor,
                'POST',
                `/v1/proposals/${id}/accept`
            )
        );
        await finishJob(author.editor, job.id);
        await publish(author.editor, job.revisionId ?? '');
        expect(bucket.files.has(`${folderOf(author.id)}sermon/1.ann.mp3`)).toBe(
            true
        );
    });
});

describe('comparing versions of an author', () => {
    it('matches paragraphs that have moved', () => {
        const toParagraphs = (texts: string) =>
            Array.from(texts, (text, i) => ({ number: i + 1, text }));
        const diff = (a: string, b: string) =>
            diffParagraphs(toParagraphs(a), toParagraphs(b)).map(
                ({ before, after }) =>
                    `${before ? `${before.number}${before.text}` : '-'}>${after ? `${after.number}${after.text}` : '-'}`
            );
        expect(diff('abc', 'abc')).toEqual([]);
        expect(diff('abc', 'axbc')).toEqual(['->2x']);
        expect(diff('axbc', 'abc')).toEqual(['2x>-']);
        expect(diff('abcd', 'aBcD')).toEqual(['2b>2B', '4d>4D']);
        expect(diff('aa', 'aaa')).toEqual(['->3a']);
        expect(diff('', 'ab')).toEqual(['->1a', '->2b']);
        expect(diff('abcdef', 'bcXef')).toEqual(['1a>-', '4d>3X']);
    });

    it('shows changed fields, parts, paragraphs and audio', async () => {
        const author = await createAuthor();
        const salt = crypto.randomUUID();
        const first = await importFiles(author, {
            ...authorFile('Old Name'),
            ...textFiles('sermon', [`One ${salt}\n\nTwo`, 'Same']),
            ...textFiles('gone', ['Gone']),
        });
        const { revision } = await importFiles(author, {
            ...authorFile('New Name'),
            ...textFiles('sermon', [`One ${salt}\n\nNew\n\nTwo`, 'Same'], {
                title: 'Another title',
                parts: { 2: { title: 'The second' } },
            }),
            'sermon/2.ann.mp3': mp3(),
        });
        const diff = await expectOk(
            api<z.infer<typeof RevisionDiffSchema>>(
                author.editor,
                'GET',
                `/v1/revisions/${revision.id}/diff?against=previous`
            )
        );
        expect(diff).toMatchObject({
            comparedWith: 'previous_revision',
            base: { number: first.revision.number },
            metadata: [
                { field: 'name', before: 'Old Name', after: 'New Name' },
            ],
            changedVerses: ['sermon 1:2'],
            chapters: { added: 0, changed: 2, removed: 1 },
        });
        expect(diff.books.map((b) => [b.id, b.change])).toEqual([
            ['sermon', 'changed'],
            ['gone', 'removed'],
        ]);
        const book = await expectOk(
            api<z.infer<typeof BookDiffSchema>>(
                author.editor,
                'GET',
                `/v1/revisions/${revision.id}/diff/sermon?against=previous`
            )
        );
        expect(book.fields).toEqual([
            {
                field: 'title',
                before: 'About sermon',
                after: 'Another title',
            },
        ]);
        expect(book.chapters).toEqual([
            {
                number: 1,
                change: 'changed',
                differences: [
                    {
                        type: 'verse',
                        verse: 2,
                        change: 'added',
                        before: null,
                        after: 'New',
                    },
                ],
            },
            {
                number: 2,
                change: 'changed',
                differences: [
                    {
                        type: 'heading',
                        verse: null,
                        change: 'added',
                        before: null,
                        after: 'The second',
                    },
                    {
                        type: 'audio',
                        verse: null,
                        change: 'added',
                        before: null,
                        after: 'ann (audio)',
                    },
                ],
            },
        ]);
    });
});

describe('removing a version of an author', () => {
    it('deletes its texts, except for the ones of other versions', async () => {
        const author = await createAuthor();
        const same = textFiles('same', [unique('Same')]);
        const old = await importFiles(author, {
            ...authorFile('Writer'),
            ...same,
            ...textFiles('text', [unique('Must go')]),
        });
        const next = await newRevision(author.editor, author.path, {
            fromVersion: old.revision.number,
        });
        await putFiles(author.editor, next.id, {
            'text/1.txt': encode(unique('Better')),
        });
        const { revision } = await importRevision(author.editor, next.id);
        const keysOf = async (id: string) =>
            (
                await db
                    .select({ parsed: revisions.parsedBooks })
                    .from(revisions)
                    .where(eq(revisions.id, id as RevisionId))
            )[0]?.parsed?.map((b) => b.key) ?? [];
        const [before, after] = [
            await keysOf(old.revision.id),
            await keysOf(revision.id),
        ];
        const admin = await createUser({ admin: true });
        await expectOk(
            api(
                admin,
                'POST',
                `${author.path}/sources/${old.revision.number}/purge`,
                { reason: 'A takedown' }
            )
        );
        const exists = async (key: string) =>
            (await env.STAGING_BUCKET.head(key)) !== null;
        const gone = before.filter((k) => !after.includes(k));
        expect(gone).toHaveLength(1);
        expect(await Promise.all(gone.map(exists))).toEqual([false]);
        expect(await Promise.all(after.map(exists))).toEqual([true, true]);
        await publish(author.editor, revision.id);
    });
});

describe('the IDs of authors', () => {
    it('can be what the API allows', async () => {
        const { owner, groupId } = await createAuthor();
        const create = (id: string) =>
            api(owner, 'POST', '/v1/resources', {
                kind: 'author',
                id,
                groupId,
                targets: ['free', 'private'],
            });
        expect((await create(newAuthorId('a_b-c'))).status).toBe(201);
        for (const id of ['Upper', '-dash', 'a.b', 'x'.repeat(65)]) {
            expect((await create(id)).status, id).toBe(422);
        }
    });
});
