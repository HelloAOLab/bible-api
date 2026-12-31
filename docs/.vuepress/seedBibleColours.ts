// Turns a Custom Branding's colours into ones for the widget builder's card.

/** Four `#rrggbb` colours. */
export interface Palette {
    background: string;
    text: string;
    button: string;
    buttonText: string;
}

/** The usual colours, in black and white. */
export const LIGHT: Palette = {
    background: '#ffffff',
    text: '#161616',
    button: '#0b0b0b',
    buttonText: '#ffffff',
};
export const DARK: Palette = {
    background: '#1b1b1b',
    text: '#f4f4f4',
    button: '#ffffff',
    buttonText: '#111111',
};

/** What WCAG asks of ordinary text. */
const READABLE = 4.5;

const channels = (colour: string) =>
    [1, 3, 5].map((start) => parseInt(colour.slice(start, start + 2), 16));

/** `value` as `#rrggbb`, or null when it isn't a plain, solid colour. */
export function toHex(value: unknown): string | null {
    if (typeof value !== 'string') {
        return null;
    }
    const text = value.trim().toLowerCase();
    if (/^#[0-9a-f]{3}$/.test(text)) {
        return text.replace(/[0-9a-f]/g, '$&$&');
    }
    if (/^#[0-9a-f]{6}(ff)?$/.test(text)) {
        return text.slice(0, 7);
    }
    const rgb = /^rgb\((\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\)$/.exec(text);
    return rgb
        ? `#${rgb
              .slice(1)
              .map((n) =>
                  Math.min(255, Number(n)).toString(16).padStart(2, '0')
              )
              .join('')}`
        : null;
}

function luminance(colour: string): number {
    const [r, g, b] = channels(colour).map((channel) => {
        const c = channel / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
    const [x, y] = [luminance(a), luminance(b)];
    return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

/** Which of our black and white images shows up best on a colour. */
export const inkOn = (background: string): 'black' | 'white' =>
    contrast('#ffffff', background) >= contrast('#111111', background)
        ? 'white'
        : 'black';

const readableOn = (background: string, colour: string) =>
    contrast(background, colour) >= READABLE
        ? colour
        : inkOn(background) === 'white'
          ? '#ffffff'
          : '#111111';

/** `amount` (0-1) of the way from one colour to another. */
export function mix(from: string, to: string, amount: number): string {
    const end = channels(to);
    return `#${channels(from)
        .map((start, i) =>
            Math.round(start + (end[i] - start) * amount)
                .toString(16)
                .padStart(2, '0')
        )
        .join('')}`;
}

/**
 * The card's colours from those a theme sets, or null when it sets none of
 * them. Text that would be hard to read becomes black or white.
 */
export function paletteOf(
    theme: Record<string, unknown>,
    usual: Palette
): Palette | null {
    const background = toHex(theme.background);
    const text = toHex(theme.fontColor);
    const button = toHex(theme.primaryColor);
    if (!background && !text && !button) {
        return null;
    }
    const page = background ?? usual.background;
    const bar = button ?? usual.button;
    return {
        background: page,
        text: readableOn(page, text ?? usual.text),
        button: bar,
        buttonText: readableOn(
            bar,
            toHex(theme.primaryFontColor) ?? usual.buttonText
        ),
    };
}
