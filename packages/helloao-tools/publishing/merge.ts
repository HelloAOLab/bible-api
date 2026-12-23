import { mergeWith } from 'es-toolkit/compat';

/**
 * Mergable files (like `available_translations.json`) list every translation, commentary or dataset.
 * Each item contributes a fragment of each mergable file, and the fragments of every item in a
 * destination are merged into the files that get uploaded.
 *
 * The CLI sync and the publisher both use these functions, so that they build the same files
 * from the same fragments.
 */

/**
 * The fragments of the mergable files that one item contributes, by file path.
 */
export type MergedFragment = Readonly<Record<string, unknown>>;

/**
 * The fragments of an item, and whether the item is still in the destination.
 */
export interface ItemFragments {
    /**
     * The item's fragments, by file path.
     */
    readonly merged: MergedFragment;

    /**
     * Whether the item is still in the destination.
     * Fragments of removed items are only used to empty the files that no other item contributes to.
     */
    readonly present: boolean;
}

/**
 * A mergable file whose content has been built from fragments, before serialization.
 */
export interface MergedFileContent {
    readonly path: string;
    readonly content: object;
}

/**
 * Merges the contents of mergable files (like available_translations.json) into a single object.
 * Arrays are concatenated in the order that the contents are given.
 * @param contents The contents that should be merged.
 */
export function mergeFileContents(contents: readonly unknown[]): object {
    let content: object = {};
    for (const c of contents) {
        content = mergeWith(
            content,
            c,
            (objValue: unknown, srcValue: unknown): unknown => {
                if (Array.isArray(objValue)) {
                    return objValue.concat(srcValue);
                }
                return undefined;
            }
        );
    }
    return content;
}

/**
 * Gets a copy of the given mergable file content (like `{ translations: [...] }`) with its lists emptied.
 */
export function emptyLists(content: unknown): unknown {
    if (Array.isArray(content)) {
        return [];
    }
    if (content && typeof content === 'object') {
        return Object.fromEntries(
            Object.entries(content).map(([key, value]) => [
                key,
                emptyLists(value),
            ])
        );
    }
    return content;
}

/**
 * Splits the files that were generated for one item into the files that belong to the item alone,
 * and the item's fragments of the mergable files.
 * @param files The files that were generated for the item.
 */
export function splitMergableFiles<
    TFile extends {
        readonly path: string;
        readonly content: unknown;
        readonly mergable?: boolean | undefined;
    },
>(
    files: readonly TFile[]
): { files: TFile[]; merged: Record<string, TFile['content']> } {
    const own: TFile[] = [];
    const merged: Record<string, TFile['content']> = {};
    for (const file of files) {
        if (file.mergable) {
            merged[file.path] = file.content;
        } else {
            own.push(file);
        }
    }
    return { files: own, merged };
}

/**
 * Builds the content of every mergable file from the fragments of the items in a destination.
 *
 * Fragments are merged in the order that the items are given, so callers must give the items in a
 * stable order (the CLI and the publisher use kind, then ID) for the files to only change when the items do.
 * A file that only removed items contributed to is still returned, with its lists emptied,
 * so that it stops listing the removed items instead of being left as it was.
 *
 * @param items The fragments of every item in the destination, including removed items.
 * @returns The merged files, sorted by path.
 */
export function buildMergedFileContents(
    items: Iterable<ItemFragments>
): MergedFileContent[] {
    const contents = new Map<string, unknown[]>();
    const emptied = new Map<string, unknown>();
    for (const item of items) {
        for (const [path, content] of Object.entries(item.merged)) {
            if (!item.present) {
                emptied.set(path, emptyLists(content));
                continue;
            }
            let list = contents.get(path);
            if (!list) {
                list = [];
                contents.set(path, list);
            }
            list.push(content);
        }
    }
    for (const [path, content] of emptied) {
        if (!contents.has(path)) {
            contents.set(path, [content]);
        }
    }

    return [...contents.entries()]
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([path, list]) => ({ path, content: mergeFileContents(list) }));
}
