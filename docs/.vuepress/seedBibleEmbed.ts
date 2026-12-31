// Writes the code that links a website to Seed Bible, for the widget builder
// (components/SeedBibleWidgetBuilder.vue). `widget.js` and its `data-*`
// attributes are documented in seed-bible's docs/website-widget.md, and the
// link's parameters in its docs/integration-reference.md.

import { DARK, inkOn, LIGHT, mix, type Palette } from './seedBibleColours';
import type { LinkedContent } from './seedBibleLink';

export type Colour = 'black' | 'white' | 'both';

export interface Passage {
    /** The book's USFM code, like "ROM". */
    book: string;
    chapter: number;
    /** The verses to highlight, like "28" or "1-4,9", or empty. */
    verses: string;
}

export interface Extension {
    set: string;
    id: string;
    /** Handed to the extension when it opens, or empty. */
    state: string;
}

interface Target {
    passage: Passage | null;
    /** The translation's ID, or empty for the visitor's own. */
    translation: string;
    /** What a pasted link opens, if it's more than a passage. */
    linked: LinkedContent | null;
    extension: Extension | null;
    /** Whether it grows from the icon, or is simply there. */
    animated: boolean;
    /** The card's own words, or empty for the usual ones. */
    heading: string;
    message: string;
}

export interface HtmlOptions extends Target {
    /** The `corner` ones float in the bottom-right corner of the window. */
    layout: 'badge' | 'card' | 'icon' | 'text' | 'corner-card' | 'corner-icon';
    /**
     * The badge's colour. "both" follows the visitor's light/dark setting,
     * except on a card or in a Custom Branding's colours, whose inline styles
     * can't.
     */
    colour: Colour;
    /**
     * The language to open the passage in, or empty for the visitor's own.
     * With one, Seed Bible redirects the link permanently to the chapter's own
     * address, which search engines count more surely than the temporary
     * redirect they get when the language depends on the visitor.
     */
    lang: string;
    /** The words of a text link, or empty for the usual ones. */
    linkText: string;
    /** The usual words, in the page's language. */
    words: EmbedWords;
    /** The book's name in the page's language: see `passageName`. */
    bookName?: string | null;
}

export interface ScriptOptions extends Target {
    layout: 'widget' | 'inline' | 'icon-widget' | 'icon-inline';
    theme: '' | 'light' | 'dark';
    /** The language to use, or empty to match the page it's on. */
    lang: string;
    /** The usual words, in that language or English. */
    words: EmbedWords;
}

export const SEED_BIBLE = 'https://seedbible.org/';
/** Where this site serves the badges. Other sites embed them from here. */
export const BADGES_URL = 'https://bible.helloao.org/docs/badges/';

const BADGES = {
    open: 'open-in-seed-bible',
    add: 'add-to-seed-bible',
    icon: 'seed-bible-icon',
    roundIcon: 'seed-bible-icon-round',
    mark: 'seed-bible-mark',
    arrow: 'arrow',
};

