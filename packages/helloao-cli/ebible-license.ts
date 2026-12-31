import { License } from '@helloao/tools/generation/index.js';
import { log } from '@helloao/tools';
import { getEBibleLicense } from '@helloao/tools/sourcing/licenses.js';

export {
    ccLicenseFromCode,
    ccLicenseFromUrl,
    ebibleIdFromUrl,
    extractCcLicenseFromDetailsHtml,
    isPublicDomainCopyrightText,
} from '@helloao/tools/sourcing/licenses.js';

/**
 * Fetches the ebible.org translation details page for the given source and
 * attempts to determine the translation's license.
 *
 * Detection order:
 * 1. Look for a link to creativecommons.org on the details page.
 * 2. If none is found (or the page can't be fetched), fall back to
 *    searching the copyright text for "public domain".
 * 3. Otherwise, the license is undetermined and null is returned.
 */
export async function detectEBibleLicense(source: {
    id: string;
    copyright: string;
}): Promise<License | null> {
    const logger = log.getLogger();
    let html: string | null = null;

    try {
        const response = await fetch(
            `https://ebible.org/Scriptures/details.php?id=${source.id}`
        );
        if (response.ok) {
            html = await response.text();
        }
    } catch (err) {
        logger.warn(
            `Failed to fetch ebible.org details page for ${source.id}:`,
            err
        );
    }

    return getEBibleLicense(source.copyright, html);
}
