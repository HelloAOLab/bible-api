// Reads and saves a signed-in user's Custom Brandings on Seed Bible's records
// server, the same way the Seed Bible app does.
import {
    BrandingEditError,
    CUSTOMIZATION_MARKER,
    customizationRecordName,
    fillSchemeDefaults,
    parseCustomization,
    type BrandingRole,
    type LocatedCustomization,
    type StoredCustomization,
} from './branding.js';
import {
    DEAD_SESSION_ERROR_CODES,
    type ProcedureResult,
    type RecordsClient,
} from './seed-bible-records.js';

/** A failed call to Seed Bible, with a message meant for the person. */
export class SeedBibleError extends Error {
    constructor(
        readonly code: string,
        message: string
    ) {
        super(message);
        this.name = 'SeedBibleError';
    }
}

export function fail(
    result: { errorCode: string; errorMessage: string },
    doing: string
): never {
    if (DEAD_SESSION_ERROR_CODES.has(result.errorCode)) {
        throw new SeedBibleError(
            result.errorCode,
            'Your Seed Bible sign-in has expired or was signed out. Reconnect this app to Seed Bible (sign in again) and try again.'
        );
    }
    if (result.errorCode === 'not_authorized') {
        throw new SeedBibleError(
            result.errorCode,
            `Seed Bible didn't allow ${doing}. You may no longer be a member of this Custom Branding's team.`
        );
    }
    throw new SeedBibleError(
        result.errorCode,
        `Couldn't ${doing}: ${result.errorMessage} (${result.errorCode})`
    );
}

export function unwrap<T extends object>(
    result: ProcedureResult<T>,
    doing: string
): { success: true } & T {
    if (!result.success) fail(result, doing);
    return result;
}

export interface BrandingServiceOptions {
    client: RecordsClient;
    userId: string;
    now?: () => number;
    newId?: () => string;
}

export class BrandingService {
    readonly client: RecordsClient;
    readonly userId: string;
    private readonly now: () => number;
    private readonly newId: () => string;

    constructor(options: BrandingServiceOptions) {
        this.client = options.client;
        this.userId = options.userId;
        this.now = options.now ?? (() => Date.now());
        this.newId = options.newId ?? (() => crypto.randomUUID());
    }

    async getAccount() {
        const info = unwrap(
            await this.client.getUserInfo(this.userId),
            'read your Seed Bible account'
        );
        return {
            userId: this.userId,
            name: info.displayName || info.name || null,
            email: info.email || null,
        };
    }

    /** Every Custom Branding the user made or was added to, as in the app's "Your content". */
    async list(): Promise<LocatedCustomization[]> {
        const [personal, studios] = await Promise.all([
            this.client.listAllDataByMarker(this.userId, CUSTOMIZATION_MARKER),
            this.client.listStudios(this.userId),
        ]);
        const own = unwrap(personal, 'list your Custom Brandings');
        const found: LocatedCustomization[] = [];
        for (const item of own.items) {
            const c = parseCustomization(item.data);
            // One that names a studio lives in that studio's record; a copy
            // left in the creator's record isn't the real one.
            if (c && !c.studioId) {
                found.push({
                    customization: c,
                    recordName: this.userId,
                    role: 'owner',
                });
            }
        }
        // A failed studio listing leaves out only the shared brandings,
        // unless it failed because the person is signed out.
        if (
            !studios.success &&
            DEAD_SESSION_ERROR_CODES.has(studios.errorCode)
        ) {
            fail(studios, 'list your Custom Brandings');
        }
        const studioList = studios.success ? studios.studios : [];
        const shared = await Promise.all(
            studioList.map(async (studio) => {
                const result = await this.client.listAllDataByMarker(
                    studio.studioId,
                    CUSTOMIZATION_MARKER
                );
                if (!result.success) return [];
                const items: LocatedCustomization[] = [];
                for (const item of result.items) {
                    const c = parseCustomization(item.data);
                    if (c && c.studioId === studio.studioId) {
                        items.push({
                            customization: c,
                            recordName: studio.studioId,
                            role: studio.role as BrandingRole,
                        });
                    }
                }
                return items;
            })
        );
        return [...found, ...shared.flat()];
    }

    /** One of the user's Custom Brandings, read fresh from its record. */
    async get(id: string): Promise<LocatedCustomization> {
        const all = await this.list();
        const located = all.find((l) => l.customization.id === id);
        if (!located) {
            const named = all.filter(
                (l) => l.customization.name.toLowerCase() === id.toLowerCase()
            );
            if (named.length === 1) return named[0]!;
            throw new SeedBibleError(
                'not_found',
                `You have no Custom Branding with id "${id}". Use listCustomBrandings() to see their ids.`
            );
        }
        return located;
    }

    /**
     * Reads a Custom Branding fresh, applies `change`, and saves it. Reading
     * right before saving keeps someone else's recent edits to the parts
     * this change doesn't touch.
     */
    async update(
        id: string,
        change: (
            customization: StoredCustomization,
            located: LocatedCustomization
        ) => StoredCustomization | Promise<StoredCustomization>
    ): Promise<LocatedCustomization> {
        const located = await this.get(id);
        const fresh = unwrap(
            await this.client.getData(
                located.recordName,
                located.customization.id
            ),
            'read this Custom Branding'
        );
        const current = parseCustomization(fresh.data);
        if (!current) {
            throw new SeedBibleError(
                'invalid_record',
                'This Custom Branding is saved in a form this server doesn’t understand, so it wasn’t changed. Edit it in Seed Bible instead.'
            );
        }
        const changed = await change(current, {
            ...located,
            customization: current,
        });
        const saved = fillSchemeDefaults({ ...changed, updatedAt: this.now() });
        await this.save(located.recordName, saved);
        return { ...located, customization: saved };
    }

    async save(recordName: string, customization: StoredCustomization) {
        unwrap(
            await this.client.recordData(
                recordName,
                customization.id,
                customization,
                [CUSTOMIZATION_MARKER]
            ),
            'save this Custom Branding'
        );
    }

    /**
     * Creates a Custom Branding in a new studio of its own, as the app does,
     * so people can be added to it later without moving it.
     */
    async create(
        name: string,
        build: (studioId: string) => StoredCustomization
    ): Promise<LocatedCustomization> {
        // The studio is named after the branding, as in the app.
        const studio = unwrap(
            await this.client.createStudio(name),
            'create a team for the new Custom Branding'
        );
        const customization = build(studio.studioId);
        await this.save(studio.studioId, customization);
        return {
            customization,
            recordName: customizationRecordName(customization, this.userId),
            role: 'admin',
        };
    }

    /** Uploads a file into a Custom Branding's record and returns its URL. */
    async uploadFile(
        located: LocatedCustomization,
        bytes: Uint8Array,
        mimeType: string
    ): Promise<string> {
        const uploaded = unwrap(
            await this.client.uploadFile(located.recordName, bytes, mimeType, [
                CUSTOMIZATION_MARKER,
            ]),
            'upload the file'
        );
        return uploaded.url;
    }

    generateId(prefix: string): string {
        return `${prefix}_${this.newId()}`;
    }

    /** A new random id with no prefix. */
    uuid(): string {
        return this.newId();
    }

    timestamp(): number {
        return this.now();
    }
}

export { BrandingEditError };