export const BOOKS: readonly { id: string; name: string; chapters: number }[] =
    [
        { id: 'GEN', name: 'Genesis', chapters: 50 },
        { id: 'EXO', name: 'Exodus', chapters: 40 },
        { id: 'LEV', name: 'Leviticus', chapters: 27 },
        { id: 'NUM', name: 'Numbers', chapters: 36 },
        { id: 'DEU', name: 'Deuteronomy', chapters: 34 },
        { id: 'JOS', name: 'Joshua', chapters: 24 },
        { id: 'JDG', name: 'Judges', chapters: 21 },
        { id: 'RUT', name: 'Ruth', chapters: 4 },
        { id: '1SA', name: '1 Samuel', chapters: 31 },
        { id: '2SA', name: '2 Samuel', chapters: 24 },
        { id: '1KI', name: '1 Kings', chapters: 22 },
        { id: '2KI', name: '2 Kings', chapters: 25 },
        { id: '1CH', name: '1 Chronicles', chapters: 29 },
        { id: '2CH', name: '2 Chronicles', chapters: 36 },
        { id: 'EZR', name: 'Ezra', chapters: 10 },
        { id: 'NEH', name: 'Nehemiah', chapters: 13 },
        { id: 'EST', name: 'Esther', chapters: 10 },
        { id: 'JOB', name: 'Job', chapters: 42 },
        { id: 'PSA', name: 'Psalms', chapters: 150 },
        { id: 'PRO', name: 'Proverbs', chapters: 31 },
        { id: 'ECC', name: 'Ecclesiastes', chapters: 12 },
        { id: 'SNG', name: 'Song of Solomon', chapters: 8 },
        { id: 'ISA', name: 'Isaiah', chapters: 66 },
        { id: 'JER', name: 'Jeremiah', chapters: 52 },
        { id: 'LAM', name: 'Lamentations', chapters: 5 },
        { id: 'EZK', name: 'Ezekiel', chapters: 48 },
        { id: 'DAN', name: 'Daniel', chapters: 12 },
        { id: 'HOS', name: 'Hosea', chapters: 14 },
        { id: 'JOL', name: 'Joel', chapters: 3 },
        { id: 'AMO', name: 'Amos', chapters: 9 },
        { id: 'OBA', name: 'Obadiah', chapters: 1 },
        { id: 'JON', name: 'Jonah', chapters: 4 },
        { id: 'MIC', name: 'Micah', chapters: 7 },
        { id: 'NAM', name: 'Nahum', chapters: 3 },
        { id: 'HAB', name: 'Habakkuk', chapters: 3 },
        { id: 'ZEP', name: 'Zephaniah', chapters: 3 },
        { id: 'HAG', name: 'Haggai', chapters: 2 },
        { id: 'ZEC', name: 'Zechariah', chapters: 14 },
        { id: 'MAL', name: 'Malachi', chapters: 4 },
        { id: 'MAT', name: 'Matthew', chapters: 28 },
        { id: 'MRK', name: 'Mark', chapters: 16 },
        { id: 'LUK', name: 'Luke', chapters: 24 },
        { id: 'JHN', name: 'John', chapters: 21 },
        { id: 'ACT', name: 'Acts', chapters: 28 },
        { id: 'ROM', name: 'Romans', chapters: 16 },
        { id: '1CO', name: '1 Corinthians', chapters: 16 },
        { id: '2CO', name: '2 Corinthians', chapters: 13 },
        { id: 'GAL', name: 'Galatians', chapters: 6 },
        { id: 'EPH', name: 'Ephesians', chapters: 6 },
        { id: 'PHP', name: 'Philippians', chapters: 4 },
        { id: 'COL', name: 'Colossians', chapters: 4 },
        { id: '1TH', name: '1 Thessalonians', chapters: 5 },
        { id: '2TH', name: '2 Thessalonians', chapters: 3 },
        { id: '1TI', name: '1 Timothy', chapters: 6 },
        { id: '2TI', name: '2 Timothy', chapters: 4 },
        { id: 'TIT', name: 'Titus', chapters: 3 },
        { id: 'PHM', name: 'Philemon', chapters: 1 },
        { id: 'HEB', name: 'Hebrews', chapters: 13 },
        { id: 'JAS', name: 'James', chapters: 5 },
        { id: '1PE', name: '1 Peter', chapters: 5 },
        { id: '2PE', name: '2 Peter', chapters: 3 },
        { id: '1JN', name: '1 John', chapters: 5 },
        { id: '2JN', name: '2 John', chapters: 1 },
        { id: '3JN', name: '3 John', chapters: 1 },
        { id: 'JUD', name: 'Jude', chapters: 1 },
        { id: 'REV', name: 'Revelation', chapters: 22 },
    ];

/**
 * What a link says in one language. `{{name}}` stands for "Seed Bible", and
 * `{{passage}}`, or `{{bookName}} {{chapterNumber}}`, for the passage. Every language but English is written by
 * seed-bible/generate-badges.mjs from Seed Bible's translation files.
 */
export interface EmbedWords {
    open: string;
    add: string;
    openShort: string;
    addShort: string;
    readBible: string;
    readChapter: string;
    readPassage: string;
    readNamedPassage: string;
    description: string;
    addOurExtension: string;
    dismiss: string;
    playlist: string;
    readingPlan: string;
    /** `{{name}}` is the person here, and `{{brand}}` is Seed Bible. */
    addFriend: string;
    friendDescription: string;
    rightToLeft: boolean;
    /** Where this language's badges are, in `BADGES_URL`. */
    badges: { folder: string; openWidth: number; addWidth: number };
}

export interface EmbedLanguage {
    /** Seed Bible's code for the language. */
    id: string;
    name: string;
    /** Missing until Seed Bible's translation has all of them. */
    words?: EmbedWords;
}

export const ENGLISH: EmbedWords = {
    open: 'Open in {{name}}',
    add: 'Add to {{name}}',
    openShort: 'Open',
    addShort: 'Add',
    readBible: 'Read the Bible',
    readChapter: 'Read {{bookName}} {{chapterNumber}}',
    readPassage: 'Read this passage',
    readNamedPassage: 'Read {{passage}} in Seed Bible',
    description:
        'Seed Bible is a free, open-source Bible reader and study tool.',
    addOurExtension: 'Add our extension to Seed Bible',
    dismiss: 'Dismiss',
    playlist: 'A Bible reading playlist on Seed Bible.',
    readingPlan: 'A Bible reading plan on Seed Bible.',
    addFriend: 'Add {{name}} as a friend',
    friendDescription: '{{name}} wants to be your friend on {{brand}}',
    rightToLeft: false,
    badges: { folder: '', openWidth: 194, addWidth: 194 },
};

/**
 * The Bible that Seed Bible opens by default in each language that has one
 * (its managers/defaultTranslation.ts), for the names it gives the books.
 */
export const DEFAULT_BIBLES: Partial<Record<string, string>> = {
    am: 'amh_amh',
    ar: 'ARBNAV',
    bn: 'ben_ocv',
    es: 'spa_onbv',
    fa: 'pes_opcb',
    fr: 'fra_ncl',
    hi: 'hin_cvb',
    ind: 'ind_ayt',
    ja: 'jpn_loc',
    ko: 'kor_old',
    ne: 'npi_ncb',
    pt: 'por_onbv',
    ru: 'rus_syn',
    sw: 'swh_onmm',
    tr: 'tur_ytc',
    ug: 'uig_ara',
    uk: 'ukr_ufb',
    ur: 'urd_oucv',
    vi: 'vie_vcb',
    zh: 'cmn_cbt',
};

