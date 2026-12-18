import { createHash } from 'node:crypto';

export const stepBibleRevision = 'aca7d691414e00b0d669157d98bfd68195e64e1e';
export const lexiconDigests = {
    'stepbible/tbesh.txt':
        '464dccadd95fd8620dd05fa0d7a4caba58ec3c4d5db3ebf38e43d046ca25b591',
    'stepbible/tbesg.txt':
        '312f723d7b8ef263bbdfb0451c9b8057125804dfff390b6f8544cff2a84b57f4',
};

export function verifyLexicon(file: string, bytes: Buffer) {
    const expected = lexiconDigests[file as keyof typeof lexiconDigests];
    if (
        !expected ||
        createHash('sha256').update(bytes).digest('hex') !== expected
    ) {
        throw new Error(
            `STEPBible checksum mismatch for ${file} at ${stepBibleRevision}`
        );
    }
}
