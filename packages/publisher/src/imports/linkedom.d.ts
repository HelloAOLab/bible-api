// linkedom's own types add the browser's types to the whole program, which are not the same as the ones of Workers.
// Only what the parsers need is declared here.
export class DOMParser {
    /** Returns a document. The type is assignable to the browser's, where that exists. */
    parseFromString(text: string, type: string): never;
}
export const Element: unknown;
export const Node: unknown;
