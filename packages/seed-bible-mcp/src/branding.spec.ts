import {
    BrandingEditError,
    applyThemeEdit,
    fillSchemeDefaults,
    lightenColor,
    newVariant,
    normalizeColor,
    normalizeFont,
    parseCustomization,
    removeVariant,
    setDefaultVariant,
    shareLink,
    type StoredCustomization,
    type StoredVariant,
} from './branding';

function variant(
    id: string,
    baseTheme: string,
    themes: Record<string, string> = {}
): StoredVariant {
    return {
        id,
        name: id,
        baseTheme,
        themes,
        highlightColors: {},
        createdAt: 1,
        updatedAt: 1,
    };
}

function customization(
    variants: StoredVariant[],
    extra: Partial<StoredCustomization> = {}
): StoredCustomization {
    return {
        id: 'customization_1',
        name: 'Grace',
        variants,
        defaultVariantId: variants[0]!.id,
        createdAt: 1,
        updatedAt: 1,
        ...extra,
    };
}

describe('parseCustomization()', () => {
    it('keeps fields it does not know about', () => {
        const parsed = parseCustomization({
            ...customization([variant('v1', 'light')]),
            extensionSettings: { ext_a: 'hidden' },
            someFutureField: { x: 1 },
        });
        expect(parsed).toMatchObject({
            extensionSettings: { ext_a: 'hidden' },
            someFutureField: { x: 1 },
        });
    });

    it('fills in the Light default and treats a missing base theme as light', () => {
        const parsed = parseCustomization({
            id: 'c',
            name: 'Old',
            variants: [
                {
                    id: 'v1',
                    name: 'One',
                    themes: {},
                    createdAt: 1,
                    updatedAt: 1,
                },
            ],
            defaultVariantId: 'v1',
            createdAt: 1,
            updatedAt: 1,
        });
        expect(parsed?.variants[0]!.baseTheme).toBe('light');
        expect(parsed?.defaultLightVariantId).toBe('v1');
        expect(parsed?.defaultDarkVariantId).toBeUndefined();
    });

    it('rejects records that are not Custom Brandings', () => {
        expect(parseCustomization(null)).toBeNull();
        expect(parseCustomization({ id: 'c', name: 'x' })).toBeNull();
        expect(
            parseCustomization({
                ...customization([variant('v1', 'light')]),
                defaultVariantId: 'missing',
            })
        ).toBeNull();
    });
});

