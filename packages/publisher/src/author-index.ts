// What the files of other authors need to know about an author. It's kept with each revision, so that nobody has to
// read all of its texts for that.

export interface AuthorIndexText {
    id: string;
    title: string;
    date: string | null;
    language: string;
    numberOfParts: number;
    /** The text that this one is a translation of. */
    translationOf: { authorId: string; id: string } | null;
    /** The IDs of the other authors who are credited in any part. */
    credits: string[];
}

export interface AuthorIndex {
    name: string;
    texts: AuthorIndexText[];
}