const escapeHtml = (text: string) =>
    text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

/** Whether `verses` reads as verses: "16", "1-4" or "1-4,9". */
export const areVerses = (verses: string) =>
    /^\d+(-\d+)?(,\d+(-\d+)?)*$/.test(verses.replace(/\s+/g, ''));

/** Whether an extension's details are enough to offer it. */
export function isExtensionComplete({ set, id }: Extension): boolean {
    try {
        return new URL(set.trim()).protocol === 'https:' && id.trim() !== '';
    } catch {
        return false;
    }
}

const nameOfBook = (book: string, bookName: string | null | undefined) => {
    if (bookName !== undefined) {
        return bookName;
    }
    // The book is Psalms, but a chapter of it is "Psalm 23".
    return book === 'PSA'
        ? 'Psalm'
        : (BOOKS.find(({ id }) => id === book)?.name ?? null);
};

const chapterAndVerses = (chapter: number, verses: string) => {
    const range = verses.replace(/\s+/g, '');
    return `${chapter}${range && `:${range}`}`;
};

/** "Read Romans 8:1-4", as the script's card says it. */
function passageHeading(
    { book, chapter, verses }: Passage,
    words: EmbedWords,
    bookName: string | null | undefined
): string {
    const name = nameOfBook(book, bookName);
    return name
        ? words.readChapter
              .replace('{{chapterNumber}}', chapterAndVerses(chapter, verses))
              .replace('{{bookName}}', () => name)
        : words.readPassage;
}

/**
 * "Romans 8:1-4", or null when the book has no name in the page's language.
 * `bookName` is that name, or undefined for the English one.
 */
export function passageName(
    { book, chapter, verses }: Passage,
    bookName: string | null | undefined
): string | null {
    const name = nameOfBook(book, bookName);
    return name ? `${name} ${chapterAndVerses(chapter, verses)}` : null;
}

const SEED_BIBLE_NAME = 'Seed Bible';

/**
 * What to call Seed Bible: "Grace Church Bible" in that Custom Branding, as in
 * the app's own tutorial. One named "… Bible" isn't given a second "Bible".
 */
export function brandName(linked: LinkedContent | null | undefined): string {
    const name = linked?.branding?.name;
    if (!name) {
        return SEED_BIBLE_NAME;
    }
    return shorten(
        /\bbible$/i.test(name) ? name : `${name} Bible`,
        MAX_NAME_LENGTH
    );
}

/** A phrase that has "Seed Bible" or `{{name}}` in it, with that name. */
const withName = (phrase: string, linked: LinkedContent | null | undefined) =>
    phrase.replace(/{{name}}|Seed Bible/g, () => brandName(linked));

/** How long the script lets its card's words be, so both cards look alike. */
export const MAX_HEADING_LENGTH = 60;
export const MAX_MESSAGE_LENGTH = 140;
const MAX_NAME_LENGTH = 60;
/** Past this, a name is smaller so that it fits on one line of the card. */
const LONG_NAME_LENGTH = 20;

function shorten(text: string, maxLength: number): string {
    const characters = [...text];
    if (characters.length <= maxLength) {
        return text;
    }
    // Room for the "…", and back to the last whole word.
    const cut = characters.slice(0, maxLength - 1).join('');
    const lastSpace = cut.lastIndexOf(' ');
    return `${lastSpace > 0 ? cut.slice(0, lastSpace) : cut}…`;
}

/**
 * The words for what a pasted link opens. Null where it has none of its own,
 * so the usual ones do.
 */
function linkedWords(
    { linked, passage }: Pick<Target, 'linked' | 'passage'>,
    words: EmbedWords,
    isScript = false
): { heading: string | null; message: string | null } {
    const { page, name, description, branding } = linked ?? {};
    let heading: string | null = null;
    let message: string | null = null;
    // The script brings the branding's current name with it, so words of ours
    // with a copy of it would be out of date once it changes.
    const isNameLive = isScript && Boolean(branding?.record);
    if (page?.kind === 'friend') {
        if (name) {
            const brand = brandName(linked);
            heading = words.addFriend.replace('{{name}}', () => name);
            message = isNameLive
                ? null
                : words.friendDescription.replace(
                      /{{(name|brand)}}/g,
                      (_, key) => (key === 'name' ? name : brand)
                  );
        }
    } else if (page) {
        heading = name ?? null;
        message =
            description ??
            (isNameLive ? null : withName(words[page.kind], linked));
    } else if (branding) {
        const name = isNameLive ? null : branding.name;
        // The heading is the passage's, if there is one.
        heading = passage ? null : name;
        message = passage ? name : branding.description;
    }
    return {
        heading: heading && shorten(heading, MAX_HEADING_LENGTH),
        message: message && shorten(message, MAX_MESSAGE_LENGTH),
    };
}

/** What the card says, unless the site writes its own. */
export function defaultCardWords(
    options: Pick<
        HtmlOptions,
        'passage' | 'linked' | 'extension' | 'words' | 'bookName'
    > & { isScript?: boolean }
): { heading: string; message: string } {
    const { passage, linked, extension, words, bookName, isScript } = options;
    if (extension) {
        return {
            heading: withName(words.addOurExtension, linked),
            message: withName(words.description, linked),
        };
    }
    const { heading, message } = linkedWords(options, words, isScript);
    return {
        heading:
            heading ??
            (passage
                ? passageHeading(passage, words, bookName)
                : words.readBible),
        message: message ?? withName(words.description, linked),
    };
}

