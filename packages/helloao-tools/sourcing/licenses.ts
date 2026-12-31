import type { License } from '../generation/common-types.js';

/**
 * Maps a Creative Commons license code (the path segment that follows
 * `/licenses/` or `/publicdomain/` in a creativecommons.org URL) to the
 * structured license terms that it implies.
 */
const CC_LICENSE_TERMS: Record<string, License> = {
    zero: {
        attribution: 'not-required',
        commercialUse: 'allowed',
        derivatives: 'allowed',
        copyleft: false,
        publicDomain: true,
    },
    mark: {
        attribution: 'not-required',
        commercialUse: 'allowed',
        derivatives: 'allowed',
        copyleft: false,
        publicDomain: true,
    },
    by: {
        attribution: 'required',
        commercialUse: 'allowed',
        derivatives: 'allowed',
        copyleft: false,
        publicDomain: false,
    },
    'by-sa': {
        attribution: 'required',
        commercialUse: 'allowed',
        derivatives: 'allowed',
        copyleft: true,
        publicDomain: false,
    },
    'by-nd': {
        attribution: 'required',
        commercialUse: 'allowed',
        derivatives: 'not-allowed',
        copyleft: false,
        publicDomain: false,
    },
    'by-nc': {
        attribution: 'required',
        commercialUse: 'not-allowed',
        derivatives: 'allowed',
        copyleft: false,
        publicDomain: false,
    },
    'by-nc-sa': {
        attribution: 'required',
        commercialUse: 'not-allowed',
        derivatives: 'allowed',
        copyleft: true,
        publicDomain: false,
    },
    'by-nc-nd': {
        attribution: 'required',
        commercialUse: 'not-allowed',
        derivatives: 'not-allowed',
        copyleft: false,
        publicDomain: false,
    },
};

const CC_URL_PATTERN =
    /(?:www\.)?creativecommons\.org\/(?:licenses|publicdomain)\/([a-zA-Z-]+)\/[0-9.]+/i;

/**
 * Parses a creativecommons.org URL and returns the license terms that it implies.
 * Returns null if the URL isn't a recognized creativecommons.org license URL.
 */
export function ccLicenseFromUrl(url: string): License | null {
    const match = url.match(CC_URL_PATTERN);
    if (!match) {
        return null;
    }

    return ccLicenseFromCode(match[1]);
}

/**
 * Gets the license terms implied by the given Creative Commons license code (e.g. `by-sa`, `by-nc-nd`, `zero`).
 * Returns null if the code isn't recognized.
 */
export function ccLicenseFromCode(code: string): License | null {
    const terms = CC_LICENSE_TERMS[code.toLowerCase()];
    return terms ? { ...terms } : null;
}

/**
 * Scans the HTML of an ebible.org translation details page for a link to
 * creativecommons.org and returns the license terms that it implies.
 * Returns null if no such link is found.
 */
export function extractCcLicenseFromDetailsHtml(html: string): License | null {
    // Not with a DOM parser, because this also has to work where there is none.
    const visible = html.replace(/<!--[\s\S]*?-->/g, '');
    for (const [, , href] of visible.matchAll(
        /<a\b[^<>]*?\shref\s*=\s*(["']?)([^"'\s>]*)\1/gi
    )) {
        const license = ccLicenseFromUrl(href);
        if (license) {
            return license;
        }
    }

    return null;
}

/**
 * Gets the eBible translation ID from an ebible.org translation details page URL
 * (e.g. `https://ebible.org/Scriptures/details.php?id=engwebp` returns `engwebp`).
 * Returns null if the URL isn't an ebible.org details page URL.
 */
export function ebibleIdFromUrl(url: string | null | undefined): string | null {
    if (!url) {
        return null;
    }

    let parsed: URL;
    try {
        parsed = new URL(url);
    } catch {
        return null;
    }

    const host = parsed.hostname.toLowerCase();
    if (host !== 'ebible.org' && host !== 'www.ebible.org') {
        return null;
    }
    if (parsed.pathname.toLowerCase() !== '/scriptures/details.php') {
        return null;
    }

    return parsed.searchParams.get('id') || null;
}

/**
 * Determines whether the given ebible.org copyright notice indicates that
 * the translation has been dedicated to the public domain.
 */
export function isPublicDomainCopyrightText(
    copyright: string | null | undefined
): boolean {
    if (!copyright) {
        return false;
    }
    return /public domain/i.test(copyright);
}

const PUBLIC_DOMAIN_LICENSE: License = {
    attribution: 'not-required',
    commercialUse: 'allowed',
    derivatives: 'allowed',
    copyleft: false,
    publicDomain: true,
};

/**
 * Determines the license of an eBible translation.
 * @param copyright The copyright notice in eBible's list of translations.
 * @param detailsHtml The translation's details page, or null if it isn't available.
 * @returns The license from the link to creativecommons.org on the page. Without one, whether the copyright notice says
 * that it is in the public domain. Null if neither says anything.
 */
export function getEBibleLicense(
    copyright: string | null | undefined,
    detailsHtml: string | null
): License | null {
    return (
        (detailsHtml && extractCcLicenseFromDetailsHtml(detailsHtml)) ||
        (isPublicDomainCopyrightText(copyright)
            ? { ...PUBLIC_DOMAIN_LICENSE }
            : null)
    );
}
