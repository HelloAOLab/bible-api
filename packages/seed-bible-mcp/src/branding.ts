// Seed Bible Custom Brandings ("customizations" in Seed Bible's code): how
// they're stored, and the edits the MCP tools make to them. This mirrors
// `CustomizationsManager` and `ThemeManager` in the Seed Bible app
// (https://github.com/HelloAOLab/seed-bible), so a branding edited here looks
// and behaves the same as one edited in the app.
//
// Edits always start from the record as stored and only change the fields
// they're about, so fields this file doesn't know about (written by a newer
// version of the app) are kept.

/** The marker every Custom Branding record carries. */
export const CUSTOMIZATION_MARKER = 'publicRead:seedBibleCustomization';

export const SEED_BIBLE_ORIGIN = 'https://seedbible.org';

/** Theme colors a Custom Branding can set, grouped as in the app's editor. */
export const COLOR_GROUPS = [
    {
        id: 'brand',
        title: 'Brand',
        fields: [
            { key: 'primaryColor', label: 'Primary' },
            { key: 'primaryFontColor', label: 'Primary text' },
            { key: 'secondaryColor', label: 'Secondary' },
            { key: 'secondaryFontColor', label: 'Secondary text' },
            { key: 'tertiaryColor', label: 'Tertiary' },
            { key: 'linkColor', label: 'Link' },
            { key: 'linkVisitedColor', label: 'Visited link' },
            { key: 'dangerColor', label: 'Danger' },
            { key: 'dangerFontColor', label: 'Danger text' },
        ],
    },
    {
        id: 'surfaces',
        title: 'Surfaces',
        fields: [
            { key: 'background', label: 'App background' },
            { key: 'readerBackground', label: 'Reader background' },
            { key: 'sidebarBackground', label: 'Sidebar background' },
            {
                key: 'readerToolbarBackground',
                label: 'Reader toolbar background',
            },
            {
                key: 'readerToolbarFloatingButtonBackground',
                label: 'Floating button background',
            },
            { key: 'dividerColor', label: 'Divider' },
        ],
    },
    {
        id: 'text',
        title: 'Text',
        fields: [
            { key: 'fontColor', label: 'Text' },
            { key: 'readerFontColor', label: 'Reader text' },
            { key: 'sidebarFontColor', label: 'Sidebar text' },
            { key: 'bookTitleFontColor', label: 'Book title' },
            { key: 'chapterHeadingFontColor', label: 'Chapter heading' },
            { key: 'verseFontColor', label: 'Verse' },
            { key: 'hebrewSubtitleFontColor', label: 'Hebrew subtitle' },
            { key: 'readerToolbarFontColor', label: 'Reader toolbar text' },
            {
                key: 'readerToolbarFloatingButtonFontColor',
                label: 'Floating button text',
            },
        ],
    },
    {
        id: 'selection',
        title: 'Verse selection',
        fields: [
            {
                key: 'selectedVerseTextDecorationColor',
                label: 'Selected verse decoration',
            },
        ],
    },
] as const;

export type ColorKey = (typeof COLOR_GROUPS)[number]['fields'][number]['key'];
export const COLOR_KEYS: readonly ColorKey[] = COLOR_GROUPS.flatMap((g) =>
    g.fields.map((f) => f.key)
);

export const FONT_FIELDS = [
    { key: 'fontFamily', label: 'Default' },
    { key: 'bookTitleFontFamily', label: 'Book title' },
    { key: 'chapterHeadingFontFamily', label: 'Chapter heading' },
    { key: 'verseFontFamily', label: 'Verse' },
    { key: 'hebrewSubtitleFontFamily', label: 'Hebrew subtitle' },
] as const;
export type FontKey = (typeof FONT_FIELDS)[number]['key'];
export const FONT_KEYS: readonly FontKey[] = FONT_FIELDS.map((f) => f.key);

export const FONT_PRESETS = [
    { name: 'Newsreader', value: 'Newsreader, serif' },
    { name: 'System UI', value: 'system-ui, sans-serif' },
    { name: 'Roboto', value: 'Roboto, sans-serif' },
    { name: 'Open Sans', value: 'Open Sans, sans-serif' },
    { name: 'Playfair Display', value: 'Playfair Display, serif' },
    { name: 'Cormorant Garamond', value: 'Cormorant Garamond, serif' },
    { name: 'Plus Jakarta Sans', value: 'Plus Jakarta Sans, sans-serif' },
] as const;

