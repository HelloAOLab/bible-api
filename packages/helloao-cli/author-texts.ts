/**
 * Reading, storing and loading author texts (sermons, talks, essays and other texts that aren't aligned to the Bible).
 * See openspec/changes/add-author-texts.
 */
import path from 'node:path';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { Database } from 'better-sqlite3';
import { getEnglishName } from 'all-iso-language-codes';
import { log } from '@helloao/tools';
import {
    AuthorTextSourceDirectory,
    AuthorTextsSource,
    BuildAuthorTextsResult,
    buildAuthorTexts,
} from '@helloao/tools/generation/texts.js';
import type {
    DatasetAuthor,
    DatasetAuthorText,
    DatasetAuthorTextPart,
    DatasetAuthorTextPartAudio,
} from '@helloao/tools/generation/dataset.js';
import type { PrismaClient } from './prisma-gen/client.js';

/**
 * Determines whether the given code is a known ISO 639-3 language code.
 */
export function isKnownLanguage(code: string): boolean {
    return /^[a-z]{3}$/.test(code) && !!getEnglishName(code);
}

const PART_TEXT_FILE = /^([1-9]\d*)\.txt$/;
const PART_TIMINGS_FILE = /^([1-9]\d*)\.([^.]+)\.timings\.json$/;

/**
 * Reads a texts source directory into memory.
 *
 * ```
 * {dir}/{author}/author.json
 * {dir}/{author}/{id}/text.json
 * {dir}/{author}/{id}/{n}.txt
 * {dir}/{author}/{id}/{n}.{audio}.timings.json
 * ```
 *
 * A file with invalid JSON fails the read. Every other problem is reported by buildAuthorTexts(), so they can all be listed at once.
 * @param dir The directory.
 */
export async function readAuthorTextsSource(
    dir: string
): Promise<AuthorTextsSource> {
    const source: AuthorTextsSource = { authors: [] };
    const authorDirs = (await readdir(dir, { withFileTypes: true }))
        .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
        .map((e) => e.name)
        .sort();

    for (let authorId of authorDirs) {
        const authorPath = path.join(dir, authorId);
        const texts: AuthorTextSourceDirectory[] = [];
        const textDirs = (await readdir(authorPath, { withFileTypes: true }))
            .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
            .map((e) => e.name)
            .sort();

        for (let textId of textDirs) {
            const textPath = path.join(authorPath, textId);
            const text: AuthorTextSourceDirectory = {
                id: textId,
                path: textPath,
                metadata: await readJson(path.join(textPath, 'text.json')),
                parts: {},
                timings: {},
            };
            for (let file of (await readdir(textPath)).sort()) {
                let match = PART_TEXT_FILE.exec(file);
                if (match) {
                    text.parts[Number(match[1])] = await readFile(
                        path.join(textPath, file),
                        'utf-8'
                    );
                    continue;
                }
                match = PART_TIMINGS_FILE.exec(file);
                if (match) {
                    (text.timings[Number(match[1])] ??= {})[match[2]] =
                        await readJson(path.join(textPath, file));
                }
            }
            texts.push(text);
        }

        source.authors.push({
            id: authorId,
            path: authorPath,
            metadata: await readJson(path.join(authorPath, 'author.json')),
            texts,
        });
    }

    return source;
}

/**
 * Reads a JSON file. Returns undefined if the file doesn't exist, and throws an error that names the file if it isn't valid JSON.
 */
async function readJson(file: string): Promise<unknown> {
    let content: string;
    try {
        content = await readFile(file, 'utf-8');
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
            return undefined;
        }
        throw err;
    }
    try {
        return JSON.parse(content);
    } catch (err) {
        throw new Error(`${file}: invalid JSON: ${(err as Error).message}`);
    }
}

/**
 * Reads and checks a texts source directory, and builds its authors.
 * Throws an AuthorTextsSourceError that lists every problem when the source is invalid.
 * @param dir The directory.
 */
export async function loadAuthorTextsSource(
    dir: string
): Promise<BuildAuthorTextsResult> {
    const source = await readAuthorTextsSource(dir);
    return buildAuthorTexts(source, { isKnownLanguage });
}

/**
 * Deletes the given authors and everything they own from the database.
 * @param db The database.
 * @param authorIds The IDs of the authors.
 */
