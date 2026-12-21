import { createHash } from 'node:crypto';
import { readStreamAsText, serializeJsonFile } from './serialize.js';

function streamOf(
    chunks: (Uint8Array | string)[]
): ReadableStream<Uint8Array | string> {
    return new ReadableStream({
        start(controller) {
            for (const chunk of chunks) {
                controller.enqueue(chunk);
            }
            controller.close();
        },
    });
}

describe('publishing/serialize', () => {
    describe('serializeJsonFile()', () => {
        const content = {
            translation: { id: 'heb_gld', name: 'בראשית' },
            books: [1, 2, 3],
        };

        it('should serialize compact JSON by default', async () => {
            const file = await serializeJsonFile('/api/a.json', content);
            expect(file.path).toBe('/api/a.json');
            expect(file.content).toBe(JSON.stringify(content));
        });

        it('should pretty-print with 2 spaces', async () => {
            const file = await serializeJsonFile('/api/a.json', content, {
                pretty: true,
            });
            expect(file.content).toBe(JSON.stringify(content, undefined, 2));
        });

        it('should resolve content functions', async () => {
            const file = await serializeJsonFile(
                '/api/a.json',
                async () => content
            );
            expect(file.content).toBe(JSON.stringify(content));
        });

        it('should use the text of streams as it is', async () => {
            const text = '{"a":"בְּרֵאשִׁ֖ית"}';
            const bytes = new TextEncoder().encode(text);
            // Split in the middle of a multi-byte character.
            const file = await serializeJsonFile(
                '/api/a.json',
                streamOf([bytes.slice(0, 8), bytes.slice(8)])
            );
            expect(file.content).toBe(text);
        });

        it('should give the base64 SHA-256 of the content', async () => {
            const file = await serializeJsonFile('/api/a.json', content);
            expect(file.sha256()).toBe(
                createHash('sha256')
                    .update(JSON.stringify(content), 'utf8')
                    .digest('base64')
            );
        });
    });

    describe('readStreamAsText()', () => {
        it('should join string and byte chunks', async () => {
            const text = await readStreamAsText(
                streamOf(['ab', new TextEncoder().encode('cé'), 'd'])
            );
            expect(text).toBe('abcéd');
        });

        it('should read an empty stream', async () => {
            expect(await readStreamAsText(streamOf([]))).toBe('');
        });
    });
});
