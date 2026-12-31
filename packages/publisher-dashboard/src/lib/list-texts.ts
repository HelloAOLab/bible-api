import { parseTextPath } from '@helloao/publisher/text-paths.js';

// This is apart from the code that reads files, which is only loaded when it's needed.

/** The texts that there are files of, with their parts. */
export function listTexts(
    files: readonly { path: string }[]
): { id: string; hasMetadata: boolean; parts: number[] }[] {
    const texts = new Map<string, { hasMetadata: boolean; parts: number[] }>();
    for (const { path } of files) {
        const file = parseTextPath(path);
        if (!file) {
            continue;
        }
        const text = texts.get(file.textId) ?? {
            hasMetadata: false,
            parts: [],
        };
        texts.set(file.textId, text);
        if (file.type === 'metadata') {
            text.hasMetadata = true;
        } else if (file.type === 'part') {
            text.parts.push(file.part);
        }
    }
    return [...texts]
        .map(([id, { hasMetadata, parts }]) => ({
            id,
            hasMetadata,
            parts: parts.sort((a, b) => a - b),
        }))
        .sort((a, b) => a.id.localeCompare(b.id, 'en'));
}
