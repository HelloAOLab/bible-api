// MCP server definition shared by the Node.js and Cloudflare Workers entrypoints.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { CfWorkerJsonSchemaValidator } from '@modelcontextprotocol/sdk/validation/cfworker';
import { z } from 'zod';
import {
    DEFAULT_BIBLE_API_BASE,
    chapterUrl,
    extractVerses,
    fetchSimpleChapterJson,
    filterTranslations,
    getAvailableTranslations,
    makeResultId,
    parseQueryToRef,
    parseResultId,
    resolveTranslationId,
    passageTitle,
    seedBibleUrl,
} from './bible.js';
import { getVerseOfTheDay } from './verse-of-the-day.js';
import { registerBrandingTools } from './branding-tools.js';
import { BrandingService } from './branding-service.js';
import { RecordsClient } from './seed-bible-records.js';
import { registerContentTools } from './content-tools.js';
import { ContentService } from './content-service.js';
import { ContentImportClient } from './content-import.js';

export interface BibleMcpOptions {
    /** Base URL of the Free Use Bible API. Defaults to https://bible.helloao.org/api */
    apiBase?: string;
    /** Seed Bible's accounts and records server. Defaults to https://auth.seedbible.org */
    recordsEndpoint?: string;
    /** The web origin sent to the records server. Defaults to https://seedbible.org */
    seedBibleOrigin?: string;
    /**
     * Seed Bible's content import service. Without it, links are added
     * directly (a few at a time) and publishing rebuilds chapters here.
     */
    contentImportUrl?: string;
    /** A YouTube Data API key, for reading playlists without the import service. */
    youtubeApiKey?: string;
    /** The fetch used to reach Seed Bible's records server and download images. Defaults to the global fetch. */
    fetch?: typeof fetch;
}

export interface SignedInAccount {
    userId: string;
    sessionKey: string;
}

const BIBLE_INSTRUCTIONS =
    'Use getBibleReference() to interpret a user query into a Bible passage result. ' +
    'Then use fetchChapter() to retrieve the full passage text. ' +
    'To get the text of a verse or verse range directly, use fetchVerse(). ' +
    'To link a reader to a chapter on Seed Bible (seedbible.org), use getSeedBibleLink(). ' +
    'For the verse of the day (or the verse for a given date), use getVerseOfTheDay(). ' +
    'Use listTranslations() to find available translations by language or name, then pass a translation id as the translation parameter. ' +
    'References can name BSB, WEB (ENGWEBP), Hebrew WLC (heb_wlc), or SBL Greek NT (grc_sbl) directly; other translations need the translation parameter.';

const ACCOUNT_INSTRUCTIONS =
    ' This connection is signed in to the user’s Seed Bible account. ' +
    'A Custom Branding gives a ministry or church its own Seed Bible: its name, logo, navigation icons, theme colors and fonts, and default translation. ' +
    'Use listCustomBrandings() to find the user’s brandings and their ids, and getCustomBranding() for one’s details. ' +
    'createCustomBranding() makes a new one; updateCustomBranding() changes its name and default translation; setCustomBrandingLogo() and setCustomBrandingIcon() set its images. ' +
    'Before changing colors or fonts, call getThemeOptions() for the keys and the base themes’ values, then use updateCustomBrandingTheme(), addCustomBrandingTheme() or deleteCustomBrandingTheme(). ' +
    'Changes are saved right away and seen by everyone using the branding, so confirm what the user wants before changing a branding that’s in use. ' +
    'Share a branding’s link (from listCustomBrandings) so people can open Seed Bible with it applied. ' +
    'A branding can have a content library: links (sermons, videos, articles) tied to Bible passages, which readers find beside those passages. ' +
    'Use getContentLibrary() for its settings and categories, and listContent() and getContentItem() to see what’s in it. ' +
    'createContentLibrary() starts one; updateContentLibrary() changes its settings and categories. ' +
    'Add content with addContent() (one link), addContentFromLinks() (many) or importYouTubePlaylist() (preview first), giving each item the passages it’s about, e.g. "John 3:16-21". ' +
    'Items are drafts or waiting for review until published with publishContent() (or updateContent() with status "published"); published items are public. ' +
    'Change items with updateContent(), and take them down with unpublishContent() or deleteContent().';

function json(value: unknown) {
    return {
        content: [{ type: 'text' as const, text: JSON.stringify(value) }],
    };
}

function error(message: string) {
    return {
        content: [{ type: 'text' as const, text: message }],
        isError: true,
    };
}

const translationParam = z
    .string()
    .optional()
    .describe(
        'The translation to use: any translation id from listTranslations() (e.g. "spa_rv1909"), or one of BSB, WEB, WLC, SBL. Overrides a translation named in the reference. Defaults to BSB.'
    );

function unknownTranslation(translation: string) {
    return error(
        `Unknown translation "${translation}". Use listTranslations() to find available translation ids.`
    );
}

