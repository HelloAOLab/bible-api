// A small client for Seed Bible's accounts and records server
// (CasualOS, at https://auth.seedbible.org). It speaks the same
// `/api/v3/callProcedure` protocol as `@casual-simulation/aux-records`'s
// RecordsClient, using only web-standard APIs so it runs on Node.js and on
// Cloudflare Workers.

export const DEFAULT_SEED_BIBLE_RECORDS_ENDPOINT = 'https://auth.seedbible.org';

/**
 * The web origin calls are sent from. CasualOS only answers requests from
 * the origins allowed for the comId, so calls name Seed Bible's own.
 */
export const DEFAULT_SEED_BIBLE_ORIGIN = 'https://seedbible.org';

/** The CasualOS "comId" Seed Bible signs people in under. */
export const SEED_BIBLE_COM_ID = 'seed-bible';

export type ProcedureResult<T extends object = {}> =
    | ({ success: true } & T)
    | { success: false; errorCode: string; errorMessage: string };

/** Error codes meaning the session key no longer works. */
export const DEAD_SESSION_ERROR_CODES = new Set([
    'not_logged_in',
    'no_session_key',
    'invalid_key',
    'session_expired',
    'session_revoked',
    'unacceptable_session_key',
    'user_is_banned',
]);

export interface LoginRequest {
    userId: string;
    requestId: string;
    address: string;
    expireTimeMs: number;
}

export interface SessionInfo {
    userId: string;
    sessionKey: string;
    /** When the session expires, or null when it doesn't. */
    expireTimeMs: number | null;
}

export interface ListedItem {
    address: string;
    data: unknown;
}

export interface ListedStudio {
    studioId: string;
    displayName: string;
    role: 'admin' | 'member';
}

export interface LinkPreviewResponse {
    title?: string;
    description?: string;
    imageUrl?: string;
    siteName?: string;
    /** YouTube's oEmbed fields (`author_name`), or the page's meta tags (`author`). */
    meta?: Record<string, string>;
}

export interface UserInfo {
    name: string | null;
    email: string | null;
    displayName: string | null;
}

export class RecordsClient {
    constructor(
        private readonly endpoint: string = DEFAULT_SEED_BIBLE_RECORDS_ENDPOINT,
        private readonly sessionKey: string | null = null,
        private readonly fetchImpl: typeof fetch = (input, init) =>
            fetch(input, init),
        private readonly origin: string = DEFAULT_SEED_BIBLE_ORIGIN
    ) {}

    /** A client that sends `sessionKey` with every call. */
    withSession(sessionKey: string): RecordsClient {
        return new RecordsClient(
            this.endpoint,
            sessionKey,
            this.fetchImpl,
            this.origin
        );
    }

