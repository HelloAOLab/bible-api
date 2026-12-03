// MCP tools for managing a signed-in user's Seed Bible Custom Brandings.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { resolveTranslationId } from './bible.js';
import {
    BrandingEditError,
    COLOR_KEYS,
    FONT_KEYS,
    HIGHLIGHT_IDS,
    ICON_IDS,
    MAX_ICON_BYTES,
    MAX_LOGO_BYTES,
    applyThemeEdit,
    describeCustomization,
    describeThemeOptions,
    describeVariant,
    newCustomization,
    newVariant,
    removeVariant,
    setDefaultVariant,
    summarizeCustomization,
    type ThemeEdit,
} from './branding.js';
import { SeedBibleError, type BrandingService } from './branding-service.js';
import { ImageInputError, LOGO_MIME_TYPES, loadImage } from './images.js';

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

/** Runs a tool, turning the errors meant for people into tool errors. */
async function run(body: () => Promise<unknown>) {
    try {
        return json(await body());
    } catch (err) {
        if (
            err instanceof SeedBibleError ||
            err instanceof BrandingEditError ||
            err instanceof ImageInputError
        ) {
            return error(err.message);
        }
        console.error('Branding tool failed:', err);
        return error(
            `Something went wrong: ${err instanceof Error ? err.message : String(err)}`
        );
    }
}

const brandingId = z
    .string()
    .min(1)
    .describe(
        'The Custom Branding’s id (from listCustomBrandings), e.g. "customization_…". Its exact name also works.'
    );

const colorValue = z
    .string()
    .nullable()
    .describe(
        'A CSS color such as "#1e40af", or null to reset to the base theme.'
    );

const colorsParam = z
    .record(z.string(), colorValue)
    .optional()
    .describe(
        `Theme colors to set, by key. Keys: ${COLOR_KEYS.join(', ')}. Use getThemeOptions() for labels and the base themes' values. A null value resets that color to the base theme.`
    );

const fontsParam = z
    .record(z.string(), z.string().nullable())
    .optional()
    .describe(
        `Theme fonts to set, by key. Keys: ${FONT_KEYS.join(', ')}. Values: a preset (Newsreader, System UI, Roboto, Open Sans, Playfair Display, Cormorant Garamond, Plus Jakarta Sans), any Google Font name (e.g. "Lora"), or a CSS font stack. A null value resets that font.`
    );

const highlightColorsParam = z
    .record(
        z.string(),
        z
            .object({
                color: colorValue.optional(),
                fontColor: colorValue.optional(),
                wordsOfJesusFontColor: colorValue.optional(),
            })
            .nullable()
    )
    .optional()
    .describe(
        `Verse highlight colors to set, by highlight id (${HIGHLIGHT_IDS.join(', ')}). Each sets any of color (background), fontColor and wordsOfJesusFontColor. A null value resets the whole highlight.`
    );

const baseThemeParam = z
    .enum(['light', 'dark'])
    .describe(
        'The built-in theme this theme starts from. Anything the theme doesn’t set comes from it, and it decides whether this is a Light or a Dark theme.'
    );

export interface BrandingToolsOptions {
    apiBase: string;
    /** The signed-in user's branding service. */
    service: BrandingService;
    fetchImpl?: typeof fetch;
}

