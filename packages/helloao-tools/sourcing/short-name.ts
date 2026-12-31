/**
 * Makes a short name from the ID of a translation that has no better one: the part after the language code, such as
 * "WEB" for "eng_web". An ID without such a part ("nld_") is used as a whole ("NLD"), so the result is never empty.
 */
export function getShortNameFromId(translationId: string): string {
    const id = translationId.toUpperCase().replace(/[^A-Z0-9]/g, '');
    return id.slice(3) || id;
}
