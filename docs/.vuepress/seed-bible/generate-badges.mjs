/**
 * Draws the "Open in Seed Bible" and "Add to Seed Bible" badges in every
 * language Seed Bible is translated into, for the widget builder
 * (../components/SeedBibleWidgetBuilder.vue), and writes the builder's words
 * to embed-languages.json next to this file.
 *
 * The words are the `widget-*` keys of Seed Bible's translation files,
 * taken from the release tag of the `seed-bible` version in
 * docs/package.json, like the guides. A language gets badges once every one
 * of those keys is translated; until then the builder uses English for it.
 * The English badges are in public/badges/, and are the pattern for the rest:
 * the mark, the name, the colours and the layout are read from them.
 *
 * The words are drawn as outlines, so they look the same on any computer.
 * HarfBuzz does the shaping that Arabic, Hindi, Khmer and others need.
 *
 * Each badge also gets an animated copy, named `-animated`: see
 * animateBadge.mjs.
 *
 * To try translations that aren't released, set SEED_BIBLE_I18N to a folder
 * of translation files.
 *
 * Usage: node .vuepress/seed-bible/generate-badges.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as hb from 'harfbuzzjs';
import { decompress } from 'wawoff2';
import { animateBadge, animateMark } from './animateBadge.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const badgesDir = path.join(here, '../public/badges');
const require = createRequire(import.meta.url);

const KEYS = {
    open: 'widget-badge-open',
    add: 'widget-badge-add',
    openShort: 'widget-open-short',
    addShort: 'widget-add-short',
    readBible: 'read-the-bible',
    readChapter: 'read-book-chapter-button',
    readPassage: 'widget-read-passage',
    readNamedPassage: 'widget-read-named-passage',
    description: 'widget-description',
    addOurExtension: 'widget-add-our-extension',
    dismiss: 'widget-dismiss',
    playlist: 'playlist-page-meta-description',
    readingPlan: 'reading-plan-page-meta-description',
    addFriend: 'friend-link-social-title',
    friendDescription: 'friend-link-meta-description',
};
const RIGHT_TO_LEFT = new Set(['ar', 'fa', 'he', 'ps', 'ug', 'ur']);
/** Second files for a language that has another: "iw" is "he". */
const ALIASES = new Set(['iw', 'no', 'tl']);
/** Where Intl's name for a language isn't what its speakers would look for. */
const NAMES = {
    gn: 'Avañe’ẽ',
    ind: 'Bahasa Indonesia',
    ms: 'Bahasa Melayu',
    uz: 'Oʻzbekcha',
    zu: 'isiZulu',
};