    async call<T extends object = {}>(
        procedure: string,
        input: unknown
    ): Promise<ProcedureResult<T>> {
        const headers: Record<string, string> = {
            'Content-Type': 'application/json;charset=UTF-8',
            Accept: 'application/json',
            Origin: this.origin,
        };
        if (this.sessionKey) {
            headers.Authorization = `Bearer ${this.sessionKey}`;
        }
        let response: Response;
        try {
            response = await this.fetchImpl(
                `${this.endpoint.replace(/\/+$/, '')}/api/v3/callProcedure`,
                {
                    method: 'POST',
                    headers,
                    body: JSON.stringify({ procedure, input }),
                }
            );
        } catch (err) {
            return {
                success: false,
                errorCode: 'network_error',
                errorMessage: `Couldn't reach Seed Bible: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
        let body: unknown;
        try {
            body = await response.json();
        } catch {
            return {
                success: false,
                errorCode: 'server_error',
                errorMessage: `Seed Bible answered with HTTP ${response.status}.`,
            };
        }
        if (
            !body ||
            typeof body !== 'object' ||
            typeof (body as { success?: unknown }).success !== 'boolean'
        ) {
            return {
                success: false,
                errorCode: 'server_error',
                errorMessage: `Seed Bible answered with HTTP ${response.status}.`,
            };
        }
        const result = body as ProcedureResult<T>;
        if (!result.success) {
            return {
                success: false,
                errorCode: String(result.errorCode),
                errorMessage: String(result.errorMessage ?? result.errorCode),
            };
        }
        return result;
    }

    /** Emails a sign-in code to `email`. */
    requestLogin(email: string) {
        return this.call<LoginRequest>('requestLogin', {
            address: email,
            addressType: 'email',
            comId: SEED_BIBLE_COM_ID,
        });
    }

    /** Trades the emailed code for a session. */
    completeLogin(userId: string, requestId: string, code: string) {
        return this.call<SessionInfo>('completeLogin', {
            userId,
            requestId,
            code,
        });
    }

    /** Swaps this client's session for a new one that expires later. */
    replaceSession() {
        return this.call<SessionInfo>('replaceSession', undefined);
    }

    getUserInfo(userId: string) {
        return this.call<UserInfo>('getUserInfo', { userId });
    }

    getData(recordName: string, address: string) {
        return this.call<{ data: unknown }>('getData', {
            recordName,
            address,
        });
    }

    recordData(
        recordKey: string,
        address: string,
        data: unknown,
        markers: string[]
    ) {
        return this.call<{ recordName: string; address: string }>(
            'recordData',
            { recordKey, address, data, markers }
        );
    }

    eraseData(recordKey: string, address: string) {
        return this.call('eraseData', { recordKey, address });
    }

    /**
     * Creates a record owned by a studio, or by a person when `studioId`
     * isn't given.
     */
    createRecord(
        recordName: string,
        owner: { studioId: string } | { ownerId: string }
    ) {
        return this.call('createRecord', { recordName, ...owner });
    }

    /** The page's Open Graph preview, fetched by Seed Bible's server. */
    getLinkPreview(url: string, locale?: string) {
        return this.call<LinkPreviewResponse>('getLinkPreview', {
            url,
            ...(locale ? { locale } : {}),
        });
    }

    /** Every item in a record with `marker`, following the server's pages. */
    async listAllDataByMarker(
        recordName: string,
        marker: string
    ): Promise<ProcedureResult<{ items: ListedItem[] }>> {
        const items: ListedItem[] = [];
        let address: string | undefined;
        // A page holds at least one item, so this can't loop forever; the cap
        // only guards against a server that keeps answering the same page.
        for (let page = 0; page < 1000; page++) {
            const result = await this.call<{
                items: ListedItem[];
                totalCount: number;
            }>('listData', { recordName, marker, address });
            if (!result.success) {
                return result;
            }
            if (result.items.length === 0) {
                break;
            }
            for (const item of result.items) {
                items.push({ address: item.address, data: item.data });
            }
            if (items.length >= result.totalCount) {
                break;
            }
            const last = result.items[result.items.length - 1]!.address;
            if (last === address) {
                break;
            }
            address = last;
        }
        return { success: true, items };
    }

    listStudios(userId: string) {
        return this.call<{ studios: ListedStudio[] }>('listStudios', {
            userId,
        });
    }

    createStudio(displayName: string) {
        return this.call<{ studioId: string }>('createStudio', {
            displayName,
        });
    }

    /**
     * Uploads a file to a record and returns its URL. A file the record
     * already holds (same contents) isn't uploaded again.
     */
    async uploadFile(
        recordKey: string,
        bytes: Uint8Array,
        mimeType: string,
        markers: string[]
    ): Promise<ProcedureResult<{ url: string }>> {
        const hash = await sha256Hex(bytes);
        const recorded = await this.call<{
            uploadUrl: string;
            uploadMethod: string;
            uploadHeaders: Record<string, string>;
        }>('recordFile', {
            recordKey,
            fileSha256Hex: hash,
            fileByteLength: bytes.byteLength,
            fileMimeType: mimeType,
            markers,
        });
        if (!recorded.success) {
            if (recorded.errorCode === 'file_already_exists') {
                const existing = (
                    recorded as unknown as { existingFileUrl?: string }
                ).existingFileUrl;
                if (existing) {
                    return { success: true, url: existing };
                }
            }
            return recorded;
        }
        const headers: Record<string, string> = {};
        for (const [name, value] of Object.entries(recorded.uploadHeaders)) {
            if (!UNSAFE_UPLOAD_HEADERS.has(name.toLowerCase())) {
                headers[name] = value;
            }
        }
        let upload: Response;
        try {
            upload = await this.fetchImpl(recorded.uploadUrl, {
                method: recorded.uploadMethod,
                headers,
                body: bytes,
            });
        } catch (err) {
            return {
                success: false,
                errorCode: 'network_error',
                errorMessage: `Couldn't upload the file: ${err instanceof Error ? err.message : String(err)}`,
            };
        }
        if (!upload.ok) {
            return {
                success: false,
                errorCode: 'upload_failed',
                errorMessage: `Uploading the file failed (HTTP ${upload.status}).`,
            };
        }
        return { success: true, url: recorded.uploadUrl };
    }
}

/** Headers the upload instructions may name that a fetch must not set itself. */
const UNSAFE_UPLOAD_HEADERS = new Set([
    'accept-encoding',
    'referer',
    'sec-fetch-dest',
    'sec-fetch-mode',
    'sec-fetch-site',
    'origin',
    'sec-ch-ua-platform',
    'user-agent',
    'sec-ch-ua-mobile',
    'sec-ch-ua',
    'content-length',
    'connection',
    'host',
]);

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, '0')
    ).join('');
}
