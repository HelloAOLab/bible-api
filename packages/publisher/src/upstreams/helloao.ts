import { z } from 'zod';
import { extractZipBytes } from '../imports/archive.js';
import { fetchBytes, type Download, type Provider } from './download.js';
import { hashBytes, hashJson } from './hash.js';

// The translations that AO Lab makes. Each one is a folder in a repository on GitHub, with the files and a metadata.json.
// GitHub's API only allows a few requests from the shared addresses of Workers, so this downloads the whole repository.

const REPO = 'HelloAOLab/bible-translations';
const ZIP_URL = `https://codeload.github.com/${REPO}/zip/refs/heads/main`;
const FILE = /^translations\/([^/]+)\/([^/]+\.(?:usx|usfm|sfm|json))$/i;

const MetadataSchema = z.looseObject({
    id: z.string(),
    name: z.string(),
    englishName: z.string().optional(),
    language: z.string(),
    website: z.string(),
});

/** Gets the files of one translation, or of all of them. */
async function* readFiles(folder?: string) {
    for await (const { path, bytes } of extractZipBytes(
        await fetchBytes(ZIP_URL),
        (path) => {
            // The outer folder isn't removed yet.
            const id = FILE.exec(path.replace(/^[^/]+\//, ''))?.[1];
            return id !== undefined && (folder ?? id) === id;
        }
    )) {
        const [, id, name] = FILE.exec(path) ?? [];
        if (id && name) {
            yield { id, name, bytes };
        }
    }
}

const isMetadata = (name: string) => name === 'metadata.json';

export const helloao: Provider = {
    loadCatalog: async () => {
        const all = new Map<
            string,
            { files: Record<string, string>; metadata?: unknown }
        >();
        for await (const { id, name, bytes } of readFiles()) {
            const translation = all.get(id) ?? { files: {} };
            all.set(id, translation);
            translation.files[name] = await hashBytes(bytes);
            if (isMetadata(name)) {
                translation.metadata = parseJson(bytes);
            }
        }
        return (
            await Promise.all(
                [...all].map(async ([sourceId, { files, metadata }]) => {
                    const { data } = MetadataSchema.safeParse(metadata);
                    return data
                        ? {
                              sourceId,
                              translationId: data.id,
                              name: data.englishName ?? data.name,
                              language: data.language,
                              website: data.website,
                              fingerprint: await hashJson(files),
                              details: {
                                  redistributable: true,
                                  metadata: data,
                              },
                          }
                        : null;
                })
            )
        ).filter((e) => e !== null);
    },
    download: async ({ sourceId, details: { metadata } }) => {
        const files: Download['files'] = new Map();
        for await (const { name, bytes } of readFiles(sourceId)) {
            if (!/\.json$/i.test(name)) {
                files.set(name, bytes);
            }
        }
        return { files, metadata };
    },
};

function parseJson(bytes: Uint8Array): unknown {
    try {
        return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
        // Then it isn't in the list until that is fixed.
        return null;
    }
}
