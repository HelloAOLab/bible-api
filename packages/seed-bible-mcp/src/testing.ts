// Test-only: an in-memory stand-in for Seed Bible's records server
// (auth.seedbible.org), served through a `fetch` function. It implements just
// the procedures this package calls, with CasualOS's rules for who may read
// and write which record.

export interface FakeRecordsServerOptions {
    /** The emailed code every sign-in accepts. */
    loginCode?: string;
}

/** The Origin header the fake answers, like CasualOS's allowed origins. */
export const FAKE_ALLOWED_ORIGIN = 'https://seedbible.org';

interface StoredItem {
    data: unknown;
    markers: string[];
}

export class FakeRecordsServer {
    readonly endpoint = 'https://records.test';
    /** recordName -> address -> item */
    readonly records = new Map<string, Map<string, StoredItem>>();
    /** studioId -> userId -> role */
    readonly studios = new Map<string, Map<string, 'admin' | 'member'>>();
    readonly studioNames = new Map<string, string>();
    readonly files = new Map<string, { bytes: Uint8Array; type: string }>();
    readonly sessions = new Map<
        string,
        { userId: string; expireTimeMs: number | null }
    >();
    readonly users = new Map<string, string>();
    /** recordName -> the user or studio that owns it, for records made with createRecord. */
    readonly recordOwners = new Map<string, string>();
    /** url -> the preview getLinkPreview answers with. */
    readonly linkPreviews = new Map<string, Record<string, unknown>>();
    readonly calls: { procedure: string; input: any }[] = [];
    /** Page size for listData, small so paging gets exercised. */
    pageSize = 2;
    private nextId = 1;
    private readonly loginCode: string;
    private readonly loginRequests = new Map<
        string,
        { userId: string; used: boolean }
    >();

    constructor(options: FakeRecordsServerOptions = {}) {
        this.loginCode = options.loginCode ?? '123456';
    }

    /** Signs a user in directly and returns their session key. */
    createSession(userId: string, expireTimeMs: number | null = null): string {
        const key = `session.${userId}.${this.nextId++}`;
        this.sessions.set(key, { userId, expireTimeMs });
        return key;
    }

    addStudio(
        studioId: string,
        members: Record<string, 'admin' | 'member'>,
        name = studioId
    ) {
        this.studios.set(studioId, new Map(Object.entries(members)));
        this.studioNames.set(studioId, name);
    }

    put(recordName: string, address: string, data: unknown, markers: string[]) {
        let record = this.records.get(recordName);
        if (!record) this.records.set(recordName, (record = new Map()));
        record.set(address, { data: structuredClone(data), markers });
    }

    get(recordName: string, address: string): unknown {
        return this.records.get(recordName)?.get(address)?.data;
    }

    readonly fetch: typeof fetch = async (input, init) => {
        const url = new URL(
            typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url
        );
        if (url.origin === 'https://files.test') {
            const bytes = new Uint8Array(
                await new Response(init?.body as BodyInit).arrayBuffer()
            );
            this.files.set(url.toString(), {
                bytes,
                type: (init?.headers as Record<string, string>)['Content-Type'],
            });
            return new Response(null, { status: 200 });
        }
        if (url.toString() !== `${this.endpoint}/api/v3/callProcedure`) {
            return new Response('Not Found', { status: 404 });
        }
        const { procedure, input: args } = JSON.parse(String(init?.body));
        this.calls.push({ procedure, input: args });
        const headers = init?.headers as Record<string, string> | undefined;
        if (headers?.Origin !== FAKE_ALLOWED_ORIGIN) {
            return Response.json(
                {
                    success: false,
                    errorCode: 'invalid_origin',
                    errorMessage:
                        'The request must be made from an authorized origin.',
                },
                { status: 403 }
            );
        }
        const auth = headers?.Authorization;
        const key = auth?.replace(/^Bearer /, '');
        const session = key ? this.sessions.get(key) : undefined;
        if (key && !session) {
            return Response.json({
                success: false,
                errorCode: 'invalid_key',
                errorMessage: 'The session key is invalid.',
            });
        }
        const userId = session?.userId;
        return Response.json(this.handle(procedure, args ?? {}, userId, key));
    };