export const HIGHLIGHT_IDS = [
    'yellow',
    'green',
    'cyan',
    'blue',
    'red',
    'magenta',
    'pink',
    'purple',
    'orange',
    'cream',
    'gray',
    'tan',
] as const;
export type HighlightId = (typeof HIGHLIGHT_IDS)[number];

export const HIGHLIGHT_FIELDS = [
    'color',
    'fontColor',
    'wordsOfJesusFontColor',
] as const;
export type HighlightField = (typeof HIGHLIGHT_FIELDS)[number];
export type HighlightColors = Partial<Record<HighlightField, string>>;

/** App icons a Custom Branding can replace with its own SVG. */
export const ICON_IDS = [
    'books',
    'search',
    'today',
    'share',
    'chat',
    'discover',
] as const;
export type IconId = (typeof ICON_IDS)[number];

export const MAX_ICON_BYTES = 256 * 1024;
export const MAX_LOGO_BYTES = 5 * 1024 * 1024;

export interface BaseTheme {
    id: 'light' | 'dark';
    name: string;
    colors: Record<ColorKey, string>;
    fonts: Record<FontKey, string>;
    highlightColors: Record<HighlightId, Required<HighlightColors>>;
}

function highlights(
    entries: [HighlightId, string, string, string][]
): Record<HighlightId, Required<HighlightColors>> {
    return Object.fromEntries(
        entries.map(([id, color, fontColor, wordsOfJesusFontColor]) => [
            id,
            { color, fontColor, wordsOfJesusFontColor },
        ])
    ) as Record<HighlightId, Required<HighlightColors>>;
}

const DEFAULT_FONTS: Record<FontKey, string> = {
    fontFamily: 'system-ui, sans-serif',
    bookTitleFontFamily: 'Newsreader, serif',
    chapterHeadingFontFamily: 'Plus Jakarta Sans, sans-serif',
    verseFontFamily: 'Plus Jakarta Sans, sans-serif',
    hebrewSubtitleFontFamily: 'Newsreader, serif',
};

/** The built-in themes a Custom Branding theme is based on. */
export const BASE_THEMES: Record<'light' | 'dark', BaseTheme> = {
    light: {
        id: 'light',
        name: 'Light',
        colors: {
            primaryColor: '#e07b4c',
            primaryFontColor: '#fff',
            secondaryColor: '#faddd1',
            secondaryFontColor: '#333',
            tertiaryColor: '#f0f0f0',
            linkColor: '#e07b4c',
            linkVisitedColor: '#8d5a6b',
            dangerColor: '#dc2626',
            dangerFontColor: '#fff',
            background: '#f8fafc',
            readerBackground: '#ffffff',
            sidebarBackground: 'transparent',
            readerToolbarBackground: '#ffffff',
            readerToolbarFloatingButtonBackground: '#ffffff',
            dividerColor: 'rgba(0, 0, 0, 0.12)',
            fontColor: '#333',
            readerFontColor: '#333',
            sidebarFontColor: 'inherit',
            bookTitleFontColor: '#333',
            chapterHeadingFontColor: '#333',
            verseFontColor: '#333',
            hebrewSubtitleFontColor: '#333',
            readerToolbarFontColor: '#333',
            readerToolbarFloatingButtonFontColor: '#333',
            selectedVerseTextDecorationColor: 'currentColor',
        },
        fonts: DEFAULT_FONTS,
        highlightColors: highlights([
            ['yellow', '#fff59d', '#333', '#c00'],
            ['green', '#a5d6a7', '#333', '#a00'],
            ['cyan', '#80deea', '#333', '#a00'],
            ['blue', '#90caf9', '#333', '#900'],
            ['red', '#ef9a9a', '#333', '#800'],
            ['magenta', '#ea80fc', '#333', '#700'],
            ['pink', '#f48fb1', '#333', '#800'],
            ['purple', '#ce93d8', '#333', '#700'],
            ['orange', '#ffcc80', '#333', '#b00'],
            ['cream', '#fff8e1', '#333', '#c00'],
            ['gray', '#cfd8dc', '#333', '#b00'],
            ['tan', '#e0c9a6', '#333', '#a00'],
        ]),
    },
    dark: {
        id: 'dark',
        name: 'Dark',
        colors: {
            primaryColor: '#f5f5f5',
            primaryFontColor: '#111111',
            secondaryColor: '#2a2a2a',
            secondaryFontColor: '#f5f5f5',
            tertiaryColor: '#1c1c1c',
            linkColor: '#f5f5f5',
            linkVisitedColor: '#a3a3a3',
            dangerColor: '#f87171',
            dangerFontColor: '#111111',
            background: '#0a0a0a',
            readerBackground: '#121212',
            sidebarBackground: '#0f0f0f',
            readerToolbarBackground: '#181818',
            readerToolbarFloatingButtonBackground: '#181818',
            dividerColor: 'rgba(255, 255, 255, 0.1)',
            fontColor: '#e6e6e6',
            readerFontColor: '#e6e6e6',
            sidebarFontColor: '#e6e6e6',
            bookTitleFontColor: '#fafafa',
            chapterHeadingFontColor: '#e6e6e6',
            verseFontColor: '#e6e6e6',
            hebrewSubtitleFontColor: '#e6e6e6',
            readerToolbarFontColor: '#e6e6e6',
            readerToolbarFloatingButtonFontColor: '#e6e6e6',
            selectedVerseTextDecorationColor: 'currentColor',
        },
        fonts: DEFAULT_FONTS,
        highlightColors: highlights(
            (
                [
                    ['yellow', '#756a0a'],
                    ['green', '#2f6d3a'],
                    ['cyan', '#1a6b73'],
                    ['blue', '#2f5f9e'],
                    ['red', '#8e3a3a'],
                    ['magenta', '#7a2f6e'],
                    ['pink', '#93395c'],
                    ['purple', '#5b4489'],
                    ['orange', '#98551c'],
                    ['cream', '#6b6040'],
                    ['gray', '#4a4a4a'],
                    ['tan', '#6d4c33'],
                ] as [HighlightId, string][]
            ).map(([id, color]) => [id, color, '#ffffff', '#ff9e80'])
        ),
    },
};

