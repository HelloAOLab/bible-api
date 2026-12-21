import { sha256Base64 } from './hash.js';

/**
 * The content of a JSON file before it is serialized:
 * either the value to serialize, or a stream of already serialized JSON text.
 */
export type JsonFileContent = object | ReadableStream<Uint8Array | string>;

/**
 * A JSON file that has been serialized and is ready to be uploaded.
 */
export interface SerializedJsonFile {
    readonly path: string;
    readonly content: string;

    /**
     * Gets the base64-encoded SHA-256 hash of the content of the file.
     */
    sha256(): string;
}

/**
 * The options for serializing JSON files.
 */
export interface SerializeJsonOptions {
    /**
     * Whether the output should be pretty-printed (indented with 2 spaces).
     */
    readonly pretty?: boolean | undefined;
}

/**
 * Serializes the given JSON file content.
 * Produces exactly the same text and hash as the CLI always has, so that files that the CLI and the
 * publisher generate for the same content are byte-identical.
 * @param path The path of the file.
 * @param content The content of the file, or a function that loads it.
 * @param options The options for serialization.
 */
export async function serializeJsonFile(
    path: string,
    content: JsonFileContent | (() => Promise<JsonFileContent>),
    options: SerializeJsonOptions = {}
): Promise<SerializedJsonFile> {
    const resolved = typeof content === 'function' ? await content() : content;

    const json =
        resolved instanceof ReadableStream
            ? await readStreamAsText(resolved)
            : JSON.stringify(
                  resolved,
                  undefined,
                  options.pretty ? 2 : undefined
              );

    return {
        path,
        content: json,
        sha256: () => sha256Base64(json),
    };
}

/**
 * Reads the given stream to the end and decodes it as UTF-8.
 * String chunks are used as they are.
 */
export async function readStreamAsText(
    stream: ReadableStream<Uint8Array | string>
): Promise<string> {
    const reader = stream.getReader();
    const decoder = new TextDecoder('utf-8');
    let text = '';
    try {
        for (;;) {
            const { done, value } = await reader.read();
            if (done) {
                break;
            }
            text +=
                typeof value === 'string'
                    ? value
                    : decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
    } finally {
        reader.releaseLock();
    }
    return text;
}
