import { createHash, randomUUID } from 'node:crypto';
import {
    existsSync,
    readFileSync,
    renameSync,
    rmSync,
    writeFileSync,
} from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export async function download(url, path, hash, timeout = 20000) {
    if (existsSync(path)) {
        const cached = readFileSync(path);
        if (sha256(cached) === hash) return cached;
        rmSync(path, { force: true });
    }

    for (let attempt = 0; ; attempt++) {
        let bytes;
        try {
            const response = await fetch(url, {
                signal: AbortSignal.timeout(timeout),
            });
            if (!response.ok) throw new Error(response.status + ' ' + url);
            bytes = Buffer.from(await response.arrayBuffer());
        } catch (error) {
            if (attempt >= 3) throw error;
            await delay(1000 * 2 ** attempt);
            continue;
        }

        if (sha256(bytes) !== hash)
            throw new Error('SHA-256 mismatch for ' + url);
        const temporary = path + '.' + randomUUID() + '.part';
        try {
            writeFileSync(temporary, bytes);
            renameSync(temporary, path);
        } finally {
            rmSync(temporary, { force: true });
        }
        return bytes;
    }
}
