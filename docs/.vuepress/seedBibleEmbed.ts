// Writes the code that links a website to Seed Bible, for the widget builder
// (components/SeedBibleWidgetBuilder.vue). `widget.js` and its `data-*`
// attributes are documented in seed-bible's docs/website-widget.md, and the
// link's parameters in its docs/integration-reference.md.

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
    extension: Extension | null;
    /** Whether it grows from the icon, or is simply there. */
    animated: boolean;
    /** The card's own words, or empty for the usual ones. */
    heading: string;
    message: string;
}

export interface HtmlOptions extends Target {
    layout: 'badge' | 'card' | 'icon' | 'text';
    /** The badge's colour. "both" follows the visitor's light/dark setting. */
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
}

const SEED_BIBLE = 'https://seedbible.org/';
/** Where this site serves the badges. Other sites embed them from here. */
export const BADGES_URL = 'https://bible.helloao.org/docs/badges/';

const BADGES = {
    open: 'open-in-seed-bible',
    add: 'add-to-seed-bible',
    icon: 'seed-bible-icon',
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
    readBible: string;
    readChapter: string;
    readPassage: string;
    readNamedPassage: string;
    description: string;
    addOurExtension: string;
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
    readBible: 'Read the Bible',
    readChapter: 'Read {{bookName}} {{chapterNumber}}',
    readPassage: 'Read this passage',
    readNamedPassage: 'Read {{passage}} in Seed Bible',
    description:
        'Seed Bible is a free, open-source Bible reader and study tool.',
    addOurExtension: 'Add our extension to Seed Bible',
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

const withName = (phrase: string) => phrase.replace('{{name}}', 'Seed Bible');

/** The words of a text link, unless the site writes its own. */
export function defaultLinkText({
    passage,
    extension,
    words,
    bookName,
}: Pick<HtmlOptions, 'passage' | 'extension' | 'words' | 'bookName'>): string {
    if (extension) {
        return words.addOurExtension;
    }
    const name = passage && passageName(passage, bookName);
    return name
        ? words.readNamedPassage.replace('{{passage}}', name)
        : withName(words.open);
}

function buildLink({ passage, extension, lang }: HtmlOptions): string {
    const url = new URL(SEED_BIBLE);
    const params = url.searchParams;
    if (passage) {
        params.set('book', passage.book);
        params.set('chapter', String(passage.chapter));
        const verses = passage.verses.replace(/\s+/g, '');
        if (verses) {
            params.set('verse', verses);
        }
    }
    // The front page is in English anyway.
    if (lang && (passage || lang !== 'en')) {
        params.set('lang', lang);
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

/** A link in plain HTML, with any styles inline, that needs no script. */
export function buildHtml(options: HtmlOptions): string {
    const { passage, extension, layout, colour, words } = options;
    const href = escapeHtml(buildLink(options));
    if (layout === 'text') {
        const text = options.linkText.trim() || defaultLinkText(options);
        return `<a href="${href}">${escapeHtml(text)}</a>`;
    }

    const { folder, openWidth, addWidth } = words.badges;
    const badge =
        layout === 'icon'
            ? { file: BADGES.icon, width: 48, height: 48 }
            : extension
              ? { file: folder + BADGES.add, width: addWidth, height: 64 }
              : { file: folder + BADGES.open, width: openWidth, height: 64 };
    const name = passage && passageName(passage, options.bookName);
    // Search engines read this as the link's words. It starts with the
    // badge's own, so people who use their voice to click can say those.
    const alt = extension
        ? withName(words.add)
        : [withName(words.open), name].filter(Boolean).join(': ');
    const src = (ink: 'black' | 'white', animated = options.animated) =>
        `${BADGES_URL}${badge.file}-${ink}${animated ? '-animated' : ''}.svg`;
    const ink = colour === 'white' ? 'white' : 'black';
    const image = `<img src="${src(ink)}" alt="${escapeHtml(alt)}" width="${badge.width}" height="${badge.height}">`;
    const dark = '(prefers-color-scheme: dark)';
    // Browsers don't reliably tell an image that the visitor wants less
    // motion, so the page picks the still one. The first match is used.
    const still = '(prefers-reduced-motion: reduce)';
    const sources: [media: string, file: string][] = [];
    if (options.animated) {
        if (colour === 'both') {
            sources.push([`${still} and ${dark}`, src('white', false)]);
        }
        sources.push([still, src(ink, false)]);
    }
    if (colour === 'both') {
        sources.push([dark, src('white')]);
    }
    const link = [
        `<a href="${href}">`,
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
    ];
    if (layout !== 'card') {
        return link.join('\n');
    }

    // A white badge is for a dark page, so its card is dark too.
    const [background, text, muted, border] =
        colour === 'white'
            ? ['#1b1b1b', '#f4f4f4', '#bdbdbd', '#3f3f3f']
            : ['#ffffff', '#161616', '#575757', '#dadada'];
    const heading =
        options.heading.trim() ||
        (extension
            ? words.addOurExtension
            : passage
              ? passageHeading(passage, words, options.bookName)
              : words.readBible);
    const message = options.message.trim() || words.description;
    return [
        `<div${words.rightToLeft ? ' dir="rtl"' : ''} style="box-sizing: border-box; max-width: 360px; padding: 16px; border: 1px solid ${border}; border-radius: 14px; background: ${background}; color: ${text}; font: 14px/1.4 system-ui, sans-serif">`,
        `  <div style="font-size: 16px; font-weight: 700">${escapeHtml(heading)}</div>`,
        `  <div style="margin: 4px 0 12px; color: ${muted}">${escapeHtml(message)}</div>`,
        ...link.map((line) => `  ${line}`),
        '</div>',
    ].join('\n');
}

/** The `<script>` tag for Seed Bible's `widget.js`. */
export function buildScript(options: ScriptOptions): string {
    const { passage, extension, layout, theme } = options;
    const isCard = layout === 'widget';
    const attributes: [name: string, value: string | false | undefined][] = [
        ['src', `${SEED_BIBLE}widget.js`],
        [
            'data-passage',
            passage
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
        ['data-heading', isCard && options.heading.trim()],
        ['data-message', isCard && options.message.trim()],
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
