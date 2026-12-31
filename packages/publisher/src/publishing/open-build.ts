import type { CodeHashes } from '@helloao/tools/publishing/versions.js';
import type { Database, Transaction } from '../db/client.js';
import { AuthorBuild } from './author-build.js';
import {
    linkAuthor,
    loadAuthorIndexes,
    type AuthorLinks,
} from './author-links.js';
import { CommentaryBuild } from './commentary-build.js';
import type { Build, BuildOptions, BuildSource } from './build.js';
import { DatasetBuild } from './dataset-build.js';
import { TranslationBuild } from './translation-build.js';

/** Gets what the files say because of other resources in an API. Null if that's nothing. */
export async function loadLinks(
    db: Database | Transaction,
    source: BuildSource,
    /** The URL of the API's bucket. */
    url: string
): Promise<AuthorLinks | null> {
    return source.kind === 'author'
        ? linkAuthor(source.id, source.index, await loadAuthorIndexes(db, url))
        : null;
}

export interface OpenBuild extends BuildOptions {
    readonly staging: R2Bucket;
    readonly codeHashes: CodeHashes | null;
    /** From `loadLinks()`. */
    readonly links: AuthorLinks | null;
}

export function openBuild(
    source: BuildSource,
    { staging, codeHashes, links, ...options }: OpenBuild
): Build {
    if (source.kind === 'translation') {
        return new TranslationBuild(staging, source, codeHashes, options);
    }
    if (source.kind === 'commentary') {
        return new CommentaryBuild(staging, source, codeHashes, options);
    }
    if (source.kind === 'dataset') {
        return new DatasetBuild(staging, source, codeHashes, options);
    }
    if (!links) {
        throw new Error('The links of the author are missing');
    }
    return new AuthorBuild(staging, source, links, codeHashes, options);
}
