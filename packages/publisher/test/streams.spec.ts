import { expect, it } from 'vitest';
import { replaceText } from '../src/storage/streams.js';

it('replaces a text wherever the file is split', async () => {
    const text = '{"a":"/old/ü","b":"/older/","c":"/old/","d":"/ol';
    const bytes = new TextEncoder().encode(text);
    for (let size = 1; size <= bytes.length; size++) {
        const parts = new ReadableStream<Uint8Array>({
            start(controller) {
                for (let i = 0; i < bytes.length; i += size) {
                    controller.enqueue(bytes.slice(i, i + size));
                }
                controller.close();
            },
        });
        const replaced = parts.pipeThrough(replaceText('"/old/', '"/x/old/'));
        expect(await new Response(replaced).text()).toBe(
            text.replaceAll('"/old/', '"/x/old/')
        );
    }
});
