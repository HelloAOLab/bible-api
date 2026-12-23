import { SaxesParser } from 'saxes';
import { findLocation } from './locations.js';
import type { Issues } from './report.js';

// The USX parser was written for files that people had checked. These limits keep it from running for minutes, or out of
// memory, because of files that no real Bible has. They are far above what real files need.

const MAX_DEPTH = 50;
const MAX_VERSE_NUMBER = 999;
/** The parser goes over all of a paragraph again for every part of it. This is about 10 seconds of that. */
const MAX_COST = 200_000_000;

/**
 * Checks that the file is well-formed XML that the USX parser can handle.
 * The DOM parser accepts anything, and silently loses text when the XML is broken.
 * @param converted Whether it was made from another format. The lines of the XML mean nothing to people then.
 */
export function checkXml(
    content: string,
    issues: Issues,
    converted = false
): boolean {
    const parser = new SaxesParser();
    let depth = 0;
    let parts = 0;
    let cost = 0;
    let paragraphDepth = 0;
    parser.on('error', (error) => {
        throw error;
    });
    parser.on('opentag', ({ name, attributes }) => {
        depth += 1;
        parts += 1;
        if (depth > MAX_DEPTH) {
            parser.fail('The elements are nested too deeply');
        }
        if (name === 'para' && paragraphDepth === 0) {
            paragraphDepth = depth;
            parts = 0;
        }
        if (
            name === 'verse' &&
            parseInt(attributes.number ?? '', 10) > MAX_VERSE_NUMBER
        ) {
            parser.fail(`"${attributes.number ?? ''}" is not a verse number`);
        }
    });
    parser.on('text', () => {
        parts += 1;
    });
    parser.on('closetag', () => {
        if (depth === paragraphDepth) {
            cost += parts ** 2;
            paragraphDepth = 0;
            if (cost > MAX_COST) {
                parser.fail(
                    'The paragraphs up to here have too many parts. Split them up'
                );
            }
        }
        depth -= 1;
    });
    try {
        parser.write(content).close();
        return true;
    } catch (error) {
        const { message, ...location } = findLocation(error);
        issues.error({
            code: 'parse_error',
            message,
            ...(converted ? {} : location),
        });
        return false;
    }
}
