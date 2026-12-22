import { AwsClient } from 'aws4fetch';
import { UPLOAD_URL_LIFETIME_S } from '../limits.js';

export interface UploadSignerSettings {
    // Settings that weren't filled in are missing, or empty.
    accountId: string | undefined;
    bucket: string | undefined;
    accessKeyId: string | undefined;
    secretAccessKey: string | undefined;
}

/** Makes URLs that files can be uploaded to, straight to the staging bucket. */
export class UploadSigner {
    /** Gets a signer, or null if its settings are missing. */
    static create(settings: UploadSignerSettings): UploadSigner | null {
        const { accountId, bucket, accessKeyId, secretAccessKey } = settings;
        return accountId && bucket && accessKeyId && secretAccessKey
            ? new UploadSigner(
                  new AwsClient({
                      accessKeyId,
                      secretAccessKey,
                      service: 's3',
                      region: 'auto',
                  }),
                  `https://${accountId}.r2.cloudflarestorage.com/${bucket}`
              )
            : null;
    }

    private constructor(
        private readonly aws: AwsClient,
        private readonly baseUrl: string
    ) {}

    /** The URL only accepts a PUT of exactly this many bytes, because the size is part of the signature. */
    async sign(key: string, size: number): Promise<string> {
        const url = new URL(`${this.baseUrl}/${key}`);
        url.searchParams.set('X-Amz-Expires', String(UPLOAD_URL_LIFETIME_S));
        const { url: signed } = await this.aws.sign(url.href, {
            method: 'PUT',
            headers: { 'Content-Length': String(size) },
            aws: { signQuery: true, allHeaders: true },
        });
        return signed;
    }
}
