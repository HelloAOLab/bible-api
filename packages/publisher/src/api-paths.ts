import type { ResourceKind } from './db/schema.js';

// The dashboard uses this too, so it can't import anything that only works in the Worker.

const FOLDERS = {
    translation: '/api/',
    commentary: '/api/c/',
    dataset: '/api/d/',
    author: '/api/t/',
} as const satisfies Record<ResourceKind, string>;

/** The folder in the public API that all files of a resource are in. */
export const folderOf = (kind: ResourceKind, id: string) =>
    `${FOLDERS[kind]}${id}/`;

/** The file in the public API that lists what a resource has. */
export const indexOf = (kind: ResourceKind, id: string) =>
    `${folderOf(kind, id)}${kind === 'author' ? 'texts' : 'books'}.json`;