/** The words of a text link, unless the site writes its own. */
export function defaultLinkText({
    passage,
    linked,
    extension,
    words,
    bookName,
}: Pick<
    HtmlOptions,
    'passage' | 'linked' | 'extension' | 'words' | 'bookName'
>): string {
    if (extension) {
        return withName(words.addOurExtension, linked);
    }
    const { heading } = linkedWords({ linked, passage }, words);
    if (heading) {
        return heading;
    }
    const name = passage && passageName(passage, bookName);
    return name
        ? withName(words.readNamedPassage, linked).replace(
              '{{passage}}',
              () => name
          )
        : withName(words.open, linked);
}

function buildLink({
    passage,
    translation,
    linked,
    extension,
    lang,
}: Pick<
    HtmlOptions,
    'passage' | 'translation' | 'linked' | 'extension' | 'lang'
>): string {
    const url = new URL(linked?.origin ?? SEED_BIBLE);
    const params = url.searchParams;
    const page = linked?.page;
    if (page?.kind === 'friend') {
        params.set('addFriend', page.userId);
    } else if (page) {
        // Its own address, which has the language in it.
        const segment = page.kind === 'playlist' ? 'playlist' : 'reading-plan';
        url.pathname = [
            lang || page.lang || 'en',
            segment,
            page.locator,
            page.slug,
        ]
            .filter(Boolean)
            .map(encodeURIComponent)
            .join('/');
    }
    if (passage) {
        params.set('book', passage.book);
        params.set('chapter', String(passage.chapter));
        const verses = passage.verses.replace(/\s+/g, '');
        if (verses) {
            params.set('verse', verses);
        }
        if (translation.trim()) {
            params.set('translation', translation.trim());
        }
    }
    // The front page is in English anyway.
    if (lang && url.pathname === '/' && (passage || linked || lang !== 'en')) {
        params.set('lang', lang);
    }
    if (linked?.branding?.locator) {
        params.set('customization', linked.branding.locator);
    }
    if (extension) {
        const id = extension.id.trim();
        params.set('extensionSet', extension.set.trim());
        params.set(`autoinstall-${id}`, 'true');
        if (extension.state) {
            params.set(`launch-${id}`, extension.state);
        }
    }
    return url.href;
}

const STILL = '(prefers-reduced-motion: reduce)';

/**
 * A logo pops up whole, so what follows needn't wait as long as it does for
 * Seed Bible's mark to grow.
 */
const timing = (hasLogo: boolean) => {
    const wait = hasLogo ? 0.6 : 1.05;
    return {
        wait,
        after: (seconds: number) => Number((wait + seconds).toFixed(2)),
        pop: hasLogo
            ? `
  .seed-bible-logo { animation: seed-bible-pop .4s cubic-bezier(.34,1.56,.64,1) .1s backwards }`
            : '',
    };
};

const POP =
    '@keyframes seed-bible-pop { from { opacity: 0; transform: scale(.4) } }';

/**
 * The card's animation, which is the script's: the mark grows in a box in the
 * corner, the box widens to the bar along the bottom, and the card rises from
 * it. The timings are those of Seed Bible's widget/widgetCore.ts. Everything
 * else about the card is inline, so a website editor that removes this leaves
 * the finished card.
 */
const cardAnimation = (rightToLeft: boolean, hasLogo: boolean) => {
    const { wait, after, pop } = timing(hasLogo);
    const from = hasLogo
        ? rightToLeft
            ? '-2px'
            : 'calc(100% - 34px)'
        : rightToLeft
          ? '-7px'
          : 'calc(100% - 39px)';
    return `@media (prefers-reduced-motion: no-preference) {
  .seed-bible-card { animation: seed-bible-fade .15s ease-out backwards, seed-bible-open 1s ${wait}s backwards }
  .seed-bible-mark { position: relative; animation: seed-bible-slide .55s cubic-bezier(.65,0,.2,1) ${wait}s backwards }
  .seed-bible-words, .seed-bible-arrow { animation: seed-bible-fade .35s ease-out ${after(0.4)}s backwards }${pop}
}
@keyframes seed-bible-fade { from { opacity: 0 } }
@keyframes seed-bible-slide { from { inset-inline-start: ${from} } to { inset-inline-start: 0 } }
@keyframes seed-bible-open {
  0% { clip-path: inset(calc(100% - 60px) 0 0 calc(100% - 64px) round 13px); animation-timing-function: cubic-bezier(.65,0,.2,1) }
  55% { clip-path: inset(calc(100% - 60px) 0 0 0 round 13px); animation-timing-function: cubic-bezier(.2,.8,.2,1) }
  100% { clip-path: inset(-40px round 13px) }
}`;
};

/**
 * On a phone the corner card is a slim bar, like the script's, so it covers
 * less of the page. `!important` is what beats the inline styles.
 */
