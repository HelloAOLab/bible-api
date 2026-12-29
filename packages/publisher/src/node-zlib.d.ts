// The types of Node.js add its globals to the whole program, which are not the same as the ones of Workers.
// Only what is used here is declared.
declare module 'node:zlib' {
    export function gzipSync(
        data: Uint8Array,
        options?: { level?: number }
    ): Uint8Array<ArrayBuffer>;
    export function inflateSync(data: Uint8Array): Uint8Array<ArrayBuffer>;
    export function gunzipSync(data: Uint8Array): Uint8Array<ArrayBuffer>;
}