/** The folder with Seed Bible's translation files. */
async function translationsDir() {
    if (process.env.SEED_BIBLE_I18N) {
        return path.resolve(process.env.SEED_BIBLE_I18N);
    }
    const { version } = require('seed-bible/package.json');
    const dir = path.join(here, '../.cache/seed-bible-i18n', `v${version}`);
    if (existsSync(dir)) {
        return dir;
    }
    const url = `https://codeload.github.com/HelloAOLab/seed-bible/tar.gz/refs/tags/v${version}`;
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Could not download ${url} (HTTP ${response.status}).`);
    }
    const partial = `${dir}.partial`;
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true });
    execFileSync(
        'tar',
        [
            '-xz',
            '--strip-components=5',
            '-C',
            partial,
            `seed-bible-${version}/packages/seed-bible/seed-bible/i18n`,
        ],
        { input: Buffer.from(await response.arrayBuffer()) }
    );
    await rename(partial, dir);
    return dir;
}

// The first family that has every letter of a line is the one it's drawn in.
const FAMILIES = [
    'plus-jakarta-sans',
    'noto-sans',
    'noto-sans-arabic',
    'noto-sans-hebrew',
    'noto-sans-ethiopic',
    'noto-sans-devanagari',
    'noto-sans-bengali',
    'noto-sans-gujarati',
    'noto-sans-gurmukhi',
    'noto-sans-kannada',
    'noto-sans-malayalam',
    'noto-sans-tamil',
    'noto-sans-telugu',
    'noto-sans-thai',
    'noto-sans-lao',
    'noto-sans-khmer',
    'noto-sans-myanmar',
    'noto-sans-georgian',
    'noto-sans-jp',
    'noto-sans-kr',
    'noto-sans-sc',
];
const WORDS_WEIGHT = 500;

/** A family's files, each with the characters it covers. */
const familyFiles = new Map();
function filesOf(family) {
    if (!familyFiles.has(family)) {
        const css = require.resolve(`@fontsource-variable/${family}/wght.css`);
        const files = [
            ...readFileSync(css, 'utf8').matchAll(
                /url\(([^)]+)\)[\s\S]*?unicode-range:\s*([^;]+);/g
            ),
        ].map(([, file, ranges]) => ({
            file: path.join(path.dirname(css), file),
            ranges: ranges.split(',').map((range) => {
                const [from, to = from] = range
                    .trim()
                    .replace(/^U\+/i, '')
                    .split('-');
                return [parseInt(from, 16), parseInt(to, 16)];
            }),
        }));
        familyFiles.set(family, files);
    }
    return familyFiles.get(family);
}

const fonts = new Map();
async function loadFont(file) {
    if (!fonts.has(file)) {
        const data = await decompress(readFileSync(file));
        const face = new hb.Face(new hb.Blob(new Uint8Array(data)));
        const font = new hb.Font(face);
        font.setVariations([new hb.Variation('wght', WORDS_WEIGHT)]);
        fonts.set(file, { font, unitsPerEm: face.upem });
    }
    return fonts.get(file);
}

/** Splits a word into runs that one font file each can draw, or null. */
function splitByFile(word, family) {
    const runs = [];
    for (const char of word) {
        const last = runs.at(-1);
        // Joiners go with the letters before them.
        if (last && /\p{Cf}/u.test(char)) {
            last.text += char;
            continue;
        }
        const code = char.codePointAt(0);
        const covers = ({ ranges }) =>
            ranges.some(([from, to]) => code >= from && code <= to);
        const file =
            last && covers(last.file)
                ? last.file
                : filesOf(family).find(covers);
        if (!file) {
            return null;
        }
        if (last?.file === file) {
            last.text += char;
        } else {
            runs.push({ text: char, file });
        }
    }
    return runs;
}

/** A word's glyphs, left to right, or null if the family lacks a letter. */
async function shapeWord(word, family, rightToLeft) {
    const runs = splitByFile(word, family);
    if (!runs) {
        return null;
    }
    const glyphs = [];
    for (const { text, file } of rightToLeft ? runs.reverse() : runs) {
        const { font, unitsPerEm } = await loadFont(file.file);
        const buffer = new hb.Buffer();
        buffer.addText(text);
        buffer.guessSegmentProperties();
        hb.shape(font, buffer);
        for (const glyph of buffer.getGlyphInfosAndPositions()) {
            if (glyph.codepoint === 0) {
                return null;
            }
            glyphs.push({ ...glyph, font, unitsPerEm });
        }
    }
    return glyphs;
}

const round = (value) => String(Math.round(value * 100) / 100);

/** Between words, in ems: wider than the fonts' own, for such small text. */
const WORD_SPACE = 0.34;

/** A line of text as an SVG path from x = 0, or null if no font has it all. */
async function drawLine(text, size, rightToLeft) {
    const words = text.split(/\s+/);
    if (rightToLeft) {
        words.reverse();
    }
    for (const family of FAMILIES) {
        const shaped = [];
        for (const word of words) {
            shaped.push(await shapeWord(word, family, rightToLeft));
        }
        if (shaped.includes(null)) {
            continue;
        }
        let x = 0;
        let d = '';
        for (const [index, glyphs] of shaped.entries()) {
            x += index > 0 ? WORD_SPACE * size : 0;
            for (const glyph of glyphs) {
                const scale = size / glyph.unitsPerEm;
                const left = x + (glyph.xOffset ?? 0) * scale;
                const up = (glyph.yOffset ?? 0) * scale;
                d += glyph.font
                    .glyphToPath(glyph.codepoint)
                    .replace(
                        /(-?[\d.]+)[ ,]+(-?[\d.]+)/g,
                        (_, px, py) =>
                            `${round(left + px * scale)} ${round(-up - py * scale)}`
                    );
                x += (glyph.xAdvance ?? 0) * scale;
            }
        }
        return { d, width: x };
    }
    return null;
}

const TEXT_SIZE = 12;
const MARK_WIDTH = 46.2;
const START = 18;
const GAP = 14;
const END = 20;

/** The shared parts of a badge, from the English one. */
function readPattern(ink) {
    const svg = readFileSync(
        path.join(badgesDir, `open-in-seed-bible-${ink}.svg`),
        'utf8'
    );
    const [, fill, stroke] = /<rect[^>]*fill="([^"]+)" stroke="([^"]+)"/.exec(
        svg
    );
    const [mark, , name] = [...svg.matchAll(/ d="([^"]+)"/g)].map(([, d]) => d);
    return {
        fill,
        stroke,
        mark,
        name,
        text: /<g fill="([^"]+)"/.exec(svg)[1],
        width: Number(/width="(\d+)"/.exec(svg)[1]),
        viewBox: /<svg x=[^>]*viewBox="([^"]+)"/.exec(svg)[1],
    };
}
const PATTERNS = { black: readPattern('black'), white: readPattern('white') };
const NAME_WIDTH = PATTERNS.black.width - START - MARK_WIDTH - GAP - END;

const escapeXml = (text) =>
    text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Lays out one badge. The words go above the name, below it, or on both
 * sides, wherever the language puts them. Null if no font can draw them.
 */
async function layOutBadge(phrase, rightToLeft) {
    const [above, below] = phrase
        .split('{{name}}')
        .map((words) => words.trim());
    const words = [];
    for (const [text, y] of [
        [above, below ? 19 : 25.5],
        [below, above ? 53 : 48],
    ]) {
        if (text) {
            const line = await drawLine(text, TEXT_SIZE, rightToLeft);
            if (!line) {
                return null;
            }
            words.push({ ...line, y });
        }
    }
    const nameY = above && below ? 38 : below ? 31 : 47;
    const textWidth = Math.max(NAME_WIDTH, ...words.map(({ width }) => width));
    const width = Math.ceil(START + MARK_WIDTH + GAP + textWidth + END);
    const at = (lineWidth) =>
        round(
            rightToLeft
                ? width - START - MARK_WIDTH - GAP - lineWidth
                : START + MARK_WIDTH + GAP
        );
    const markX = round(rightToLeft ? width - START - MARK_WIDTH : START);
    const title = escapeXml(phrase.replace('{{name}}', 'Seed Bible'));

    const svg = ({ fill, stroke, text, mark, viewBox, name }) =>
        [
            `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="64" viewBox="0 0 ${width} 64" role="img">`,
            `<title>${title}</title>`,
            `<rect x=".5" y=".5" width="${width - 1}" height="63" rx="10" fill="${fill}" stroke="${stroke}"/>`,
            `<g fill="${text}">`,
            `<svg x="${markX}" y="19.5" width="${MARK_WIDTH}" height="25" viewBox="${viewBox}"><path d="${mark}"/></svg>`,
            ...words.map(
                (line) =>
                    `<path transform="translate(${at(line.width)} ${line.y})" d="${line.d}"/>`
            ),
            `<path transform="translate(${at(NAME_WIDTH)} ${nameY})" d="${name}"/>`,
            '</g></svg>\n',
        ].join('');
    return { width, svg };
}

/** A language's name in that language, with a capital where it has them. */
function nameOf(id) {
    if (NAMES[id]) {
        return NAMES[id];
    }
    const name = new Intl.DisplayNames([id], { type: 'language' }).of(id) ?? id;
    return /^[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}]/u.test(name)
        ? name[0].toLocaleUpperCase(id) + name.slice(1)
        : name;
}

const i18nDir = await translationsDir();
const languages = [];
const drawnIds = [];

for (const entry of readdirSync(badgesDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
        await rm(path.join(badgesDir, entry.name), { recursive: true });
    }
}

for (const name of [
    'open-in-seed-bible',
    'add-to-seed-bible',
    'seed-bible-icon',
    'seed-bible-icon-round',
]) {
    for (const ink of ['black', 'white']) {
        const file = path.join(badgesDir, `${name}-${ink}`);
        await writeFile(
            `${file}-animated.svg`,
            animateBadge(readFileSync(`${file}.svg`, 'utf8'))
        );
    }
}

for (const ink of ['black', 'white']) {
    const file = path.join(badgesDir, `seed-bible-mark-${ink}`);
    await writeFile(
        `${file}-animated.svg`,
        animateMark(readFileSync(`${file}.svg`, 'utf8'))
    );
}

for (const file of readdirSync(i18nDir).sort()) {
    const id = path.basename(file, '.json');
    if (!file.endsWith('.json') || ALIASES.has(id)) {
        continue;
    }
    const language = { id, name: nameOf(id) };
    languages.push(language);
    const translations = JSON.parse(
        readFileSync(path.join(i18nDir, file), 'utf8')
    );
    const words = Object.fromEntries(
        Object.entries(KEYS).map(([name, key]) => [
            name,
            translations[key]?.trim(),
        ])
    );
    // English is built in to ../seedBibleEmbed.ts, with its badges.
    if (id === 'en' || Object.values(words).some((phrase) => !phrase)) {
        continue;
    }
    const rightToLeft = RIGHT_TO_LEFT.has(id);
    const open = await layOutBadge(words.open, rightToLeft);
    const add = await layOutBadge(words.add, rightToLeft);
    if (!open || !add) {
        console.warn(
            `No font in generate-badges.mjs has every letter of the ${id} badges; leaving them out.`
        );
        continue;
    }
    await mkdir(path.join(badgesDir, id));
    for (const [name, badge] of [
        ['open-in-seed-bible', open],
        ['add-to-seed-bible', add],
    ]) {
        for (const ink of ['black', 'white']) {
            const svg = badge.svg(PATTERNS[ink]);
            const file = path.join(badgesDir, id, `${name}-${ink}`);
            await writeFile(`${file}.svg`, svg);
            await writeFile(`${file}-animated.svg`, animateBadge(svg));
        }
    }
    language.words = {
        ...words,
        rightToLeft,
        badges: {
            folder: `${id}/`,
            openWidth: open.width,
            addWidth: add.width,
        },
    };
    drawnIds.push(id);
}

languages.sort((a, b) => a.name.localeCompare(b.name, 'en'));
await writeFile(
    path.join(here, 'embed-languages.json'),
    `${JSON.stringify(languages, null, 2)}\n`
);
console.log(
    `Seed Bible badges drawn in ${drawnIds.length} of ${languages.length - 1} other languages${drawnIds.length ? `: ${drawnIds.join(', ')}` : ''}`
);