const SLIM_BAR = `@media (max-width: 600px) {
  .seed-bible-card[open] { display: flex; align-items: center }
  .seed-bible-top { flex: 1; align-items: center; min-width: 0; padding: 10px 12px !important }
  .seed-bible-top img { width: 36px !important; height: 36px !important }
  .seed-bible-top a { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; font-size: 14px !important }
  .seed-bible-message, .seed-bible-words, .seed-bible-mark, .seed-bible-arrow { display: none !important }
  .seed-bible-short, .seed-bible-brand { display: block !important }
  .seed-bible-bar { flex: none; min-height: 44px; box-sizing: border-box; padding: 0 18px !important; border-radius: 10px !important }
  .seed-bible-brand { overflow: hidden; text-overflow: ellipsis; white-space: nowrap }
  .seed-bible-close { position: static !important }
}`;

/** The bar widens from its icon instead. */
const slimBarAnimation = (rightToLeft: boolean) =>
    `@media (max-width: 600px) and (prefers-reduced-motion: no-preference) {
  .seed-bible-card { animation-name: seed-bible-fade, seed-bible-widen; animation-duration: .15s, .55s; animation-timing-function: ease-out, cubic-bezier(.65,0,.2,1) }
  .seed-bible-picture { animation: seed-bible-pop .4s cubic-bezier(.34,1.56,.64,1) .1s backwards }
}
@keyframes seed-bible-widen {
  from { clip-path: inset(calc(50% - 18px) ${rightToLeft ? '13px' : 'calc(100% - 49px)'} calc(50% - 18px) ${rightToLeft ? 'calc(100% - 49px)' : '13px'} round 8px) }
  to { clip-path: inset(-40px round 13px) }
}`;

/**
 * For a link or card that floats in the corner. If a website editor removes
 * it, the card or icon shows where it was pasted.
 */
const CORNER =
    'position: fixed; inset: auto 16px 16px auto; z-index: 2147483000';

/** A Custom Branding's colours for the chosen background, if it has any. */
const coloursFor = ({
    linked,
    colour,
}: Pick<HtmlOptions, 'linked' | 'colour'>): Palette | null =>
    linked?.colours?.[colour === 'white' ? 'dark' : 'light'] ?? null;

const image = (
    file: string,
    width: number,
    height: number,
    { alt = '', style = '', attributes = '' } = {}
) =>
    `<img${attributes} src="${BADGES_URL}${file}.svg" alt="${escapeHtml(alt)}" width="${width}" height="${height}" style="display: block; flex: none; width: ${width}px; height: ${height}px; margin: 0${style}">`;

/**
 * Draws one of our images. When animated, it grows, except for those who want
 * less motion. `named` gives the class of a part that moves.
 */
const drawer =
    (animated: boolean, named: (part: string) => string) =>
    (
        file: string,
        width: number,
        height: number,
        { part = '', alt = '' } = {}
    ) => {
        const attributes = part && named(part);
        return animated
            ? [
                  `<picture${attributes} style="flex: none">`,
                  `  <source media="${STILL}" srcset="${BADGES_URL}${file}.svg">`,
                  `  ${image(`${file}-animated`, width, height, { alt })}`,
                  '</picture>',
              ]
            : [image(file, width, height, { alt, attributes })];
    };

/** "Open in" over "Seed Bible", say. */
function badgeWords(
    {
        extension,
        words,
        linked,
    }: Pick<HtmlOptions, 'extension' | 'words' | 'linked'>,
    named: (part: string) => string
): string[] {
    // The words go above the name or below it, wherever the language does.
    const [above = '', below = ''] = (extension ? words.add : words.open)
        .split('{{name}}')
        .map((part) => part.trim());
    const small = (part: string) =>
        part && `<span style="font-size: 12px">${escapeHtml(part)}</span>`;
    return [
        `<span${named('words')} style="display: flex; flex-direction: column; gap: 1px; line-height: 1.2">`,
        ...[
            small(above),
            `<span${named('name')} style="font-size: ${brandName(linked).length > LONG_NAME_LENGTH ? 15 : 19}px; font-weight: 700; line-height: 1.15; letter-spacing: -0.02em">${escapeHtml(brandName(linked))}</span>`,
            small(below),
        ]
            .filter(Boolean)
            .map((line) => `  ${line}`),
        '</span>',
    ];
}

const FONT = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";

const logoUrl = (
    { url, darkUrl }: NonNullable<LinkedContent['logo']>,
    isDark: boolean
) => (isDark && darkUrl) || url;

const picture = (
    url: string,
    size: number,
    look: string,
    { alt = '', attributes = '' } = {}
) =>
    `<img${attributes} src="${escapeHtml(url)}" alt="${escapeHtml(alt)}" width="${size}" height="${size}" referrerpolicy="no-referrer" style="display: block; flex: none; box-sizing: border-box; width: ${size}px; height: ${size}px; margin: 0; ${look}">`;

/** The card's picture: a cover, a photo or else the logo. */
function pictureOf(
    { image, logo }: LinkedContent,
    isDark: boolean,
    attributes: string
): string | null {
    if (image) {
        const look = { cover: '9px', round: '50%' }[image.style];
        return picture(
            image.url,
            44,
            `border-radius: ${look}; object-fit: cover`,
            { attributes }
        );
    }
    return logo
        ? picture(logoUrl(logo, isDark), 44, 'object-fit: contain', {
              attributes,
          })
        : null;
}

