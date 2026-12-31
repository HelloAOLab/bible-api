// Reads a link someone copied from Seed Bible, for the widget builder
// (components/SeedBibleWidgetBuilder.vue), and looks up what it opens. The
// kinds of link are those of seed-bible's managers/SharedPagePath.ts,
// ReadingUrlPath.ts and components/FriendsPane/friendLinks.ts.
import { DARK, LIGHT, paletteOf, type Palette } from './seedBibleColours';
import { areVerses, BOOKS, SEED_BIBLE, type Passage } from './seedBibleEmbed';

export type LinkedPage =
    | {
          kind: 'playlist' | 'readingPlan';
          /** `{recordName}.{address}`, where it's stored. */
          locator: string;
          /** Its title in the address, or empty. */
          slug: string;
          /** The language in its address, or null. */
          lang: string | null;
      }
    /** Asks whoever opens it to send this person a friend request. */
    | { kind: 'friend'; userId: string };

export interface ParsedLink {
    /** Seed Bible's address, or a Custom Branding's own domain. */
    origin: string;
    /** What it opens other than a passage. */
    page: LinkedPage | null;
    passage: Passage | null;
    /** The translation's ID, or empty. */
    translation: string;
    lang: string | null;
    /** The Custom Branding's `{recordName}.{id}`, unless its domain says it. */
    branding: string | null;
}

export interface LinkedImage {
    url: string;
    /** A cover fills a square, and a person's photo a circle. */
    style: 'cover' | 'round';
}

/** What a link opens, with the words and looks to show for it. */
export interface LinkedContent {
    origin: string;
    page: LinkedPage | null;
    /** The playlist's or plan's title, or the person's name. */
    name: string | null;
    description: string | null;
    /** Its cover or photo. */
    image: LinkedImage | null;
    /** Its Custom Branding's logo, and another for dark backgrounds. */
    logo: { url: string; darkUrl: string | null } | null;
    /** Its Custom Branding's colours, if that has its own. */
    colours: { light: Palette; dark: Palette } | null;
    branding: {
        /** Null on the branding's own domain. */
        locator: string | null;
        /** The same, also on its own domain, for the script to look up. */
        record: string | null;
        name: string | null;
        description: string | null;
    } | null;
}

const SEED_BIBLE_HOSTS = new Set([
    'seedbible.org',
    'www.seedbible.org',
    'alpha.seedbible.org',
]);
const SEED_BIBLE_ORIGIN = new URL(SEED_BIBLE).origin;
const RECORDS = 'https://auth.seedbible.org/api/v2';
const TIMEOUT_MS = 10_000;

const USER_ID =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const bookOf = (text: string) => {
    const slug = text.toLowerCase();
    return BOOKS.find(
        ({ id, name }) =>
            id.toLowerCase() === slug ||
            name.toLowerCase().replaceAll(' ', '-') === slug
    );
};

function passageOf(
    bookText: string | null | undefined,
    chapterText: string | null | undefined,
    verseText: string | null
): Passage | null {
    const book = bookText ? bookOf(bookText) : undefined;
    const chapter = Number(chapterText || 1);
    if (!book || !Number.isInteger(chapter) || chapter < 1) {
        return null;
    }
    return {
        book: book.id,
        chapter: Math.min(chapter, book.chapters),
        verses: verseText && areVerses(verseText) ? verseText : '',
    };
}

/** The two sides of a record's `{recordName}.{address}`, or null. */
function splitLocator(locator: string): [string, string] | null {
    // A record's name can have dots in it, and an address can't.
    const dot = locator.lastIndexOf('.');
    return dot > 0 && dot < locator.length - 1
        ? [locator.slice(0, dot), locator.slice(dot + 1)]
        : null;
}

/**
 * Reads a link to Seed Bible, or null when it isn't a link to a passage, a
 * playlist, a reading plan, a Custom Branding or a person. A link to another
 * site could be a branding's own domain, which `lookUpLink` finds out.
 *
 * Only what's listed here is kept, so a link's one-time parts, like an offer
 * to claim a branding, never end up on a website.
 */