export function deleteAuthors(db: Database, authorIds: string[]) {
    const statements = [
        'DELETE FROM AuthorTextPartAudioTiming WHERE authorId = ?;',
        'DELETE FROM AuthorTextPartAudioUrl WHERE authorId = ?;',
        'DELETE FROM AuthorTextPartCredit WHERE authorId = ?;',
        'DELETE FROM AuthorTextPart WHERE authorId = ?;',
        'DELETE FROM AuthorText WHERE authorId = ?;',
        'DELETE FROM Author WHERE id = ?;',
    ].map((sql) => db.prepare(sql));

    const deleteAll = db.transaction(() => {
        for (let id of authorIds) {
            for (let statement of statements) {
                statement.run(id);
            }
        }
    });
    deleteAll();
}

/**
 * Inserts the given authors and their texts into the database, replacing any that are already stored.
 * Contributions and translations aren't stored: they are worked out from the stored texts when the authors are loaded.
 * @param db The database.
 * @param authors The authors.
 */
export function insertAuthors(db: Database, authors: DatasetAuthor[]) {
    const insertAuthor = db.prepare(
        `INSERT INTO Author(id, name, website, description, imageUrl) VALUES (@id, @name, @website, @description, @imageUrl);`
    );
    const insertText = db.prepare(`INSERT INTO AuthorText(
        id, authorId, title, description, language, additionalLanguagesJson, textDirection, date, locationJson,
        translationOfAuthorId, translationOfTextId, licenseUrl, licenseNotes, licenseNotice, licenseJson, "order"
    ) VALUES (
        @id, @authorId, @title, @description, @language, @additionalLanguagesJson, @textDirection, @date, @locationJson,
        @translationOfAuthorId, @translationOfTextId, @licenseUrl, @licenseNotes, @licenseNotice, @licenseJson, @order
    );`);
    const insertPart = db.prepare(`INSERT INTO AuthorTextPart(
        number, authorId, textId, title, date, locationJson, contentJson
    ) VALUES (@number, @authorId, @textId, @title, @date, @locationJson, @contentJson);`);
    const insertCredit = db.prepare(`INSERT INTO AuthorTextPartCredit(
        authorId, textId, number, "order", creditedAuthorId, role
    ) VALUES (@authorId, @textId, @number, @order, @creditedAuthorId, @role);`);
    const insertAudio = db.prepare(`INSERT INTO AuthorTextPartAudioUrl(
        authorId, textId, number, audio, url, metadataJson
    ) VALUES (@authorId, @textId, @number, @audio, @url, @metadataJson);`);
    const insertTiming = db.prepare(`INSERT INTO AuthorTextPartAudioTiming(
        authorId, textId, number, audio, wordsJson
    ) VALUES (@authorId, @textId, @number, @audio, @wordsJson);`);

    const insertAll = db.transaction(() => {
        deleteAuthors(
            db,
            authors.map((a) => a.id)
        );
        for (let author of authors) {
            insertAuthor.run({
                id: author.id,
                name: author.name,
                website: author.website ?? null,
                description: author.description ?? null,
                imageUrl: author.imageUrl ?? null,
            });
        }
        for (let author of authors) {
            author.texts.forEach((text, order) => {
                insertText.run({
                    id: text.id,
                    authorId: author.id,
                    title: text.title,
                    description: text.description ?? null,
                    language: text.language,
                    additionalLanguagesJson: JSON.stringify(
                        text.additionalLanguages
                    ),
                    textDirection: text.textDirection,
                    date: text.date,
                    locationJson: text.location
                        ? JSON.stringify(text.location)
                        : null,
                    translationOfAuthorId: text.translationOf?.authorId ?? null,
                    translationOfTextId: text.translationOf?.id ?? null,
                    licenseUrl: text.licenseUrl,
                    licenseNotes: text.licenseNotes ?? null,
                    licenseNotice: text.licenseNotice ?? null,
                    licenseJson:
                        text.license === undefined
                            ? null
                            : JSON.stringify(text.license),
                    order,
                });
                for (let part of text.parts) {
                    const key = {
                        authorId: author.id,
                        textId: text.id,
                        number: part.number,
                    };
                    insertPart.run({
                        ...key,
                        title: part.title ?? null,
                        date: part.date,
                        locationJson: part.location
                            ? JSON.stringify(part.location)
                            : null,
                        contentJson: part.content
                            ? JSON.stringify(part.content)
                            : null,
                    });
                    part.authors.forEach((credit, i) => {
                        insertCredit.run({
                            ...key,
                            order: i,
                            creditedAuthorId: credit.id,
                            role: credit.role ?? null,
                        });
                    });
                    for (let [audio, { url, ...metadata }] of Object.entries(
                        part.audio
                    )) {
                        insertAudio.run({
                            ...key,
                            audio,
                            url,
                            metadataJson: JSON.stringify(metadata),
                        });
                    }
                    for (let [audio, words] of Object.entries(part.timings)) {
                        insertTiming.run({
                            ...key,
                            audio,
                            wordsJson: JSON.stringify(words),
                        });
                    }
                }
            });
        }
    });
    insertAll();
}