/** The logo on a button, on the colour it was made for. */
const logoTile = (
    url: string,
    background: string,
    named: (part: string) => string
) => [
    `<span${named('mark')} style="flex: none">`,
    `  ${picture(url, 36, `padding: 4px; border-radius: 8px; background: ${background}; object-fit: contain`, { attributes: named('logo') })}`,
    '</span>',
];

/** The script's card, in plain HTML with its styles inline. */
function buildCard(options: HtmlOptions, href: string): string {
    const { extension, words, animated } = options;
    const inCorner = options.layout === 'corner-card';
    // A white badge is for a dark page, so its card is dark too.
    const isDark = options.colour === 'white';
    const colours = coloursFor(options);
    const { background, text, button, buttonText } =
        colours ?? (isDark ? DARK : LIGHT);
    const [muted, border] = colours
        ? [mix(text, background, 0.25), mix(text, background, 0.8)]
        : isDark
          ? ['#bdbdbd', '#3f3f3f']
          : ['#575757', '#dadada'];
    const usual = defaultCardWords(options);
    const heading = options.heading.trim() || usual.heading;
    const message = options.message.trim() || usual.message;
    const named = (name: string) =>
        animated || inCorner ? ` class="seed-bible-${name}"` : '';
    const ink = inkOn(button);
    const draw = drawer(animated, named);
    const linked = options.linked;
    const logo = linked?.logo ?? null;
    const topPicture =
        linked &&
        pictureOf(
            extension ? { ...linked, image: null } : linked,
            isDark,
            named('picture')
        );
    const icon = `${BADGES.icon}-${isDark ? 'white' : 'black'}`;
    const top = topPicture
        ? [topPicture]
        : // Only the slim bar starts from this one.
          inCorner
          ? draw(icon, 44, 44)
          : [image(icon, 44, 44)];
    const css = [
        animated && cardAnimation(words.rightToLeft, logo !== null),
        inCorner && SLIM_BAR,
        inCorner && animated && slimBarAnimation(words.rightToLeft),
        animated && (logo || topPicture) && POP,
    ].filter(Boolean);
    // A dialog can be closed without a script. This one is open from the
    // start, and leaves the rest of the page usable.
    const tag = inCorner
        ? `dialog open aria-label="${escapeHtml(heading)}"`
        : 'div';
    const placement = inCorner
        ? `${CORNER}; width: calc(100% - 32px); height: auto; margin: 0; padding: 0; `
        : '';
    return [
        ...(css.length ? ['<style>', ...css, '</style>'] : []),
        `<${tag}${named('card')}${words.rightToLeft ? ' dir="rtl"' : ''} style="${placement}box-sizing: border-box; max-width: 360px; border: 1px solid ${border}; border-radius: 14px; background: ${background}; color: ${text}; font: 14px/1.4 ${FONT}; text-align: start; box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18)">`,
        `  <div${named('top')} style="display: flex; gap: 12px; padding: 16px${inCorner ? '; padding-inline-end: 44px' : ''}">`,
        ...top.map((line) => `    ${line}`),
        '    <div style="min-width: 0; overflow-wrap: anywhere">',
        // A link too, because search engines go by a link's own words.
        `      <a href="${href}" dir="auto" style="color: inherit; font-size: 16px; font-weight: 700; line-height: 1.25; text-decoration: none">${escapeHtml(heading)}</a>`,
        `      <div${named('message')} dir="auto" style="margin-top: 4px; color: ${muted}">${escapeHtml(message)}</div>`,
        // For the slim bar, whose button is too small for the name.
        // "Grace Church" needs no "Grace Church Bible" below it.
        ...(inCorner && !brandName(linked).startsWith(heading)
            ? [
                  `      <div class="seed-bible-brand" style="display: none; margin-top: 2px; color: ${muted}; font-size: 12px; font-weight: 600">${escapeHtml(brandName(options.linked))}</div>`,
              ]
            : []),
        '    </div>',
        '  </div>',
        `  <a${named('bar')} href="${href}" style="display: flex; align-items: center; gap: 14px; padding: 12px 16px; border-radius: 0 0 13px 13px; background: ${button}; color: ${buttonText}; text-decoration: none">`,
        ...[
            ...(logo
                ? logoTile(logoUrl(logo, isDark), background, named)
                : draw(`${BADGES.mark}-${ink}`, 47, 25, { part: 'mark' })),
            ...badgeWords(options, named),
        ].map((line) => `    ${line}`),
        ...(inCorner
            ? [
                  `    <span class="seed-bible-short" style="display: none; font-size: 15px; font-weight: 700">${escapeHtml(extension ? words.addShort : words.openShort)}</span>`,
              ]
            : []),
        `    <span${named('arrow')} style="flex: none; margin-inline-start: auto">${image(`${BADGES.arrow}-${ink}`, 18, 18, { style: words.rightToLeft ? '; transform: scaleX(-1)' : '' })}</span>`,
        '  </a>',
        ...(inCorner
            ? [
                  `  <form${named('close')} method="dialog" style="position: absolute; top: 4px; inset-inline-end: 4px; margin: 0">`,
                  `    <button aria-label="${escapeHtml(words.dismiss)}" style="width: 40px; height: 40px; margin: 0; padding: 0; border: 0; border-radius: 50%; background: transparent; color: ${muted}; font: 20px/1 system-ui, sans-serif; cursor: pointer">×</button>`,
                  '  </form>',
              ]
            : []),
        `</${inCorner ? 'dialog' : 'div'}>`,
    ].join('\n');
}