export function parseSeedBibleLink(text: string): ParsedLink | null {
    const trimmed = text.trim();
    let url: URL;
    try {
        url = new URL(
            /^[a-z][a-z\d+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`
        );
    } catch {
        return null;
    }
    if (!/^https?:$/.test(url.protocol) || !url.hostname.includes('.')) {
        return null;
    }
    const isSeedBible = SEED_BIBLE_HOSTS.has(url.hostname);
    const params = url.searchParams;
    const segments = url.pathname
        .split('/')
        .filter(Boolean)
        .map((segment) => {
            try {
                return decodeURIComponent(segment);
            } catch {
                return segment;
            }
        });
    // The front page: `/`, `/{lang}` or `/{lang}/today`.
    const isFrontPage =
        segments.length <= 1 ||
        (segments.length === 2 && segments[1] === 'today');
    const branding = params.get('customization');
    const link: ParsedLink = {
        origin: isSeedBible ? SEED_BIBLE_ORIGIN : `https://${url.host}`,
        page: null,
        passage: null,
        translation: '',
        lang: (isFrontPage && segments[0]) || params.get('lang'),
        branding: branding && splitLocator(branding) ? branding : null,
    };

    const [first, second, third, fourth] = segments;
    const pathKind =
        second === 'playlist'
            ? 'playlist'
            : second === 'reading-plan'
              ? 'readingPlan'
              : null;
    if (pathKind && third && splitLocator(third)) {
        const slug = fourth && fourth !== '-' ? fourth : '';
        return {
            ...link,
            lang: first!,
            page: { kind: pathKind, locator: third, slug, lang: first! },
        };
    }
    for (const kind of ['playlist', 'readingPlan'] as const) {
        const locator = params.get(kind);
        if (locator && splitLocator(locator)) {
            return {
                ...link,
                page: { kind, locator, slug: '', lang: link.lang },
            };
        }
    }

    const friend = params.get('addFriend')?.trim();
    if (friend) {
        return USER_ID.test(friend)
            ? {
                  ...link,
                  page: { kind: 'friend', userId: friend.toLowerCase() },
              }
            : null;
    }

    // `[/{lang}]/{translation}/{book}/{chapter}`
    if (segments.length === 3 || segments.length === 4) {
        const [chapter, book, translation, lang] = [...segments].reverse();
        const passage = passageOf(book, chapter, params.get('verse'));
        if (passage) {
            return {
                ...link,
                passage,
                translation: translation!,
                lang: lang ?? link.lang,
            };
        }
    }
    const passage = passageOf(
        params.get('book'),
        params.get('chapter'),
        params.get('verse')
    );
    if (passage) {
        return {
            ...link,
            passage,
            translation:
                params.get('translation') ?? params.get('translationId') ?? '',
        };
    }
    // The front page, which is worth linking to only in someone's branding.
    return isFrontPage && (link.branding || !isSeedBible) ? link : null;
}

/** Why a link can't be used, in words for the person who pasted it. */
export class LinkProblem extends Error {}

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json =>
    typeof value === 'object' && value !== null;
const textOf = (value: unknown) =>
    (typeof value === 'string' && value.replace(/\s+/g, ' ').trim()) || null;

/** An answer from Seed Bible's records, or null when there's nothing there. */
async function read(
    path: string,
    params: Record<string, string>,
    fetchImpl: typeof fetch
): Promise<Json | null> {
    const response = await fetchImpl(
        `${RECORDS}/${path}?${new URLSearchParams(params)}`,
        { credentials: 'omit', signal: AbortSignal.timeout(TIMEOUT_MS) }
    );
    if (response.status === 404 || response.status === 403) {
        return null;
    }
    const body: unknown = await response.json();
    if (!response.ok || !isObject(body) || body.success !== true) {
        throw new Error(`Seed Bible answered ${response.status}`);
    }
    return body;
}

async function readRecord(
    [recordName, address]: [string, string],
    fetchImpl: typeof fetch
): Promise<Json | null> {
    const body = await read('records/data', { recordName, address }, fetchImpl);
    return isObject(body?.data) ? body.data : null;
}

/** The Custom Branding a website's domain shows, or null. */
async function brandingOfDomain(
    hostname: string,
    fetchImpl: typeof fetch
): Promise<string | null> {
    const domain = await read('domains', { hostname }, fetchImpl);
    const config = domain?.appConfig;
    const locator = isObject(config) ? textOf(config.customization) : null;
    // As in seed-bible's server/customDomains.ts: a domain only shows a
    // branding of the studio that owns it.
    return locator && splitLocator(locator)?.[0] === domain?.studioId
        ? locator
        : null;
}

/** An image's address, if a page on `https:` can show it. */
function imageUrlOf(value: unknown): string | null {
    try {
        const url = new URL(textOf(value) ?? '');
        return url.protocol === 'https:' ? url.href : null;
    } catch {
        return null;
    }
}

/** The logo and colours of a Custom Branding's light and dark themes. */
function looksOf(record: Json): Pick<LinkedContent, 'logo' | 'colours'> {
    const themes = (
        Array.isArray(record.variants) ? record.variants : []
    ).filter(isObject);
    const byId = (id: unknown) => themes.find((theme) => theme.id === id);
    const usual = byId(record.defaultVariantId) ?? themes[0];
    const isLight = (theme: Json) => (theme.baseTheme ?? 'light') === 'light';
    const light =
        byId(record.defaultLightVariantId) ??
        (usual && isLight(usual) ? usual : undefined);
    const dark =
        byId(record.defaultDarkVariantId) ??
        (usual && !isLight(usual) ? usual : undefined);

    const coloursOf = (theme: Json | undefined, base: Palette) =>
        theme && isObject(theme.themes) ? paletteOf(theme.themes, base) : null;
    const lightColours = coloursOf(light, LIGHT);
    const darkColours = coloursOf(dark, DARK);
    const either = lightColours ?? darkColours;

    const logo = imageUrlOf(record.logoUrl);
    const logoOf = (theme: Json | undefined) =>
        imageUrlOf(theme?.logoUrl) ?? logo;
    const lightLogo = logoOf(light ?? dark);
    const darkLogo = logoOf(dark ?? light);
    const url = lightLogo ?? darkLogo;
    return {
        logo: url ? { url, darkUrl: darkLogo !== url ? darkLogo : null } : null,
        // A theme without colours of its own looks like Seed Bible's. Where
        // there's no such theme, everyone gets the other one.
        colours: either && {
            light: lightColours ?? (light ? LIGHT : either),
            dark: darkColours ?? (dark ? DARK : either),
        },
    };
}

async function lookUpBranding(locator: string, fetchImpl: typeof fetch) {
    let record = await readRecord(splitLocator(locator)!, fetchImpl);
    // One that was moved leaves a note saying where it went.
    const moved = record?.movedTo;
    if (isObject(moved)) {
        const [name, id] = [textOf(moved.recordName), textOf(moved.id)];
        record = name && id ? await readRecord([name, id], fetchImpl) : null;
    }
    if (!record) {
        throw new LinkProblem(
            'We couldn’t find the Custom Branding in that link. Check the link, or whether it was deleted.'
        );
    }
    const about = isObject(record.about) ? record.about : {};
    return {
        words: {
            name: textOf(record.name),
            description: textOf(about.description),
        },
        looks: looksOf(record),
    };
}

const PAGE_NAMES = { playlist: 'playlist', readingPlan: 'reading plan' };

async function lookUpPage(
    page: LinkedPage,
    fetchImpl: typeof fetch
): Promise<Pick<LinkedContent, 'name' | 'description' | 'image'>> {
    const imageOf = (
        value: unknown,
        style: LinkedImage['style']
    ): LinkedImage | null => {
        const url = imageUrlOf(value);
        return url ? { url, style } : null;
    };
    if (page.kind === 'friend') {
        const profile = await readRecord([page.userId, 'profile'], fetchImpl);
        const name = textOf(profile?.name);
        if (!name) {
            throw new LinkProblem(
                'We couldn’t find a name for the person in that friend link. They need to add one to their Seed Bible profile first.'
            );
        }
        return {
            name,
            description: null,
            image: imageOf(profile?.pictureUrl, 'round'),
        };
    }
    const kind = PAGE_NAMES[page.kind];
    const record = await readRecord(splitLocator(page.locator)!, fetchImpl);
    if (!record) {
        throw new LinkProblem(
            `We couldn’t find that ${kind}. Check the link, or whether it’s private or was deleted.`
        );
    }
    if (record.status === 'draft') {
        throw new LinkProblem(
            `That ${kind} is still a draft. Finish it in Seed Bible, then paste its link again.`
        );
    }
    return {
        name: textOf(record.title),
        description: textOf(record.description),
        image: imageOf(record.heroImageUrl, 'cover'),
    };
}

/**
 * Finds the words to show for what a link opens, from Seed Bible's public
 * records. Null when it's only a passage. Throws a `LinkProblem` when there's
 * nothing to link to, and any other error when it couldn't be looked up.
 */
export async function lookUpLink(
    link: ParsedLink,
    fetchImpl: typeof fetch = fetch
): Promise<LinkedContent | null> {
    const { origin, page } = link;
    const isOwnDomain = origin !== SEED_BIBLE_ORIGIN;
    const locator = isOwnDomain
        ? await brandingOfDomain(new URL(origin).hostname, fetchImpl)
        : link.branding;
    if (isOwnDomain && !locator) {
        throw new LinkProblem(
            'That isn’t a link to Seed Bible. Copy one from Seed Bible’s share button, or from your browser’s address bar.'
        );
    }
    if (!page && !locator) {
        return null;
    }
    const [content, branding] = await Promise.all([
        page
            ? lookUpPage(page, fetchImpl)
            : { name: null, description: null, image: null },
        locator ? lookUpBranding(locator, fetchImpl) : null,
    ]);
    return {
        origin,
        page,
        ...content,
        logo: branding?.looks.logo ?? null,
        colours: branding?.looks.colours ?? null,
        branding: branding && {
            locator: isOwnDomain ? null : locator,
            record: locator,
            ...branding.words,
        },
    };
}