interface AuthorRow {
    id: string;
    name: string;
    website: string | null;
    description: string | null;
    imageUrl: string | null;
}

interface AuthorTextRow {
    id: string;
    authorId: string;
    title: string;
    description: string | null;
    language: string;
    additionalLanguagesJson: string;
    textDirection: string;
    date: string | null;
    locationJson: string | null;
    translationOfAuthorId: string | null;
    translationOfTextId: string | null;
    licenseUrl: string;
    licenseNotes: string | null;
    licenseNotice: string | null;
    licenseJson: string | null;
    order: number;
}

interface AuthorTextPartRow {
    number: number;
    authorId: string;
    textId: string;
    title: string | null;
    date: string | null;
    locationJson: string | null;
    contentJson: string | null;
}

interface AuthorTextPartCreditRow {
    authorId: string;
    textId: string;
    number: number;
    order: number;
    creditedAuthorId: string;
    role: string | null;
}

interface AuthorTextPartAudioRow {
    authorId: string;
    textId: string;
    number: number;
    audio: string;
    url: string;
    metadataJson: string | null;
}

interface AuthorTextPartTimingRow {
    authorId: string;
    textId: string;
    number: number;
    audio: string;
    wordsJson: string;
}

/**
 * The rows that authors are assembled from.
 * `authors`, `texts` and `credits` cover every author, because an author lists the texts that credit it
 * and the translations of its texts. The other rows only need to cover the authors that are being assembled.
 */
interface AuthorRows {
    authors: AuthorRow[];
    texts: AuthorTextRow[];
    credits: AuthorTextPartCreditRow[];
    parts: AuthorTextPartRow[];
    audio: AuthorTextPartAudioRow[];
    timings: AuthorTextPartTimingRow[];
}

function groupBy<T>(rows: T[], key: (row: T) => string): Map<string, T[]> {
    const map = new Map<string, T[]>();
    for (let row of rows) {
        const k = key(row);
        let list = map.get(k);
        if (!list) {
            list = [];
            map.set(k, list);
        }
        list.push(row);
    }
    return map;
}