/** Extensions a new Custom Branding starts with, as in the app. */
const NEW_CUSTOMIZATION_EXTENSION_SETTINGS: Record<string, string> = {
    'example-extension': 'hidden',
    ext_audioReader: 'auto-installed',
};

export interface StoredVariant {
    id: string;
    name: string;
    baseTheme: string;
    themes: Record<string, string>;
    highlightColors: Record<string, HighlightColors>;
    createdAt: number;
    updatedAt: number;
    [key: string]: unknown;
}

/** A Custom Branding record, with any fields this file doesn't know about kept as they are. */
export interface StoredCustomization {
    id: string;
    name: string;
    variants: StoredVariant[];
    defaultVariantId: string;
    defaultLightVariantId?: string;
    defaultDarkVariantId?: string;
    logoUrl?: string | null;
    icons?: Record<string, string>;
    defaultTranslationId?: string;
    contentRecordName?: string;
    studioId?: string;
    createdAt: number;
    updatedAt: number;
    [key: string]: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseVariant(value: unknown): StoredVariant | null {
    if (!isRecord(value)) return null;
    if (typeof value.id !== 'string' || !value.id) return null;
    if (typeof value.name !== 'string' || !value.name) return null;
    if (!isRecord(value.themes)) return null;
    const themes: Record<string, string> = {};
    for (const [key, v] of Object.entries(value.themes)) {
        if (typeof v === 'string') themes[key] = v;
    }
    const highlightColors: Record<string, HighlightColors> = {};
    if (isRecord(value.highlightColors)) {
        for (const [id, colors] of Object.entries(value.highlightColors)) {
            if (!isRecord(colors)) continue;
            const entry: HighlightColors = {};
            for (const field of HIGHLIGHT_FIELDS) {
                if (typeof colors[field] === 'string') {
                    entry[field] = colors[field] as string;
                }
            }
            highlightColors[id] = entry;
        }
    }
    return {
        ...value,
        id: value.id,
        name: value.name,
        baseTheme:
            typeof value.baseTheme === 'string' && value.baseTheme
                ? value.baseTheme
                : 'light',
        themes,
        highlightColors,
        createdAt: typeof value.createdAt === 'number' ? value.createdAt : 0,
        updatedAt: typeof value.updatedAt === 'number' ? value.updatedAt : 0,
    };
}

/** A stored record as a Custom Branding, or null when it isn't a valid one. */
export function parseCustomization(data: unknown): StoredCustomization | null {
    if (!isRecord(data)) return null;
    if (typeof data.id !== 'string' || !data.id) return null;
    if (typeof data.name !== 'string' || !data.name) return null;
    if (!Array.isArray(data.variants) || data.variants.length === 0) {
        return null;
    }
    const variants: StoredVariant[] = [];
    for (const v of data.variants) {
        const parsed = parseVariant(v);
        if (!parsed) return null;
        variants.push(parsed);
    }
    if (
        typeof data.defaultVariantId !== 'string' ||
        !variants.some((v) => v.id === data.defaultVariantId)
    ) {
        return null;
    }
    if (typeof data.createdAt !== 'number') return null;
    if (typeof data.updatedAt !== 'number') return null;
    return fillSchemeDefaults({
        ...data,
        id: data.id,
        name: data.name,
        variants,
        defaultVariantId: data.defaultVariantId,
        createdAt: data.createdAt,
        updatedAt: data.updatedAt,
    } as StoredCustomization);
}

function pickSchemeDefault(
    variants: readonly StoredVariant[],
    baseTheme: string,
    current: string | undefined,
    legacyDefaultId: string
): string | undefined {
    const ofScheme = variants.filter((v) => v.baseTheme === baseTheme);
    if (ofScheme.some((v) => v.id === current)) return current;
    return (ofScheme.find((v) => v.id === legacyDefaultId) ?? ofScheme[0])?.id;
}

/**
 * Keeps the Light, Dark and fallback default themes pointing at themes that
 * exist and fit, the same way the app does whenever it loads or edits one.
 */
export function fillSchemeDefaults(
    customization: StoredCustomization
): StoredCustomization {
    const defaultLightVariantId = pickSchemeDefault(
        customization.variants,
        'light',
        customization.defaultLightVariantId,
        customization.defaultVariantId
    );
    const defaultDarkVariantId = pickSchemeDefault(
        customization.variants,
        'dark',
        customization.defaultDarkVariantId,
        customization.defaultVariantId
    );
    const fallback = customization.variants.find(
        (v) => v.id === customization.defaultVariantId
    );
    const fallbackOfItsKind =
        fallback?.baseTheme === 'light'
            ? defaultLightVariantId
            : fallback?.baseTheme === 'dark'
              ? defaultDarkVariantId
              : fallback?.id;
    const next: StoredCustomization = {
        ...customization,
        defaultVariantId:
            fallbackOfItsKind ??
            defaultLightVariantId ??
            defaultDarkVariantId ??
            customization.variants[0]!.id,
    };
    if (defaultLightVariantId) {
        next.defaultLightVariantId = defaultLightVariantId;
    } else {
        delete next.defaultLightVariantId;
    }
    if (defaultDarkVariantId) {
        next.defaultDarkVariantId = defaultDarkVariantId;
    } else {
        delete next.defaultDarkVariantId;
    }
    return next;
}

export type DefaultRole = 'light' | 'dark' | 'fallback';

function roleOf(baseTheme: string): DefaultRole {
    return baseTheme === 'light'
        ? 'light'
        : baseTheme === 'dark'
          ? 'dark'
          : 'fallback';
}

const ROLE_FIELD: Record<
    DefaultRole,
    'defaultLightVariantId' | 'defaultDarkVariantId' | 'defaultVariantId'
> = {
    light: 'defaultLightVariantId',
    dark: 'defaultDarkVariantId',
    fallback: 'defaultVariantId',
};

/** The record a Custom Branding is saved in: its studio's, or its creator's own. */
export function customizationRecordName(
    customization: Pick<StoredCustomization, 'studioId'>,
    ownerId: string
): string {
    return customization.studioId ?? ownerId;
}

/** The link that opens Seed Bible with a Custom Branding applied. */
export function shareLink(recordName: string, id: string): string {
    const url = new URL('/', SEED_BIBLE_ORIGIN);
    url.searchParams.set('customization', `${recordName}.${id}`);
    return url.toString();
}

export function newVariant(
    id: string,
    name: string,
    baseTheme: 'light' | 'dark',
    now: number
): StoredVariant {
    return {
        id,
        name,
        baseTheme,
        themes: {},
        highlightColors: {},
        createdAt: now,
        updatedAt: now,
    };
}

export function newCustomization(options: {
    id: string;
    name: string;
    studioId: string;
    variant: StoredVariant;
    now: number;
}): StoredCustomization {
    return fillSchemeDefaults({
        id: options.id,
        name: options.name,
        studioId: options.studioId,
        variants: [options.variant],
        defaultVariantId: options.variant.id,
        logoUrl: null,
        icons: {},
        createdAt: options.now,
        updatedAt: options.now,
        extensionSettings: { ...NEW_CUSTOMIZATION_EXTENSION_SETTINGS },
        extensionSets: [],
        extensionSettingDefaults: {},
        extensionSensitiveProxies: {},
    });
}

// Colors ------------------------------------------------------------------

function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const full =
        clean.length === 3
            ? clean
                  .split('')
                  .map((c) => c + c)
                  .join('')
            : clean;
    const num = parseInt(full, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
    return (
        '#' +
        [r, g, b]
            .map((c) =>
                Math.round(Math.min(255, Math.max(0, c)))
                    .toString(16)
                    .padStart(2, '0')
            )
            .join('')
    );
}

function rgbToHsl([r, g, b]: [number, number, number]): [
    number,
    number,
    number,
] {
    const rn = r / 255;
    const gn = g / 255;
    const bn = b / 255;
    const max = Math.max(rn, gn, bn);
    const min = Math.min(rn, gn, bn);
    const l = (max + min) / 2;
    const d = max - min;
    if (d === 0) return [0, 0, l];
    const s = d / (1 - Math.abs(2 * l - 1));
    let h: number;
    if (max === rn) h = ((gn - bn) / d) % 6;
    else if (max === gn) h = (bn - rn) / d + 2;
    else h = (rn - gn) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
    return [h, s, l];
}

function hslToRgb([h, s, l]: [number, number, number]): [
    number,
    number,
    number,
] {
    const c = (1 - Math.abs(2 * l - 1)) * s;
    const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
    const m = l - c / 2;
    const [r1, g1, b1] =
        h < 60
            ? [c, x, 0]
            : h < 120
              ? [x, c, 0]
              : h < 180
                ? [0, c, x]
                : h < 240
                  ? [0, x, c]
                  : h < 300
                    ? [x, 0, c]
                    : [c, 0, x];
    return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

const HEX_COLOR = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

/** Lightens a hex color toward white by `amount` (0-1) of its remaining headroom. */
export function lightenColor(hex: string, amount: number): string {
    const [h, s, l] = rgbToHsl(hexToRgb(hex));
    return rgbToHex(hslToRgb([h, s, l + (1 - l) * amount]));
}

export const SECONDARY_LIGHTEN_AMOUNT = 0.35;
export const TERTIARY_LIGHTEN_AMOUNT = 0.55;

/**
 * A CSS color value safe to store, or null when it isn't one. Hex colors,
 * `rgb()`/`hsl()` functions and color keywords are accepted; anything that
 * could break out of a CSS declaration isn't.
 */
export function normalizeColor(value: string): string | null {
    const trimmed = value.trim();
    if (/^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) {
        return trimmed.toLowerCase();
    }
    if (
        /^(rgb|rgba|hsl|hsla)\(\s*[-+0-9.%,\s/a-z]+\)$/i.test(trimmed) &&
        trimmed.length <= 64
    ) {
        return trimmed;
    }
    if (/^[a-z]{3,30}$/i.test(trimmed)) {
        return trimmed.toLowerCase() === 'currentcolor'
            ? 'currentColor'
            : trimmed.toLowerCase();
    }
    return null;
}

/**
 * A font-family value safe to store, or null when it isn't one. A preset
 * name ("Newsreader") becomes its full value; any other single font name
 * becomes "<name>, sans-serif" as in the app's custom font field, and is
 * loaded from Google Fonts. A full stack ("Lora, Georgia, serif") is kept.
 */
export function normalizeFont(value: string): string | null {
    const trimmed = value.trim();
    const preset = FONT_PRESETS.find(
        (p) =>
            p.name.toLowerCase() === trimmed.toLowerCase() ||
            p.value.toLowerCase() === trimmed.toLowerCase()
    );
    if (preset) return preset.value;
    if (trimmed.includes(',')) {
        const parts = trimmed
            .split(',')
            .map((p) => p.trim().replace(/^["']|["']$/g, ''))
            .filter(Boolean);
        if (
            parts.length === 0 ||
            parts.some((p) => !/^[A-Za-z0-9 -]{1,60}$/.test(p))
        ) {
            return null;
        }
        return parts.join(', ');
    }
    const name = trimmed
        .replace(/[^A-Za-z0-9 ]/g, '')
        .trim()
        .replace(/\s+/g, ' ');
    return name && name.length <= 60 ? `${name}, sans-serif` : null;
}

// Theme edits ---------------------------------------------------------------

export class BrandingEditError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'BrandingEditError';
    }
}

export interface ThemeEdit {
    name?: string;
    baseTheme?: 'light' | 'dark';
    /** Color overrides; null resets one to the base theme's value. */
    colors?: Partial<Record<string, string | null>>;
    /** Font overrides; null resets one to the base theme's value. */
    fonts?: Partial<Record<string, string | null>>;
    /** Highlight overrides by highlight id; null resets the whole highlight. */
    highlightColors?: Partial<
        Record<string, Partial<Record<string, string | null>> | null>
    >;
}

function baseThemeOf(variant: StoredVariant): BaseTheme {
    return variant.baseTheme === 'dark' ? BASE_THEMES.dark : BASE_THEMES.light;
}

/**
 * `variant` with `edit` applied. As in the app, setting the primary color
 * also moves the secondary and tertiary colors along with it, unless they've
 * been set to something else (or are set in the same edit).
 */
export function applyThemeEdit(
    variant: StoredVariant,
    edit: ThemeEdit,
    now: number
): StoredVariant {
    const themes = { ...variant.themes };
    const highlightColors = { ...variant.highlightColors };
    const next: StoredVariant = { ...variant };

    if (edit.name !== undefined) {
        const name = edit.name.trim();
        if (!name) throw new BrandingEditError('A theme name can’t be empty.');
        next.name = name;
    }
    if (edit.baseTheme !== undefined) {
        next.baseTheme = edit.baseTheme;
    }

    for (const [key, raw] of Object.entries(edit.colors ?? {})) {
        if (!(COLOR_KEYS as readonly string[]).includes(key)) {
            throw new BrandingEditError(
                `"${key}" isn't a theme color. Use one of: ${COLOR_KEYS.join(', ')}.`
            );
        }
        if (raw === null || raw === undefined) {
            delete themes[key];
            continue;
        }
        const value = normalizeColor(raw);
        if (!value) {
            throw new BrandingEditError(
                `"${raw}" isn't a color for ${key}. Use a hex color such as "#1e40af".`
            );
        }
        if (key === 'primaryColor') {
            const previousPrimary =
                variant.themes.primaryColor ??
                baseThemeOf(variant).colors.primaryColor;
            const follows = (
                field: 'secondaryColor' | 'tertiaryColor',
                amount: number
            ) =>
                !(edit.colors && field in edit.colors) &&
                HEX_COLOR.test(value) &&
                (variant.themes[field] === undefined ||
                    (HEX_COLOR.test(previousPrimary) &&
                        variant.themes[field] ===
                            lightenColor(previousPrimary, amount)));
            if (follows('secondaryColor', SECONDARY_LIGHTEN_AMOUNT)) {
                themes.secondaryColor = lightenColor(
                    value,
                    SECONDARY_LIGHTEN_AMOUNT
                );
            }
            if (follows('tertiaryColor', TERTIARY_LIGHTEN_AMOUNT)) {
                themes.tertiaryColor = lightenColor(
                    value,
                    TERTIARY_LIGHTEN_AMOUNT
                );
            }
        }
        themes[key] = value;
    }

    for (const [key, raw] of Object.entries(edit.fonts ?? {})) {
        if (!(FONT_KEYS as readonly string[]).includes(key)) {
            throw new BrandingEditError(
                `"${key}" isn't a theme font. Use one of: ${FONT_KEYS.join(', ')}.`
            );
        }
        if (raw === null || raw === undefined) {
            delete themes[key];
            continue;
        }
        const value = normalizeFont(raw);
        if (!value) {
            throw new BrandingEditError(
                `"${raw}" isn't a font for ${key}. Use a font name such as "Lora" or one of: ${FONT_PRESETS.map((p) => p.name).join(', ')}.`
            );
        }
        themes[key] = value;
    }

    for (const [id, patch] of Object.entries(edit.highlightColors ?? {})) {
        if (!(HIGHLIGHT_IDS as readonly string[]).includes(id)) {
            throw new BrandingEditError(
                `"${id}" isn't a highlight color. Use one of: ${HIGHLIGHT_IDS.join(', ')}.`
            );
        }
        if (patch === null || patch === undefined) {
            delete highlightColors[id];
            continue;
        }
        const entry: HighlightColors = { ...highlightColors[id] };
        for (const [field, raw] of Object.entries(patch)) {
            if (!(HIGHLIGHT_FIELDS as readonly string[]).includes(field)) {
                throw new BrandingEditError(
                    `"${field}" isn't part of a highlight color. Use: ${HIGHLIGHT_FIELDS.join(', ')}.`
                );
            }
            const f = field as HighlightField;
            if (raw === null || raw === undefined) {
                delete entry[f];
                continue;
            }
            const value = normalizeColor(raw);
            if (!value) {
                throw new BrandingEditError(
                    `"${raw}" isn't a color for the ${id} highlight's ${field}.`
                );
            }
            entry[f] = value;
        }
        if (Object.keys(entry).length === 0) {
            delete highlightColors[id];
        } else {
            highlightColors[id] = entry;
        }
    }

    next.themes = themes;
    next.highlightColors = highlightColors;
    next.updatedAt = now;
    return next;
}

/**
 * Makes `variantId` the default theme for its kind: the Light default for a
 * Light-based theme, the Dark default for a Dark-based one. As in the app,
 * the fallback default follows along when it was of the same kind.
 */
export function setDefaultVariant(
    customization: StoredCustomization,
    variantId: string
): StoredCustomization {
    const variant = customization.variants.find((v) => v.id === variantId);
    if (!variant) {
        throw new BrandingEditError(`There's no theme with id "${variantId}".`);
    }
    const role = roleOf(variant.baseTheme);
    const fallback = customization.variants.find(
        (v) => v.id === customization.defaultVariantId
    );
    const fallbackRole = fallback ? roleOf(fallback.baseTheme) : role;
    return {
        ...customization,
        [ROLE_FIELD[role]]: variantId,
        ...(fallbackRole === role ? { defaultVariantId: variantId } : {}),
    };
}

/** `customization` without the theme `variantId`. A branding keeps at least one theme. */
export function removeVariant(
    customization: StoredCustomization,
    variantId: string
): StoredCustomization {
    const removed = customization.variants.find((v) => v.id === variantId);
    if (!removed) {
        throw new BrandingEditError(`There's no theme with id "${variantId}".`);
    }
    if (customization.variants.length <= 1) {
        throw new BrandingEditError(
            'A Custom Branding needs at least one theme, so its last theme can’t be deleted.'
        );
    }
    const remaining = customization.variants.filter((v) => v.id !== variantId);
    const removedRole = roleOf(removed.baseTheme);
    const defaultVariantId =
        customization.defaultVariantId === variantId
            ? (
                  remaining.find((v) => roleOf(v.baseTheme) === removedRole) ??
                  remaining[0]!
              ).id
            : customization.defaultVariantId;
    return fillSchemeDefaults({
        ...customization,
        variants: remaining,
        defaultVariantId,
    });
}

// Descriptions for the tools ---------------------------------------------

export type BrandingRole = 'owner' | 'admin' | 'member';

export interface LocatedCustomization {
    customization: StoredCustomization;
    /** The record it's saved in. */
    recordName: string;
    /** The signed-in user's role: its creator ("owner"), or a studio admin or member. */
    role: BrandingRole;
}

function defaultRolesOf(
    customization: StoredCustomization,
    variant: StoredVariant
): DefaultRole[] {
    const roles: DefaultRole[] = [];
    if (customization.defaultLightVariantId === variant.id) roles.push('light');
    if (customization.defaultDarkVariantId === variant.id) roles.push('dark');
    if (customization.defaultVariantId === variant.id) roles.push('fallback');
    return roles;
}

function pick(
    source: Record<string, string>,
    keys: readonly string[]
): Record<string, string> {
    const out: Record<string, string> = {};
    for (const key of keys) {
        if (typeof source[key] === 'string') out[key] = source[key];
    }
    return out;
}

export function describeVariant(
    customization: StoredCustomization,
    variant: StoredVariant
) {
    const base = baseThemeOf(variant);
    const colors = pick(variant.themes, COLOR_KEYS);
    return {
        id: variant.id,
        name: variant.name,
        baseTheme: variant.baseTheme,
        defaultFor: defaultRolesOf(customization, variant),
        colors,
        fonts: pick(variant.themes, FONT_KEYS),
        highlightColors: variant.highlightColors,
        /** The theme's main colors as they'll look, overrides or not. */
        effective: {
            primaryColor: colors.primaryColor ?? base.colors.primaryColor,
            secondaryColor: colors.secondaryColor ?? base.colors.secondaryColor,
            background: colors.background ?? base.colors.background,
            readerBackground:
                colors.readerBackground ?? base.colors.readerBackground,
            fontColor: colors.fontColor ?? base.colors.fontColor,
            fontFamily: variant.themes.fontFamily ?? base.fonts.fontFamily,
        },
        updatedAt: new Date(variant.updatedAt).toISOString(),
    };
}

export function summarizeCustomization(located: LocatedCustomization) {
    const { customization: c, recordName, role } = located;
    return {
        id: c.id,
        name: c.name,
        role,
        shared: !!c.studioId,
        logoUrl: c.logoUrl ?? null,
        defaultTranslationId: c.defaultTranslationId ?? null,
        themes: c.variants.map((v) => ({ id: v.id, name: v.name })),
        link: shareLink(recordName, c.id),
        updatedAt: new Date(c.updatedAt).toISOString(),
    };
}

export function describeCustomization(located: LocatedCustomization) {
    const { customization: c } = located;
    const extensionSettings = isRecord(c.extensionSettings)
        ? (c.extensionSettings as Record<string, string>)
        : {};
    const extensionSets = Array.isArray(c.extensionSets)
        ? (c.extensionSets as { url?: unknown }[])
              .map((s) => s?.url)
              .filter((u): u is string => typeof u === 'string')
        : [];
    const sharedKeys = isRecord(c.extensionSensitiveProxies)
        ? Object.keys(c.extensionSensitiveProxies)
        : [];
    return {
        ...summarizeCustomization(located),
        icons: pick(c.icons ?? {}, ICON_IDS),
        themes: c.variants.map((v) => describeVariant(c, v)),
        defaultThemes: {
            light: c.defaultLightVariantId ?? null,
            dark: c.defaultDarkVariantId ?? null,
            fallback: c.defaultVariantId,
        },
        extensions: {
            defaultAvailability:
                typeof c.defaultExtensionAvailability === 'string'
                    ? c.defaultExtensionAvailability
                    : 'available',
            settings: extensionSettings,
            extensionSetUrls: extensionSets,
            extensionsWithSharedKeys: sharedKeys,
        },
        hasContentLibrary: !!c.contentRecordName,
        createdAt: new Date(c.createdAt).toISOString(),
    };
}

/** What the theme tools accept, with each base theme's values. */
export function describeThemeOptions() {
    return {
        baseThemes: Object.values(BASE_THEMES).map((t) => ({
            id: t.id,
            name: t.name,
        })),
        colors: COLOR_GROUPS.map((g) => ({
            group: g.title,
            fields: g.fields.map((f) => ({
                key: f.key,
                label: f.label,
                light: BASE_THEMES.light.colors[f.key],
                dark: BASE_THEMES.dark.colors[f.key],
            })),
        })),
        fonts: FONT_FIELDS.map((f) => ({
            key: f.key,
            label: f.label,
            default: DEFAULT_FONTS[f.key],
        })),
        fontPresets: FONT_PRESETS,
        highlightColors: HIGHLIGHT_IDS.map((id) => ({
            id,
            light: BASE_THEMES.light.highlightColors[id],
            dark: BASE_THEMES.dark.highlightColors[id],
        })),
        highlightFields: {
            color: 'Background of a highlighted verse',
            fontColor: 'Text of a highlighted verse',
            wordsOfJesusFontColor: 'Words of Jesus in a highlighted verse',
        },
        icons: ICON_IDS,
        notes: [
            'A theme only stores what it overrides; everything else comes from its base theme (light or dark).',
            'Setting primaryColor also sets secondaryColor and tertiaryColor to lighter shades of it, unless they were set to something else or are set in the same call.',
            'Readers using the Light app theme get the Light default theme, and readers using Dark get the Dark default.',
            'Fonts that aren’t presets are loaded from Google Fonts by name.',
        ],
    };
}