/** The script's animation of its badge and icon (widget/widgetCore.ts). */
const badgeAnimation = (isIcon: boolean, hasLogo: boolean) => {
    const { wait, after, pop } = timing(hasLogo);
    const box = 'seed-bible-box .25s cubic-bezier(.34,1.56,.64,1) backwards';
    const boxFrames =
        '@keyframes seed-bible-box { from { opacity: 0; transform: scale(.6) } }';
    const popFrames = hasLogo ? `\n${POP}` : '';
    if (isIcon) {
        return `@media (prefers-reduced-motion: no-preference) {
  .seed-bible-badge { animation: ${box} }${pop}
}
${boxFrames}${popFrames}`;
    }
    return `@media (prefers-reduced-motion: no-preference) {
  .seed-bible-badge { animation: ${box}, seed-bible-widen-badge .55s cubic-bezier(.65,0,.2,1) ${wait}s backwards }
  .seed-bible-badge .seed-bible-mark { position: relative; animation: seed-bible-slide-badge .55s cubic-bezier(.65,0,.2,1) ${wait}s backwards }
  .seed-bible-badge .seed-bible-words { animation: seed-bible-fade-badge .35s ease-out ${after(0.25)}s backwards }${pop}
}
${boxFrames}
@keyframes seed-bible-fade-badge { from { opacity: 0 } }
@keyframes seed-bible-slide-badge { from { inset-inline-start: calc(50% - ${hasLogo ? 17 : 22}px) } to { inset-inline-start: 0 } }
@keyframes seed-bible-widen-badge { from { clip-path: inset(0 calc(50% - 32px) round 10px) } to { clip-path: inset(0 0 round 10px) } }${popFrames}`;
};

/**
 * The badge or icon in a Custom Branding's colours and name. Our images of
 * them are only black or white, so this one is drawn with styles.
 */
function buildColouredBadge(
    options: HtmlOptions,
    href: string,
    { background, text, button, buttonText }: Palette,
    label: string
): string {
    const { animated, layout, words } = options;
    const isCorner = layout === 'corner-icon';
    const isIcon = isCorner || layout === 'icon';
    const named = (part: string) =>
        animated ? ` class="seed-bible-${part}"` : '';
    const draw = drawer(animated, named);
    const mark = `${BADGES.mark}-${inkOn(button)}`;
    const size = isCorner ? 56 : 48;
    const logo = options.linked?.logo;
    const url = logo && logoUrl(logo, options.colour === 'white');
    // A logo fills the icon, so that takes the colour it was made for.
    const box =
        isIcon && url
            ? `border: 1px solid ${mix(text, background, 0.8)}; background: ${background}`
            : `background: ${button}`;
    const style = [
        isCorner && CORNER,
        `display: inline-flex; align-items: center; ${isIcon ? 'justify-content: center' : 'gap: 14px'}; box-sizing: border-box`,
        isIcon
            ? `width: ${size}px; height: ${size}px`
            : 'min-height: 64px; max-width: 100%; padding-block: 8px; padding-inline: 18px 20px',
        `border-radius: ${isCorner ? '50%' : '10px'}; ${box}; color: ${buttonText}`,
        isCorner && 'box-shadow: 0 4px 16px rgba(0, 0, 0, 0.18)',
        !isIcon &&
            `font: 14px/1.4 ${FONT}; text-align: start; text-decoration: none`,
    ]
        .filter(Boolean)
        .join('; ');
    const direction = !isIcon && words.rightToLeft ? ' dir="rtl"' : '';
    const contents = isIcon
        ? url
            ? [
                  picture(url, isCorner ? 34 : 32, 'object-fit: contain', {
                      alt: label,
                      attributes: named('logo'),
                  }),
              ]
            : draw(mark, 32, 17, { alt: label })
        : [
              ...(url
                  ? logoTile(url, background, named)
                  : draw(mark, 47, 25, { part: 'mark' })),
              ...badgeWords(options, named),
          ];
    return [
        ...(animated
            ? ['<style>', badgeAnimation(isIcon, Boolean(url)), '</style>']
            : []),
        `<a${named('badge')} href="${href}"${direction}${isIcon ? ` title="${escapeHtml(withName(options.extension ? words.add : words.open, options.linked))}"` : ` aria-label="${escapeHtml(label)}"`} style="${style}">`,
        ...contents.map((line) => `  ${line}`),
        '</a>',
    ].join('\n');
}