    private canWrite(recordName: string, userId: string | undefined) {
        if (!userId) return false;
        const owner = this.recordOwners.get(recordName) ?? recordName;
        if (owner === userId) return true;
        return this.studios.get(owner)?.has(userId) ?? false;
    }

    private handle(
        procedure: string,
        input: any,
        userId: string | undefined,
        key: string | undefined
    ): unknown {
        const notLoggedIn = {
            success: false,
            errorCode: 'not_logged_in',
            errorMessage: 'The user is not logged in.',
        };
        const notAuthorized = {
            success: false,
            errorCode: 'not_authorized',
            errorMessage: 'You are not authorized to perform this action.',
        };
        switch (procedure) {
            case 'requestLogin': {
                const email = String(input.address);
                let user = this.users.get(email);
                if (!user) {
                    user = `user_${this.nextId++}`;
                    this.users.set(email, user);
                }
                const requestId = `request_${this.nextId++}`;
                this.loginRequests.set(requestId, {
                    userId: user,
                    used: false,
                });
                return {
                    success: true,
                    userId: user,
                    requestId,
                    address: email,
                    addressType: 'email',
                    expireTimeMs: Date.now() + 60_000,
                };
            }
            case 'completeLogin': {
                const request = this.loginRequests.get(input.requestId);
                if (
                    !request ||
                    request.used ||
                    request.userId !== input.userId
                ) {
                    return {
                        success: false,
                        errorCode: 'invalid_request',
                        errorMessage: 'The login request is invalid.',
                    };
                }
                if (input.code !== this.loginCode) {
                    return {
                        success: false,
                        errorCode: 'invalid_code',
                        errorMessage: 'The code is invalid.',
                    };
                }
                request.used = true;
                const expireTimeMs = Date.now() + 30 * 24 * 60 * 60 * 1000;
                return {
                    success: true,
                    userId: request.userId,
                    sessionKey: this.createSession(
                        request.userId,
                        expireTimeMs
                    ),
                    connectionKey: 'connection',
                    expireTimeMs,
                    metadata: {},
                };
            }
            case 'replaceSession': {
                if (!userId || !key) return notLoggedIn;
                this.sessions.delete(key);
                const expireTimeMs = Date.now() + 30 * 24 * 60 * 60 * 1000;
                return {
                    success: true,
                    userId,
                    sessionKey: this.createSession(userId, expireTimeMs),
                    connectionKey: 'connection',
                    expireTimeMs,
                    metadata: {},
                };
            }
            case 'getUserInfo': {
                if (!userId) return notLoggedIn;
                if (input.userId !== userId) return notAuthorized;
                const email =
                    [...this.users.entries()].find(
                        ([, id]) => id === userId
                    )?.[0] ?? null;
                return {
                    success: true,
                    name: 'Test Person',
                    displayName: 'Test Person',
                    email,
                };
            }
            case 'listStudios': {
                if (!userId) return notLoggedIn;
                const studios = [...this.studios.entries()]
                    .filter(([, members]) => members.has(userId))
                    .map(([studioId, members]) => ({
                        studioId,
                        displayName: this.studioNames.get(studioId),
                        role: members.get(userId),
                        isPrimaryContact: false,
                        subscriptionTier: 'beta',
                        ownerStudioComId: null,
                    }));
                return { success: true, studios };
            }
            case 'createStudio': {
                if (!userId) return notLoggedIn;
                const studioId = `studio_${this.nextId++}`;
                this.addStudio(
                    studioId,
                    { [userId]: 'admin' },
                    input.displayName
                );
                return { success: true, studioId };
            }
            case 'listData': {
                const record = this.records.get(input.recordName);
                const all = [...(record?.entries() ?? [])]
                    .filter(
                        ([, item]) =>
                            !input.marker || item.markers.includes(input.marker)
                    )
                    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
                const after = input.address
                    ? all.filter(([address]) => address > input.address)
                    : all;
                return {
                    success: true,
                    recordName: input.recordName,
                    items: after
                        .slice(0, this.pageSize)
                        .map(([address, item]) => ({
                            address,
                            data: structuredClone(item.data),
                        })),
                    totalCount: all.length,
                };
            }
            case 'getData': {
                const item = this.records
                    .get(input.recordName)
                    ?.get(input.address);
                if (!item) {
                    return {
                        success: false,
                        errorCode: 'data_not_found',
                        errorMessage: 'The data was not found.',
                    };
                }
                return {
                    success: true,
                    data: structuredClone(item.data),
                    publisherId: userId,
                    subjectId: userId,
                    recordName: input.recordName,
                    updatePolicy: true,
                    deletePolicy: true,
                    markers: item.markers,
                };
            }
            case 'recordData': {
                if (!userId) return notLoggedIn;
                if (!this.canWrite(input.recordKey, userId)) {
                    return notAuthorized;
                }
                this.put(
                    input.recordKey,
                    input.address,
                    input.data,
                    input.markers ?? ['publicRead']
                );
                return {
                    success: true,
                    recordName: input.recordKey,
                    address: input.address,
                };
            }
            case 'eraseData': {
                if (!userId) return notLoggedIn;
                if (!this.canWrite(input.recordKey, userId)) {
                    return notAuthorized;
                }
                const record = this.records.get(input.recordKey);
                if (!record?.has(input.address)) {
                    return {
                        success: false,
                        errorCode: 'data_not_found',
                        errorMessage: 'The data was not found.',
                    };
                }
                record.delete(input.address);
                return { success: true };
            }
            case 'createRecord': {
                if (!userId) return notLoggedIn;
                if (this.recordOwners.has(input.recordName)) {
                    return {
                        success: false,
                        errorCode: 'record_already_exists',
                        errorMessage: 'The record already exists.',
                    };
                }
                if (input.studioId) {
                    if (
                        this.studios.get(input.studioId)?.get(userId) !==
                        'admin'
                    ) {
                        return notAuthorized;
                    }
                    this.recordOwners.set(input.recordName, input.studioId);
                } else {
                    if (input.ownerId !== userId) return notAuthorized;
                    this.recordOwners.set(input.recordName, userId);
                }
                this.records.set(input.recordName, new Map());
                return { success: true };
            }
            case 'getLinkPreview': {
                const preview = this.linkPreviews.get(input.url);
                if (!preview) {
                    return {
                        success: false,
                        errorCode: 'not_found',
                        errorMessage: 'No preview.',
                    };
                }
                return { success: true, url: input.url, ...preview };
            }
            case 'recordFile': {
                if (!userId) return notLoggedIn;
                if (!this.canWrite(input.recordKey, userId)) {
                    return notAuthorized;
                }
                const ext = String(input.fileMimeType).split(/[/+]/)[1];
                const url = `https://files.test/${input.recordKey}/${input.fileSha256Hex}.${ext}`;
                if (this.files.has(url)) {
                    return {
                        success: false,
                        errorCode: 'file_already_exists',
                        errorMessage: 'The file already exists.',
                        existingFileUrl: url,
                    };
                }
                return {
                    success: true,
                    uploadUrl: url,
                    uploadMethod: 'PUT',
                    uploadHeaders: {
                        'Content-Type': input.fileMimeType,
                        host: 'files.test',
                    },
                    fileName: `${input.fileSha256Hex}.${ext}`,
                    markers: input.markers,
                };
            }
            default:
                return {
                    success: false,
                    errorCode: 'operation_not_found',
                    errorMessage: `Unknown procedure ${procedure}.`,
                };
        }
    }
}

