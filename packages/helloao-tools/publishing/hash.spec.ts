import { createHash } from 'node:crypto';
import hash from 'hash.js';
import { bytesToBase64, sha256Base64, sha256Bytes, sha256Hex } from './hash.js';

const samples = [
    '',
    'In the beginning, God created the heavens and the earth.',
    'בְּרֵאשִׁ֖ית בָּרָ֣א אֱלֹהִ֑ים',
    '“Blessed are the poor in spirit” — 太初有道 😀',
    JSON.stringify({ translations: [{ id: 'eng_kjv', name: 'KJV' }] }),
];

describe('publishing/hash', () => {
    it.each(samples)('should hash %j like node:crypto', (text) => {
        expect(sha256Hex(text)).toBe(
            createHash('sha256').update(text, 'utf8').digest('hex')
        );
        expect(sha256Base64(text)).toBe(
            createHash('sha256').update(text, 'utf8').digest('base64')
        );
    });

    it.each(samples)(
        'should hash %j like the CLI did before (hash.js and base64-js)',
        (text) => {
            const before = Buffer.from(
                hash.sha256().update(text).digest()
            ).toString('base64');
            expect(sha256Base64(text)).toBe(before);
        }
    );

    it('should hash bytes', () => {
        const bytes = new Uint8Array([0, 1, 2, 250, 255]);
        expect(sha256Hex(bytes)).toBe(
            createHash('sha256').update(bytes).digest('hex')
        );
        expect(sha256Bytes(bytes)).toHaveLength(32);
    });

    it('should encode base64 with padding', () => {
        expect(bytesToBase64(new Uint8Array([]))).toBe('');
        expect(bytesToBase64(new Uint8Array([255]))).toBe('/w==');
        expect(bytesToBase64(new Uint8Array([1, 2]))).toBe('AQI=');
        expect(bytesToBase64(new Uint8Array([1, 2, 3]))).toBe('AQID');
    });
});
