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
}

export interface ScriptOptions extends Target {
    layout: 'widget' | 'inline' | 'icon-widget' | 'icon-inline';
    theme: '' | 'light' | 'dark';
}

const SEED_BIBLE = 'https://seedbible.org/';
/** Where this site serves the badges. Other sites embed them from here. */
export const BADGES_URL = 'https://bible.helloao.org/docs/badges/';

const BADGES = {
    open: { file: 'open-in-seed-bible', width: 194, height: 64 },
    add: { file: 'add-to-seed-bible', width: 194, height: 64 },
    icon: { file: 'seed-bible-icon', width: 48, height: 48 },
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

/** The languages Seed Bible's own menus are in. */
export const LANGUAGES: readonly { id: string; name: string }[] = [
    { id: 'am', name: 'አማርኛ' },
    { id: 'ar', name: 'العربية' },
    { id: 'bn', name: 'বাংলা' },
    { id: 'en', name: 'English' },
    { id: 'es', name: 'Español' },
    { id: 'fa', name: 'فارسی' },
    { id: 'fr', name: 'Français' },
    { id: 'hi', name: 'हिन्दी' },
    { id: 'ind', name: 'Bahasa Indonesia' },
    { id: 'ja', name: '日本語' },
    { id: 'ko', name: '한국어' },
    { id: 'ne', name: 'नेपाली' },
    { id: 'pt', name: 'Português' },
    { id: 'ru', name: 'Русский' },
    { id: 'sw', name: 'Kiswahili' },
    { id: 'tr', name: 'Türkçe' },
    { id: 'ug', name: 'ئۇيغۇرچە' },
    { id: 'uk', name: 'Українська' },
    { id: 'ur', name: 'اردو' },
    { id: 'vi', name: 'Tiếng Việt' },
    { id: 'zh', name: '中文' },
];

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

/** "Romans 8:1-4" */
export function passageName({ book, chapter, verses }: Passage): string {
    const name = BOOKS.find(({ id }) => id === book)?.name ?? book;
    const range = verses.replace(/\s+/g, '');
    return `${name} ${chapter}${range && `:${range}`}`;
}

/** The words of a text link, unless the site writes its own. */
export function defaultLinkText({
    passage,
    extension,
}: Pick<Target, 'passage' | 'extension'>): string {
    if (extension) {
        return 'Add our extension to Seed Bible';
    }
    return passage
        ? `Read ${passageName(passage)} in Seed Bible`
        : 'Read the Bible in Seed Bible';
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
        if (lang) {
            params.set('lang', lang);
        }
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
    const { passage, extension, layout, colour } = options;
    const href = escapeHtml(buildLink(options));
    if (layout === 'text') {
        const text = options.linkText.trim() || defaultLinkText(options);
        return `<a href="${href}">${escapeHtml(text)}</a>`;
    }

    const badge =
        BADGES[layout === 'icon' ? 'icon' : extension ? 'add' : 'open'];
    // Search engines read this as the link's words.
    const alt = extension
        ? 'Add to Seed Bible'
        : passage
          ? `Open ${passageName(passage)} in Seed Bible`
          : 'Open in Seed Bible';
    const src = (ink: 'black' | 'white') =>
        `${BADGES_URL}${badge.file}-${ink}.svg`;
    const image = (ink: 'black' | 'white') =>
        `<img src="${src(ink)}" alt="${escapeHtml(alt)}" width="${badge.width}" height="${badge.height}">`;
    const link = [
        `<a href="${href}">`,
        ...(colour === 'both'
            ? [
                  '  <picture>',
                  `    <source media="(prefers-color-scheme: dark)" srcset="${src('white')}">`,
                  `    ${image('black')}`,
                  '  </picture>',
              ]
            : [`  ${image(colour)}`]),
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
            ? 'Study with us in Seed Bible'
            : passage
              ? `Read ${passageName(passage)}`
              : 'Read the Bible');
    const message =
        options.message.trim() ||
        (extension
            ? 'Add our extension to Seed Bible, a free Bible reader and study tool.'
            : 'Seed Bible is a free, open-source Bible reader and study tool.');
    return [
        `<div style="box-sizing: border-box; max-width: 360px; padding: 16px; border: 1px solid ${border}; border-radius: 14px; background: ${background}; color: ${text}; font: 14px/1.4 system-ui, sans-serif">`,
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
        ['data-theme', theme],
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