/**
 * Create a new MCP server instance with the Bible tools registered.
 *
 * The server holds no per-connection state, so it is safe to create one per
 * request (as the Workers entrypoint does) or share one across requests.
 */
export function createBibleMcpServer(
    options: BibleMcpOptions = {},
    account?: SignedInAccount
): McpServer {
    const apiBase = (options.apiBase || DEFAULT_BIBLE_API_BASE).replace(
        /\/+$/,
        ''
    );

    const server = new McpServer(
        {
            name: 'Free Use Bible (BSB/WEB/WLC/SBL)',
            version: '1.0.0',
        },
        {
            instructions: account
                ? BIBLE_INSTRUCTIONS + ACCOUNT_INSTRUCTIONS
                : BIBLE_INSTRUCTIONS,
            // The default Ajv validator compiles schemas with `new Function`,
            // which Cloudflare Workers forbids. The cfworker validator is pure JS
            // and works on every runtime.
            jsonSchemaValidator: new CfWorkerJsonSchemaValidator(),
        }
    );

    server.registerTool(
        'getBibleReference',
        {
            description:
                'Interpret a natural-language query into a single Bible passage result.',
            inputSchema: {
                query: z
                    .string()
                    .describe(
                        'A passage reference, e.g. "John 3:16" or "Gen 1:1-3 WEB".'
                    ),
                translation: translationParam,
            },
        },
        async ({ query, translation: requestedTranslation }) => {
            const translationId = requestedTranslation
                ? await resolveTranslationId(apiBase, requestedTranslation)
                : undefined;
            if (translationId === null) {
                return unknownTranslation(requestedTranslation!);
            }
            const ref = await parseQueryToRef(apiBase, query, translationId);
            if (!ref) return json({ results: [] });

            const [translation, book, chapter, verses] = ref;
            return json({
                results: [
                    {
                        id: makeResultId(translation, book, chapter, verses),
                        title: passageTitle(translation, book, chapter, verses),
                        url: chapterUrl(apiBase, translation, book, chapter),
                    },
                ],
            });
        }
    );

    server.registerTool(
        'fetchChapter',
        {
            description:
                'Retrieve the full passage text for a result id from getBibleReference().',
            inputSchema: {
                id: z
                    .string()
                    .describe('A result id returned by getBibleReference().'),
            },
        },
        async ({ id }) => {
            const [translation, book, chapter, verses] = parseResultId(id);
            const chapterJson = await fetchSimpleChapterJson(
                apiBase,
                translation,
                book,
                chapter
            );

            return json({
                id,
                title: passageTitle(translation, book, chapter, verses),
                text: extractVerses(chapterJson, verses),
                url: chapterUrl(apiBase, translation, book, chapter),
                metadata: { translation, book, chapter, verses },
            });
        }
    );

    server.registerTool(
        'fetchVerse',
        {
            description:
                'Retrieve the text of a single Bible verse or a range of verses within one chapter, from a reference such as "John 3:16" or "John 3:16-18".',
            inputSchema: {
                reference: z
                    .string()
                    .describe(
                        'A verse or verse range reference, optionally followed by a translation, e.g. "John 3:16", "Gen 1:1-3" or "Ps 23:1-6 WEB".'
                    ),
                translation: translationParam,
            },
        },
        async ({ reference, translation: requestedTranslation }) => {
            const translationId = requestedTranslation
                ? await resolveTranslationId(apiBase, requestedTranslation)
                : undefined;
            if (translationId === null) {
                return unknownTranslation(requestedTranslation!);
            }
            const ref = await parseQueryToRef(
                apiBase,
                reference,
                translationId
            );
            if (!ref || !ref[3]) {
                return error(
                    `Could not interpret "${reference}" as a verse reference.`
                );
            }

            const [translation, book, chapter, verses] = ref;
            const title = passageTitle(translation, book, chapter, verses);
            const chapterJson = await fetchSimpleChapterJson(
                apiBase,
                translation,
                book,
                chapter
            );
            let text = extractVerses(chapterJson, verses);
            if (!text) {
                return error(`${title} was not found.`);
            }
            if (!verses.includes('-')) {
                // Drop the "N. " prefix that extractVerses() adds; it's
                // redundant for a single verse.
                text = text.replace(/^\d+\. /, '');
            }

            return json({
                id: makeResultId(translation, book, chapter, verses),
                title,
                text,
                url: chapterUrl(apiBase, translation, book, chapter),
                metadata: { translation, book, chapter, verses },
            });
        }
    );

    server.registerTool(
        'getSeedBibleLink',
        {
            description:
                'Get a link to a Bible chapter on Seed Bible (https://seedbible.org/{translationId}/{bookId}/{chapter}), from a reference such as "John 3" or "Gen 1:1-3 WEB".',
            inputSchema: {
                reference: z
                    .string()
                    .describe(
                        'A chapter, verse, or verse range reference, optionally followed by a translation, e.g. "John 3", "John 3:16" or "Ps 23 WEB". Seed Bible links point to the whole chapter.'
                    ),
                translation: translationParam,
            },
        },
        async ({ reference, translation: requestedTranslation }) => {
            const translationId = requestedTranslation
                ? await resolveTranslationId(apiBase, requestedTranslation)
                : undefined;
            if (translationId === null) {
                return unknownTranslation(requestedTranslation!);
            }
            const ref = await parseQueryToRef(
                apiBase,
                reference,
                translationId
            );
            if (!ref) {
                return error(
                    `Could not interpret "${reference}" as a Bible reference.`
                );
            }

            const [translation, book, chapter, verses] = ref;
            return json({
                title: passageTitle(translation, book, chapter, verses),
                url: seedBibleUrl(translation, book, chapter),
                metadata: { translation, book, chapter, verses },
            });
        }
    );

    server.registerTool(
        'getVerseOfTheDay',
        {
            description:
                "Get the verse of the day for a date, with its text. The verse is picked from a curated list of well-known verses by a fixed convention, so every app that follows it shows the same verse on the same day, and a verse does not repeat within a calendar year. On Christian holidays (such as Christmas, Good Friday, and Resurrection Sunday) it is one of the holiday's verses, and the result names the holiday.",
            inputSchema: {
                date: z
                    .string()
                    .regex(/^\d{4}-\d{2}-\d{2}$/)
                    .optional()
                    .describe(
                        'The date as YYYY-MM-DD, e.g. "2026-01-01". Defaults to today in UTC; pass the user\'s local date when you know it.'
                    ),
                translation: translationParam,
                category: z
                    .string()
                    .optional()
                    .describe(
                        "Only pick from the verses in this category: comfort, courage, faith, forgiveness, gratitude, guidance, hope, inspiration, joy, love, peace, praise, prayer, provision, salvation, strength, or wisdom, or a holiday's verses: epiphany, ash-wednesday, palm-sunday, maundy-thursday, good-friday, resurrection-sunday, post-resurrection-sunday, ascension-day, pentecost, all-hallows-eve, all-saints-day, advent-sunday, christmas-eve, or christmas. Verses in a category repeat sooner than a year."
                    ),
                seed: z
                    .string()
                    .optional()
                    .describe(
                        'A seed for a different (but equally valid) order of verses. Leave it out to get the standard verse of the day.'
                    ),
            },
        },
        async ({ date, translation: requestedTranslation, category, seed }) => {
            const translationId = requestedTranslation
                ? await resolveTranslationId(apiBase, requestedTranslation)
                : undefined;
            if (translationId === null) {
                return unknownTranslation(requestedTranslation!);
            }
            try {
                return json(
                    await getVerseOfTheDay(apiBase, {
                        date,
                        translation: translationId,
                        category,
                        seed,
                    })
                );
            } catch (err) {
                return error(err instanceof Error ? err.message : String(err));
            }
        }
    );

    server.registerTool(
        'listTranslations',
        {
            description:
                'List the Bible translations available in the Free Use Bible API, optionally filtered by language and/or name.',
            inputSchema: {
                language: z
                    .string()
                    .optional()
                    .describe(
                        'Filter by language: an ISO 639-3 code (e.g. "spa") or the language name in English or the language itself (e.g. "Spanish", "Español"). If any translation matches exactly, only exact matches are returned; otherwise partial matches are returned (e.g. "Span").'
                    ),
                name: z
                    .string()
                    .optional()
                    .describe(
                        'Filter by the translation id, name, English name, or short name (e.g. "BSB", "Reina", "King James"). If any translation matches exactly, only exact matches are returned; otherwise partial matches are returned.'
                    ),
                limit: z
                    .number()
                    .int()
                    .min(1)
                    .max(500)
                    .optional()
                    .describe(
                        'The maximum number of translations to return. Defaults to 50.'
                    ),
            },
        },
        async ({ language, name, limit }) => {
            const all = await getAvailableTranslations(apiBase);
            const matches = filterTranslations(all, { language, name });
            return json({
                total: matches.length,
                translations: matches.slice(0, limit ?? 50),
            });
        }
    );

    if (account) {
        const brandings = new BrandingService({
            client: new RecordsClient(
                options.recordsEndpoint,
                account.sessionKey,
                options.fetch,
                options.seedBibleOrigin
            ),
            userId: account.userId,
        });
        registerBrandingTools(server, {
            apiBase,
            service: brandings,
            fetchImpl: options.fetch,
        });
        registerContentTools(server, {
            service: new ContentService({
                brandings,
                importClient: options.contentImportUrl
                    ? new ContentImportClient(
                          options.contentImportUrl,
                          account.sessionKey,
                          options.fetch
                      )
                    : undefined,
                youtubeApiKey: options.youtubeApiKey,
                fetchImpl: options.fetch,
            }),
        });
    }

    return server;
}