export function registerBrandingTools(
    server: McpServer,
    options: BrandingToolsOptions
): void {
    const { service, apiBase } = options;

    const resolveTranslation = async (value: string) => {
        const id = await resolveTranslationId(apiBase, value);
        if (!id) {
            throw new BrandingEditError(
                `Unknown translation "${value}". Use listTranslations() to find translation ids.`
            );
        }
        return id;
    };

    server.registerTool(
        'getSeedBibleAccount',
        {
            description:
                'Show which Seed Bible account this connection is signed in as.',
            inputSchema: {},
            annotations: { readOnlyHint: true },
        },
        () => run(() => service.getAccount())
    );

    server.registerTool(
        'listCustomBrandings',
        {
            description:
                'List the signed-in user’s Seed Bible Custom Brandings: the ones they made and the ones shared with them. A Custom Branding gives a ministry or church its own Seed Bible, with its name, logo, colors, fonts and default translation. Each result has its id, name, the user’s role, its themes, and the link that opens Seed Bible with it applied.',
            inputSchema: {},
            annotations: { readOnlyHint: true },
        },
        () =>
            run(async () => {
                const all = await service.list();
                return {
                    total: all.length,
                    brandings: all.map(summarizeCustomization),
                };
            })
    );

    server.registerTool(
        'getCustomBranding',
        {
            description:
                'Get the details of one Custom Branding: its name, logo, icons, default translation, link, its themes (colors, fonts and highlight colors each theme sets, and which theme is the Light, Dark and fallback default), and its extension settings.',
            inputSchema: { brandingId },
            annotations: { readOnlyHint: true },
        },
        ({ brandingId }) =>
            run(async () =>
                describeCustomization(await service.get(brandingId))
            )
    );

    server.registerTool(
        'createCustomBranding',
        {
            description:
                'Create a new Custom Branding for the signed-in user. It starts with one theme based on the built-in Light theme; use the other tools to set its logo, details and themes. Returns the new branding’s details, including its link.',
            inputSchema: {
                name: z
                    .string()
                    .min(1)
                    .max(200)
                    .describe(
                        'The branding’s name, e.g. the church or ministry’s name.'
                    ),
                defaultTranslationId: z
                    .string()
                    .optional()
                    .describe(
                        'The translation readers start in, e.g. "BSB" or a translation id from listTranslations(). Leave it out to use Seed Bible’s default for each reader’s language.'
                    ),
            },
        },
        ({ name, defaultTranslationId }) =>
            run(async () => {
                const translation = defaultTranslationId
                    ? await resolveTranslation(defaultTranslationId)
                    : undefined;
                const now = service.timestamp();
                const located = await service.create(
                    name.trim(),
                    (studioId) => {
                        const c = newCustomization({
                            id: service.generateId('customization'),
                            name: name.trim(),
                            studioId,
                            variant: newVariant(
                                service.generateId('variant'),
                                'Light',
                                'light',
                                now
                            ),
                            now,
                        });
                        return translation
                            ? { ...c, defaultTranslationId: translation }
                            : c;
                    }
                );
                return describeCustomization(located);
            })
    );

    server.registerTool(
        'updateCustomBranding',
        {
            description:
                'Change a Custom Branding’s general details: its name and the translation readers start in. Only the fields you pass change.',
            inputSchema: {
                brandingId,
                name: z
                    .string()
                    .min(1)
                    .max(200)
                    .optional()
                    .describe('A new name for the branding.'),
                defaultTranslationId: z
                    .string()
                    .nullable()
                    .optional()
                    .describe(
                        'The translation readers start in, e.g. "BSB" or a translation id from listTranslations(). null removes it, so readers get Seed Bible’s default for their language.'
                    ),
            },
        },
        ({ brandingId, name, defaultTranslationId }) =>
            run(async () => {
                if (name === undefined && defaultTranslationId === undefined) {
                    throw new BrandingEditError(
                        'Nothing to change: pass a name or a defaultTranslationId.'
                    );
                }
                const translation =
                    typeof defaultTranslationId === 'string'
                        ? await resolveTranslation(defaultTranslationId)
                        : defaultTranslationId;
                const located = await service.update(brandingId, (c) => {
                    const next = { ...c };
                    if (name !== undefined) {
                        const trimmed = name.trim();
                        if (!trimmed) {
                            throw new BrandingEditError(
                                'A Custom Branding’s name can’t be empty.'
                            );
                        }
                        next.name = trimmed;
                    }
                    if (translation === null) {
                        delete next.defaultTranslationId;
                    } else if (translation !== undefined) {
                        next.defaultTranslationId = translation;
                    }
                    return next;
                });
                return summarizeCustomization(located);
            })
    );

    server.registerTool(
        'setCustomBrandingLogo',
        {
            description:
                'Set or remove a Custom Branding’s logo. The image is uploaded to Seed Bible, from a public URL or from base64 data. PNG, JPEG, WebP, GIF or SVG, up to 5 MB. Seed Bible shows the logo in a square, so a square image with some padding looks best.',
            inputSchema: {
                brandingId,
                imageUrl: z
                    .string()
                    .url()
                    .optional()
                    .describe('A public https URL of the logo image.'),
                imageBase64: z
                    .string()
                    .optional()
                    .describe(
                        'The logo image as base64 (a data: URL works too). Use when the image isn’t online.'
                    ),
                remove: z
                    .boolean()
                    .optional()
                    .describe('true removes the logo instead of setting one.'),
            },
        },
        ({ brandingId, imageUrl, imageBase64, remove }) =>
            run(async () => {
                if (remove) {
                    if (imageUrl || imageBase64) {
                        throw new BrandingEditError(
                            'Pass either remove or an image, not both.'
                        );
                    }
                    const located = await service.update(brandingId, (c) => ({
                        ...c,
                        logoUrl: null,
                    }));
                    return summarizeCustomization(located);
                }
                const image = await loadImage(
                    { url: imageUrl, base64: imageBase64 },
                    {
                        maxBytes: MAX_LOGO_BYTES,
                        allowedTypes: LOGO_MIME_TYPES,
                        fetchImpl: options.fetchImpl,
                    }
                );
                const target = await service.get(brandingId);
                const url = await service.uploadFile(
                    target,
                    image.bytes,
                    image.mimeType
                );
                const located = await service.update(
                    target.customization.id,
                    (c) => ({ ...c, logoUrl: url })
                );
                return summarizeCustomization(located);
            })
    );

    server.registerTool(
        'setCustomBrandingIcon',
        {
            description: `Replace one of Seed Bible's navigation icons with an SVG for a Custom Branding, or put the app's own icon back. Icons: books, search, today, share, chat, discover. The SVG is used as a single-color mask, so only its shape matters; up to 256 KB.`,
            inputSchema: {
                brandingId,
                icon: z
                    .enum(ICON_IDS)
                    .describe('Which navigation icon to replace.'),
                svg: z
                    .string()
                    .optional()
                    .describe('The icon’s SVG markup, starting with <svg.'),
                svgUrl: z
                    .string()
                    .url()
                    .optional()
                    .describe('A public https URL of the SVG file.'),
                remove: z
                    .boolean()
                    .optional()
                    .describe('true puts the app’s own icon back.'),
            },
        },
        ({ brandingId, icon, svg, svgUrl, remove }) =>
            run(async () => {
                if (remove) {
                    if (svg || svgUrl) {
                        throw new BrandingEditError(
                            'Pass either remove or an SVG, not both.'
                        );
                    }
                    const located = await service.update(brandingId, (c) => {
                        const icons = { ...c.icons };
                        delete icons[icon];
                        return { ...c, icons };
                    });
                    return describeCustomization(located).icons;
                }
                const image = await loadImage(
                    { url: svgUrl, svg },
                    {
                        maxBytes: MAX_ICON_BYTES,
                        allowedTypes: ['image/svg+xml'],
                        fetchImpl: options.fetchImpl,
                    }
                );
                const target = await service.get(brandingId);
                const url = await service.uploadFile(
                    target,
                    image.bytes,
                    image.mimeType
                );
                const located = await service.update(
                    target.customization.id,
                    (c) => ({ ...c, icons: { ...c.icons, [icon]: url } })
                );
                return describeCustomization(located).icons;
            })
    );

    server.registerTool(
        'getThemeOptions',
        {
            description:
                'List what a Custom Branding theme can set: the base themes, every color key (with its label and the Light and Dark values it inherits), the font keys and presets, the verse highlight colors, and the icons. Call this before configuring a theme.',
            inputSchema: {},
            annotations: { readOnlyHint: true },
        },
        async () => json(describeThemeOptions())
    );

    const themeEditParams = {
        colors: colorsParam,
        fonts: fontsParam,
        highlightColors: highlightColorsParam,
        makeDefault: z
            .boolean()
            .optional()
            .describe(
                'true makes this the default theme for its kind: the Light default for a Light-based theme, the Dark default for a Dark-based one.'
            ),
    };

    server.registerTool(
        'addCustomBrandingTheme',
        {
            description:
                'Add a theme to a Custom Branding, such as a Dark version of its colors. Readers can pick between a branding’s themes; the Light and Dark defaults are used for readers in light and dark mode.',
            inputSchema: {
                brandingId,
                name: z
                    .string()
                    .min(1)
                    .max(100)
                    .describe('The theme’s name, e.g. "Dark".'),
                baseTheme: baseThemeParam,
                ...themeEditParams,
            },
        },
        ({
            brandingId,
            name,
            baseTheme,
            colors,
            fonts,
            highlightColors,
            makeDefault,
        }) =>
            run(async () => {
                let addedId = '';
                const located = await service.update(brandingId, (c) => {
                    const now = service.timestamp();
                    const variant = applyThemeEdit(
                        newVariant(
                            service.generateId('variant'),
                            name.trim() || 'Theme',
                            baseTheme,
                            now
                        ),
                        { colors, fonts, highlightColors },
                        now
                    );
                    addedId = variant.id;
                    const next = { ...c, variants: [...c.variants, variant] };
                    return makeDefault
                        ? setDefaultVariant(next, variant.id)
                        : next;
                });
                const c = located.customization;
                return describeVariant(
                    c,
                    c.variants.find((v) => v.id === addedId)!
                );
            })
    );

    server.registerTool(
        'updateCustomBrandingTheme',
        {
            description:
                'Configure one of a Custom Branding’s themes: rename it, change its base theme, set or reset colors, fonts and verse highlight colors, or make it a default. Only what you pass changes. Setting primaryColor also sets secondaryColor and tertiaryColor to lighter shades of it, unless they were changed by hand.',
            inputSchema: {
                brandingId,
                themeId: z
                    .string()
                    .min(1)
                    .describe(
                        'The theme’s id (from getCustomBranding). Its exact name also works.'
                    ),
                name: z
                    .string()
                    .min(1)
                    .max(100)
                    .optional()
                    .describe('A new name for the theme.'),
                baseTheme: baseThemeParam.optional(),
                ...themeEditParams,
            },
        },
        ({
            brandingId,
            themeId,
            name,
            baseTheme,
            colors,
            fonts,
            highlightColors,
            makeDefault,
        }) =>
            run(async () => {
                let editedId = '';
                const located = await service.update(brandingId, (c) => {
                    const variant =
                        c.variants.find((v) => v.id === themeId) ??
                        c.variants.find(
                            (v) =>
                                v.name.toLowerCase() === themeId.toLowerCase()
                        );
                    if (!variant) {
                        throw new BrandingEditError(
                            `This Custom Branding has no theme "${themeId}". Its themes: ${c.variants.map((v) => `${v.name} (${v.id})`).join(', ')}.`
                        );
                    }
                    editedId = variant.id;
                    const edit: ThemeEdit = {
                        name,
                        baseTheme,
                        colors,
                        fonts,
                        highlightColors,
                    };
                    const edited = applyThemeEdit(
                        variant,
                        edit,
                        service.timestamp()
                    );
                    const next = {
                        ...c,
                        variants: c.variants.map((v) =>
                            v.id === variant.id ? edited : v
                        ),
                    };
                    return makeDefault
                        ? setDefaultVariant(next, variant.id)
                        : next;
                });
                const c = located.customization;
                return describeVariant(
                    c,
                    c.variants.find((v) => v.id === editedId)!
                );
            })
    );

    server.registerTool(
        'deleteCustomBrandingTheme',
        {
            description:
                'Delete one of a Custom Branding’s themes. A branding keeps at least one theme; if the deleted theme was a default, another theme of the same kind takes its place.',
            inputSchema: {
                brandingId,
                themeId: z
                    .string()
                    .min(1)
                    .describe(
                        'The id of the theme to delete (from getCustomBranding).'
                    ),
            },
            annotations: { destructiveHint: true },
        },
        ({ brandingId, themeId }) =>
            run(async () => {
                const located = await service.update(brandingId, (c) =>
                    removeVariant(c, themeId)
                );
                const c = located.customization;
                return {
                    deleted: themeId,
                    themes: c.variants.map((v) => describeVariant(c, v)),
                };
            })
    );
}