function compareStrings(a: string, b: string): number {
    return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * Assembles the given authors from database rows.
 */
function assembleAuthors(
    rows: AuthorRows,
    authorIds: string[]
): DatasetAuthor[] {
    const names = new Map(rows.authors.map((a) => [a.id, a.name]));
    const textKey = (r: { authorId: string; textId: string }) =>
        `${r.authorId}/${r.textId}`;
    const partKey = (r: { authorId: string; textId: string; number: number }) =>
        `${r.authorId}/${r.textId}/${r.number}`;

    const textsByAuthor = groupBy(rows.texts, (t) => t.authorId);
    const textsByKey = new Map(
        rows.texts.map((t) => [`${t.authorId}/${t.id}`, t])
    );
    const partsByText = groupBy(rows.parts, textKey);
    const creditsByPart = groupBy(rows.credits, partKey);
    const audioByPart = groupBy(rows.audio, partKey);
    const timingsByPart = groupBy(rows.timings, partKey);
    const translationsByOriginal = groupBy(
        rows.texts.filter((t) => t.translationOfAuthorId !== null),
        (t) => `${t.translationOfAuthorId}/${t.translationOfTextId}`
    );
    const creditsByAuthor = groupBy(rows.credits, (c) => c.creditedAuthorId);

    const wanted = new Set(authorIds);
    return rows.authors
        .filter((a) => wanted.has(a.id))
        .sort((a, b) => compareStrings(a.id, b.id))
        .map((row) => {
            const texts = (textsByAuthor.get(row.id) ?? [])
                .sort((a, b) => a.order - b.order)
                .map((t) => assembleText(t));

            const contributionKeys = new Set(
                (creditsByAuthor.get(row.id) ?? [])
                    .filter((c) => c.authorId !== row.id)
                    .map(textKey)
            );
            const contributions = [...contributionKeys]
                .map((k) => textsByKey.get(k)!)
                .filter((t) => !!t)
                .map((t) => ({
                    authorId: t.authorId,
                    id: t.id,
                    title: t.title,
                    date: t.date,
                }))
                .sort(
                    (a, b) =>
                        compareDatesNewestFirst(a.date, b.date) ||
                        compareStrings(a.authorId, b.authorId) ||
                        compareStrings(a.id, b.id)
                );

            const author: DatasetAuthor = {
                id: row.id,
                name: row.name,
                texts,
                contributions,
            };
            if (row.website !== null) author.website = row.website;
            if (row.description !== null) author.description = row.description;
            if (row.imageUrl !== null) author.imageUrl = row.imageUrl;
            return author;
        });

    function assembleText(t: AuthorTextRow): DatasetAuthorText {
        const key = `${t.authorId}/${t.id}`;
        const parts: DatasetAuthorTextPart[] = (partsByText.get(key) ?? [])
            .sort((a, b) => a.number - b.number)
            .map((p) => {
                const pk = partKey(p);
                const audio: Record<string, DatasetAuthorTextPartAudio> = {};
                for (let a of (audioByPart.get(pk) ?? []).sort((x, y) =>
                    compareStrings(x.audio, y.audio)
                )) {
                    audio[a.audio] = {
                        url: a.url,
                        ...(a.metadataJson ? JSON.parse(a.metadataJson) : {}),
                    };
                }
                const timings: DatasetAuthorTextPart['timings'] = {};
                for (let timing of (timingsByPart.get(pk) ?? []).sort((x, y) =>
                    compareStrings(x.audio, y.audio)
                )) {
                    timings[timing.audio] = JSON.parse(timing.wordsJson);
                }
                const part: DatasetAuthorTextPart = {
                    number: p.number,
                    date: p.date,
                    location: p.locationJson
                        ? JSON.parse(p.locationJson)
                        : null,
                    authors: (creditsByPart.get(pk) ?? [])
                        .sort((a, b) => a.order - b.order)
                        .map((c) => {
                            const credit: DatasetAuthorTextPart['authors'][number] =
                                {
                                    id: c.creditedAuthorId,
                                    name:
                                        names.get(c.creditedAuthorId) ??
                                        c.creditedAuthorId,
                                };
                            if (c.role !== null) credit.role = c.role;
                            return credit;
                        }),
                    content: p.contentJson ? JSON.parse(p.contentJson) : null,
                    audio,
                    timings,
                };
                if (p.title !== null) part.title = p.title;
                return part;
            });

        const text: DatasetAuthorText = {
            id: t.id,
            title: t.title,
            language: t.language,
            additionalLanguages: JSON.parse(t.additionalLanguagesJson),
            textDirection: t.textDirection as 'ltr' | 'rtl',
            date: t.date,
            location: t.locationJson ? JSON.parse(t.locationJson) : null,
            translationOf:
                t.translationOfAuthorId !== null &&
                t.translationOfTextId !== null
                    ? {
                          authorId: t.translationOfAuthorId,
                          id: t.translationOfTextId,
                      }
                    : null,
            translations: (translationsByOriginal.get(key) ?? [])
                .map((tr) => ({
                    authorId: tr.authorId,
                    id: tr.id,
                    title: tr.title,
                    language: tr.language,
                }))
                .sort(
                    (a, b) =>
                        compareStrings(a.language, b.language) ||
                        compareStrings(a.authorId, b.authorId) ||
                        compareStrings(a.id, b.id)
                ),
            licenseUrl: t.licenseUrl,
            parts,
        };
        if (t.description !== null) text.description = t.description;
        if (t.licenseNotes !== null) text.licenseNotes = t.licenseNotes;
        if (t.licenseNotice !== null) text.licenseNotice = t.licenseNotice;
        if (t.licenseJson !== null) text.license = JSON.parse(t.licenseJson);
        return text;
    }
}

function compareDatesNewestFirst(a: string | null, b: string | null): number {
    if (a === b) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return compareStrings(b, a);
}

/**
 * Reads the given authors from the database (using better-sqlite3).
 * @param db The database.
 * @param authorIds The IDs of the authors. Reads every author if omitted.
 */
export function readAuthors(
    db: Database,
    authorIds?: string[]
): DatasetAuthor[] {
    const all = <T>(sql: string) => db.prepare(sql).all() as T[];
    const authors = all<AuthorRow>('SELECT * FROM Author;');
    const ids = authorIds ?? authors.map((a) => a.id);
    const wanted = new Set(ids);
    const inWanted = <T extends { authorId: string }>(rows: T[]) =>
        rows.filter((r) => wanted.has(r.authorId));

    return assembleAuthors(
        {
            authors,
            texts: all<AuthorTextRow>('SELECT * FROM AuthorText;'),
            credits: all<AuthorTextPartCreditRow>(
                'SELECT * FROM AuthorTextPartCredit;'
            ),
            parts: inWanted(
                all<AuthorTextPartRow>('SELECT * FROM AuthorTextPart;')
            ),
            audio: inWanted(
                all<AuthorTextPartAudioRow>(
                    'SELECT * FROM AuthorTextPartAudioUrl;'
                )
            ),
            timings: inWanted(
                all<AuthorTextPartTimingRow>(
                    'SELECT * FROM AuthorTextPartAudioTiming;'
                )
            ),
        },
        ids
    );
}

function sha256(value: unknown): string {
    return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

/**
 * Updates the hashes of every author, text and part in the database.
 *
 * An author's hash covers everything its files are generated from: its own texts, and the texts of other authors
 * that it is credited in or that translate its texts. So every author is rehashed whenever any of them changes.
 * @param db The database.
 */
export function updateAuthorHashes(db: Database) {
    const logger = log.getLogger();
    const authors = readAuthors(db);
    logger.log(`Updating hashes for ${authors.length} authors.`);

    const updateAuthor = db.prepare(
        'UPDATE Author SET sha256 = @sha256 WHERE id = @id;'
    );
    const updateText = db.prepare(
        'UPDATE AuthorText SET sha256 = @sha256 WHERE authorId = @authorId AND id = @id;'
    );
    const updatePart = db.prepare(
        'UPDATE AuthorTextPart SET sha256 = @sha256 WHERE authorId = @authorId AND textId = @textId AND number = @number;'
    );

    const updateAll = db.transaction(() => {
        for (let author of authors) {
            updateAuthor.run({ id: author.id, sha256: sha256(author) });
            for (let text of author.texts) {
                updateText.run({
                    authorId: author.id,
                    id: text.id,
                    sha256: sha256(text),
                });
                for (let part of text.parts) {
                    updatePart.run({
                        authorId: author.id,
                        textId: text.id,
                        number: part.number,
                        sha256: sha256(part),
                    });
                }
            }
        }
    });
    updateAll();
}

/**
 * Loads the authors from the database (using Prisma) as datasets, in batches.
 * @param prisma The database.
 * @param perBatch The number of authors per batch.
 * @param authorsToLoad The IDs of the authors to load. If not provided (or empty), every author is loaded.
 */
export async function* loadAuthorDatasets(
    prisma: PrismaClient,
    perBatch: number = 50,
    authorsToLoad?: string[]
) {
    const authors = (await prisma.author.findMany({
        orderBy: { id: 'asc' },
    })) as AuthorRow[];
    let ids = authors.map((a) => a.id);
    if (authorsToLoad && authorsToLoad.length > 0) {
        const wanted = new Set(authorsToLoad);
        ids = ids.filter((id) => wanted.has(id));
    }
    if (ids.length <= 0) {
        return;
    }

    const texts = (await prisma.authorText.findMany()) as AuthorTextRow[];
    const credits =
        (await prisma.authorTextPartCredit.findMany()) as AuthorTextPartCreditRow[];

    for (let i = 0; i < ids.length; i += perBatch) {
        const batch = ids.slice(i, i + perBatch);
        const where = { authorId: { in: batch } };
        const rows: AuthorRows = {
            authors,
            texts,
            credits,
            parts: (await prisma.authorTextPart.findMany({
                where,
            })) as AuthorTextPartRow[],
            audio: (await prisma.authorTextPartAudioUrl.findMany({
                where,
            })) as AuthorTextPartAudioRow[],
            timings: (await prisma.authorTextPartAudioTiming.findMany({
                where,
            })) as AuthorTextPartTimingRow[],
        };
        yield {
            translations: [],
            commentaries: [],
            authors: assembleAuthors(rows, batch),
        };
    }
}
