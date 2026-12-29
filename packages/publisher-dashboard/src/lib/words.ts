import type { Schemas } from '../api/client.js';

type Kind = Schemas['Resource']['kind'];

export interface Words {
    /** What a resource of this kind is called. */
    resource: string;
    plural: string;
    book: string;
    chapter: string;
    verse: string;
}

const BIBLE = { book: 'book', chapter: 'chapter', verse: 'verse' };

/** What people call the things that a kind of resource has. The API calls them books, chapters and verses for every kind. */
export const WORDS = {
    translation: {
        resource: 'translation',
        plural: 'translations',
        ...BIBLE,
    },
    commentary: {
        resource: 'commentary',
        plural: 'commentaries',
        ...BIBLE,
    },
    dataset: { resource: 'dataset', plural: 'datasets', ...BIBLE },
    author: {
        resource: 'author',
        plural: 'authors',
        book: 'text',
        chapter: 'part',
        verse: 'paragraph',
    },
} as const satisfies Record<Kind, Words>;

/** With a capital, for the start of a sentence or the top of a column. */
export const capitalize = (text: string) =>
    text.charAt(0).toUpperCase() + text.slice(1);