describe('applyThemeEdit()', () => {
    it('moves secondary and tertiary along with the primary color', () => {
        const edited = applyThemeEdit(
            variant('v', 'light'),
            { colors: { primaryColor: '#1E40AF' } },
            5
        );
        expect(edited.themes).toEqual({
            primaryColor: '#1e40af',
            secondaryColor: lightenColor('#1e40af', 0.35),
            tertiaryColor: lightenColor('#1e40af', 0.55),
        });
        expect(edited.updatedAt).toBe(5);
    });

    it('keeps a secondary color that was set by hand', () => {
        const edited = applyThemeEdit(
            variant('v', 'light', {
                primaryColor: '#1e40af',
                secondaryColor: '#ffcc00',
            }),
            { colors: { primaryColor: '#065f46' } },
            5
        );
        expect(edited.themes.secondaryColor).toBe('#ffcc00');
        expect(edited.themes.tertiaryColor).toBe(lightenColor('#065f46', 0.55));
    });

    it('uses a secondary color given in the same edit', () => {
        const edited = applyThemeEdit(
            variant('v', 'light'),
            { colors: { primaryColor: '#1e40af', secondaryColor: '#eeeeee' } },
            5
        );
        expect(edited.themes.secondaryColor).toBe('#eeeeee');
    });

    it('resets colors, fonts and highlights given as null', () => {
        const start: StoredVariant = {
            ...variant('v', 'dark', {
                background: '#000000',
                fontFamily: 'Roboto, sans-serif',
            }),
            highlightColors: { yellow: { color: '#ffff00' } },
        };
        const edited = applyThemeEdit(
            start,
            {
                colors: { background: null },
                fonts: { fontFamily: null },
                highlightColors: { yellow: null },
            },
            5
        );
        expect(edited.themes).toEqual({});
        expect(edited.highlightColors).toEqual({});
    });

    it('sets fonts from presets, Google Font names and stacks', () => {
        const edited = applyThemeEdit(
            variant('v', 'light'),
            {
                fonts: {
                    fontFamily: 'open sans',
                    verseFontFamily: 'Lora',
                    bookTitleFontFamily: 'Merriweather, Georgia, serif',
                },
            },
            5
        );
        expect(edited.themes).toEqual({
            fontFamily: 'Open Sans, sans-serif',
            verseFontFamily: 'Lora, sans-serif',
            bookTitleFontFamily: 'Merriweather, Georgia, serif',
        });
    });

    it('merges highlight colors', () => {
        const edited = applyThemeEdit(
            {
                ...variant('v', 'light'),
                highlightColors: { yellow: { color: '#ffff00' } },
            },
            { highlightColors: { yellow: { fontColor: '#111' } } },
            5
        );
        expect(edited.highlightColors).toEqual({
            yellow: { color: '#ffff00', fontColor: '#111' },
        });
    });

    it('explains unknown keys and unsafe values', () => {
        const v = variant('v', 'light');
        expect(() =>
            applyThemeEdit(v, { colors: { primary: '#fff' } }, 5)
        ).toThrow(BrandingEditError);
        expect(() =>
            applyThemeEdit(v, { colors: { background: 'red; x: y' } }, 5)
        ).toThrow(/isn't a color/);
        expect(() =>
            applyThemeEdit(v, { fonts: { fontFamily: 'a, b; c' } }, 5)
        ).toThrow(/isn't a font/);
        expect(() =>
            applyThemeEdit(
                v,
                { highlightColors: { teal: { color: '#fff' } } },
                5
            )
        ).toThrow(/isn't a highlight color/);
        expect(() => applyThemeEdit(v, { name: '  ' }, 5)).toThrow();
    });
});

describe('normalizeColor() and normalizeFont()', () => {
    it('accepts CSS colors and rejects anything else', () => {
        expect(normalizeColor('#ABC')).toBe('#abc');
        expect(normalizeColor('rgba(0, 0, 0, 0.5)')).toBe('rgba(0, 0, 0, 0.5)');
        expect(normalizeColor('Navy')).toBe('navy');
        expect(normalizeColor('currentcolor')).toBe('currentColor');
        expect(normalizeColor('url(x)')).toBeNull();
        expect(normalizeColor('#12345')).toBeNull();
        expect(normalizeColor('red}')).toBeNull();
    });

    it('turns a font name into a font value', () => {
        expect(normalizeFont('Newsreader')).toBe('Newsreader, serif');
        expect(normalizeFont('"Lora", serif')).toBe('Lora, serif');
        expect(normalizeFont('')).toBeNull();
    });
});

describe('default themes', () => {
    it('makes a Dark-based theme the Dark default', () => {
        const c = fillSchemeDefaults(
            customization([
                variant('l', 'light'),
                variant('d1', 'dark'),
                variant('d2', 'dark'),
            ])
        );
        expect(c.defaultDarkVariantId).toBe('d1');
        const next = setDefaultVariant(c, 'd2');
        expect(next.defaultDarkVariantId).toBe('d2');
        expect(next.defaultLightVariantId).toBe('l');
        // The fallback default stays on the Light theme it was already on.
        expect(next.defaultVariantId).toBe('l');
    });

    it('moves the defaults off a deleted theme', () => {
        const c = fillSchemeDefaults(
            customization([variant('l1', 'light'), variant('l2', 'light')])
        );
        const next = removeVariant(c, 'l1');
        expect(next.variants.map((v) => v.id)).toEqual(['l2']);
        expect(next.defaultVariantId).toBe('l2');
        expect(next.defaultLightVariantId).toBe('l2');
    });

    it('never deletes the last theme', () => {
        const c = customization([variant('l1', 'light')]);
        expect(() => removeVariant(c, 'l1')).toThrow(/at least one theme/);
        expect(() => removeVariant(c, 'nope')).toThrow(/no theme/);
    });

    it('starts a new theme with no overrides', () => {
        expect(newVariant('v', 'Dark', 'dark', 3)).toEqual({
            id: 'v',
            name: 'Dark',
            baseTheme: 'dark',
            themes: {},
            highlightColors: {},
            createdAt: 3,
            updatedAt: 3,
        });
    });
});

describe('shareLink()', () => {
    it('links to Seed Bible with the branding applied', () => {
        expect(shareLink('studio_1', 'customization_2')).toBe(
            'https://seedbible.org/?customization=studio_1.customization_2'
        );
    });
});