/**
 * Test-only: a stand-in for Seed Bible's content import service, which
 * checks sign-ins against a {@link FakeRecordsServer} and publishes
 * through it.
 */
export class FakeImportService {
    readonly url = 'https://import.test';
    readonly jobs: {
        id: string;
        contentRecordName: string;
        status: string;
        items: any[];
    }[] = [];
    readonly publishCalls: {
        contentRecordName: string;
        keys?: string[];
        full?: boolean;
    }[] = [];
    readonly playlists = new Map<string, unknown>();
    private nextId = 1;

    constructor(private readonly records: FakeRecordsServer) {}

    private progress(job: FakeImportService['jobs'][number]) {
        return {
            id: job.id,
            contentRecordName: job.contentRecordName,
            kind: 'links',
            status: job.status,
            total: job.items.length,
            queued: job.status === 'running' ? job.items.length : 0,
            running: 0,
            done: 0,
            failed: 0,
            skipped: 0,
            createdAt: 1,
            updatedAt: 2,
        };
    }

    readonly fetch: typeof fetch = async (input, init) => {
        const url = new URL(
            typeof input === 'string'
                ? input
                : input instanceof URL
                  ? input.toString()
                  : input.url
        );
        if (url.origin !== this.url) return this.records.fetch(input, init);
        const key = (
            init?.headers as Record<string, string>
        )?.Authorization?.replace(/^Bearer /, '');
        if (!key || !this.records.sessions.has(key)) {
            return Response.json({ error: 'not_logged_in' }, { status: 401 });
        }
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        const method = init?.method ?? 'GET';
        const path = url.pathname;
        if (method === 'POST' && path === '/imports') {
            if (
                this.jobs.some(
                    (j) =>
                        j.contentRecordName === body.contentRecordName &&
                        j.status === 'running'
                )
            ) {
                return Response.json(
                    {
                        error: 'import_running',
                        message: 'An import is running.',
                    },
                    { status: 409 }
                );
            }
            const job = {
                id: `job_${this.nextId++}`,
                contentRecordName: body.contentRecordName,
                status: 'running',
                items: body.items,
            };
            this.jobs.push(job);
            return Response.json(this.progress(job));
        }
        if (method === 'GET' && path === '/imports') {
            const job = this.jobs.find(
                (j) =>
                    j.contentRecordName ===
                        url.searchParams.get('contentRecordName') &&
                    j.status === 'running'
            );
            return Response.json(job ? this.progress(job) : null);
        }
        const cancel = /^\/imports\/([^/]+)\/cancel$/.exec(path);
        if (method === 'POST' && cancel) {
            const job = this.jobs.find((j) => j.id === cancel[1]);
            if (!job)
                return Response.json({ error: 'not_found' }, { status: 404 });
            job.status = 'cancelled';
            return Response.json(this.progress(job));
        }
        if (method === 'POST' && path === '/publish') {
            this.publishCalls.push(body);
            const { RecordsClient } = await import('./seed-bible-records.js');
            const { publishChapters, CONTENT_ITEM_MARKER, contentItemSchema } =
                await import('./content-library.js');
            const client = new RecordsClient(
                this.records.endpoint,
                key,
                this.records.fetch
            );
            const listed = await client.listAllDataByMarker(
                body.contentRecordName,
                CONTENT_ITEM_MARKER
            );
            if (!listed.success) {
                return Response.json(
                    { error: listed.errorCode },
                    { status: 403 }
                );
            }
            const index = await publishChapters(
                {
                    getData: (r, a) => client.getData(r, a),
                    recordData: (r, a, d, m) => client.recordData(r, a, d, [m]),
                    eraseData: (r, a) => client.eraseData(r, a),
                    listByMarker: async (r, m) => {
                        const res = await client.listAllDataByMarker(r, m);
                        return res.success ? res.items : [];
                    },
                },
                body.contentRecordName,
                {
                    items: listed.items.map((i) =>
                        contentItemSchema.parse(i.data)
                    ),
                    keys: body.keys,
                    full: body.full,
                }
            );
            return Response.json(index);
        }
        const playlist = /^\/playlists\/([^/]+)$/.exec(path);
        if (method === 'GET' && playlist) {
            const found = this.playlists.get(decodeURIComponent(playlist[1]!));
            return found
                ? Response.json(found)
                : Response.json(
                      {
                          error: 'playlist_not_found',
                          message:
                              "That playlist doesn't exist, or it's private.",
                      },
                      { status: 404 }
                  );
        }
        return Response.json({ error: 'not_found' }, { status: 404 });
    };
}