/** A link in plain HTML, with any styles inline, that needs no script. */
export function buildHtml(options: HtmlOptions): string {
    const { passage, extension, layout, colour, words } = options;
    const href = escapeHtml(buildLink(options));
    if (layout === 'text') {
        const text = options.linkText.trim() || defaultLinkText(options);
        return `<a href="${href}">${escapeHtml(text)}</a>`;
    }

    if (layout === 'card' || layout === 'corner-card') {
        return buildCard(options, href);
    }

    const { folder, openWidth, addWidth } = words.badges;
    const badge =
        layout === 'icon'
            ? { file: BADGES.icon, width: 48, height: 48 }
            : layout === 'corner-icon'
              ? { file: BADGES.roundIcon, width: 56, height: 56 }
              : extension
                ? { file: folder + BADGES.add, width: addWidth, height: 64 }
                : { file: folder + BADGES.open, width: openWidth, height: 64 };
    const name =
        linkedWords(options, words).heading ??
        (passage && passageName(passage, options.bookName));
    // Search engines read this as the link's words. It starts with the
    // badge's own, so people who use their voice to click can say those.
    const alt = extension
        ? withName(words.add, options.linked)
        : [withName(words.open, options.linked), name]
              .filter(Boolean)
              .join(': ');
    const colours =
        coloursFor(options) ??
        // Our images have Seed Bible's icon, and on the badge its name.
        (options.linked?.logo ||
        (layout === 'badge' && options.linked?.branding?.name)
            ? colour === 'white'
                ? DARK
                : LIGHT
            : null);
    if (colours) {
        return buildColouredBadge(options, href, colours, alt);
    }
    const src = (ink: 'black' | 'white', animated = options.animated) =>
        `${BADGES_URL}${badge.file}-${ink}${animated ? '-animated' : ''}.svg`;
    const ink = colour === 'white' ? 'white' : 'black';
    const isCornerIcon = layout === 'corner-icon';
    const shadow = isCornerIcon
        ? ' style="display: block; filter: drop-shadow(0 4px 8px rgba(0, 0, 0, 0.18))"'
        : '';
    const image = `<img src="${src(ink)}" alt="${escapeHtml(alt)}" width="${badge.width}" height="${badge.height}"${shadow}>`;
    const dark = '(prefers-color-scheme: dark)';
    // Browsers don't reliably tell an image that the visitor wants less
    // motion, so the page picks the still one. The first match is used.
    const sources: [media: string, file: string][] = [];
    if (options.animated) {
        if (colour === 'both') {
            sources.push([`${STILL} and ${dark}`, src('white', false)]);
        }
        sources.push([STILL, src(ink, false)]);
    }
    if (colour === 'both') {
        sources.push([dark, src('white')]);
    }
    return [
        // The icon has no words, so the tooltip says what it does.
        `<a href="${href}"${isCornerIcon ? ` title="${escapeHtml(withName(extension ? words.add : words.open, options.linked))}" style="${CORNER}"` : ''}>`,
        ...(sources.length
            ? [
                  '  <picture>',
                  ...sources.map(
                      ([media, file]) =>
                          `    <source media="${media}" srcset="${file}">`
                  ),
                  `    ${image}`,
                  '  </picture>',
              ]
            : [`  ${image}`]),
        '</a>',
    ].join('\n');
}

/** The `<script>` tag for Seed Bible's `widget.js`. */
export function buildScript(options: ScriptOptions): string {
    const { passage, linked, extension, layout, theme } = options;
    const isCard = layout === 'widget';
    const needsLink =
        linked !== null || (passage && options.translation.trim());
    // The script only knows the words for a passage. With an extension, the
    // card is about that.
    const { heading, message } = extension
        ? { heading: null, message: null }
        : linkedWords(options, options.words, true);
    const cover = isCard && !extension ? linked?.image : null;
    const colours = linked?.colours;
    const paletteText = (palette: Palette) =>
        [
            palette.background,
            palette.text,
            palette.button,
            palette.buttonText,
        ].join(' ');
    const record = linked?.branding?.record;
    const attributes: [
        name: string,
        value: string | false | null | undefined,
    ][] = [
        [
            'src',
            // Has the server put the branding's current look in the script.
            `${SEED_BIBLE}widget.js${record ? `?${new URLSearchParams({ customization: record })}` : ''}`,
        ],
        [
            'data-link',
            needsLink ? buildLink({ ...options, extension: null }) : undefined,
        ],
        [
            'data-passage',
            passage && !needsLink
                ? [
                      passage.book,
                      passage.chapter,
                      passage.verses.replace(/\s+/g, ''),
                  ]
                      .filter(Boolean)
                      .join('.')
                : undefined,
        ],
        ['data-extension-set', extension?.set.trim()],
        ['data-extension-id', extension?.id.trim()],
        ['data-state', extension?.state],
        ['data-heading', isCard && (options.heading.trim() || heading || '')],
        ['data-message', isCard && (options.message.trim() || message || '')],
        ['data-name', linked?.branding?.name && brandName(linked)],
        ['data-logo', linked?.logo?.url],
        ['data-dark-logo', linked?.logo?.darkUrl],
        ['data-image', cover?.url],
        ['data-image-style', cover?.style],
        ['data-colors', colours && paletteText(colours.light)],
        [
            'data-dark-colors',
            colours &&
                paletteText(colours.dark) !== paletteText(colours.light) &&
                paletteText(colours.dark),
        ],
        ['data-layout', !isCard && layout],
        ['data-animate', options.animated && 'true'],
        ['data-theme', theme],
        ['data-lang', options.lang],
    ];
    return [
        '<script',
        ...attributes.flatMap(([name, value]) =>
            value ? [`  ${name}="${escapeHtml(value)}"`] : []
        ),
        '  async',
        '></script>',
    ].join('\n');
}
