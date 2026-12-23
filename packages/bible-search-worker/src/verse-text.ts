import { isUnspaced } from './tokenize.js';

/**
 * The parts of a verse's content in `/api/{translation}/complete.json`.
 */
export type VerseContent =
    | string
    | { text: string; poem?: number }
    | { lineBreak: true }
    | { heading: string }
    | { noteId: number };

/**
 * Joins the content of a verse into plain text, without its headings and footnotes.
 *
 * The API trims the whitespace around the parts, so it has to be added back. The published
 * simple format isn't used, because it joins adjacent parts without a space ("He gaveHis").
 */
export function getVerseText(content: VerseContent[]): string {
    let text = '';
    for (const part of content) {
        if (typeof part === 'object' && 'lineBreak' in part) {
            text = `${text.trimEnd()}\n`;
            continue;
        }
        const next =
            typeof part === 'string' ? part : 'text' in part ? part.text : '';
        if (!next) {
            continue;
        }
        if (typeof part === 'object' && 'poem' in part) {
            text = `${text.trimEnd()}\n`;
        } else if (needsSpace(text, next)) {
            text += ' ';
        }
        text += next;
    }
    return text.trim();
}

function needsSpace(before: string, after: string): boolean {
    const last = [...before.slice(-2)].at(-1);
    const first = [...after.slice(0, 2)][0];
    return !(
        !last ||
        /\s/u.test(last) ||
        /\s/u.test(first) ||
        // Opening punctuation belongs to what follows it, and other punctuation to what precedes it.
        /[\p{Ps}\p{Pi}]/u.test(last) ||
        (/\p{P}/u.test(first) && !/[\p{Ps}\p{Pi}\p{Pd}"'¿¡]/u.test(first)) ||
        // Chinese, Japanese, etc., including their full-width punctuation.
        isUnspaced(last) ||
        isUnspaced(first) ||
        /[\u3000-\u303f\uff00-\uffef]/u.test(last + first)
    );
}
