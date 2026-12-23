/**
 * The only part of Node.js that the Worker uses, because `crypto.subtle` can't hash something in parts.
 * Workers have it with `nodejs_compat`. The rest of Node's types are left out on purpose (see tsconfig.json).
 */
declare module 'node:crypto' {
    interface Hash {
        update(data: string | Uint8Array): this;
        digest(encoding: 'hex' | 'base64'): string;
    }
    export function createHash(algorithm: 'sha256'): Hash;
}
