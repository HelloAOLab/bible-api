import {
    S3Client,
    PutObjectCommand,
    GetObjectCommand,
    HeadObjectCommand,
    ListObjectsV2Command,
    NoSuchKey,
    DeleteObjectsCommand,
    NotFound,
} from '@aws-sdk/client-s3';
import { fromNodeProviderChain } from '@aws-sdk/credential-providers'; // ES6 import
import { SerializedFile, Uploader } from './files.js';
import { AwsCredentialIdentity, Provider } from '@smithy/types';
import { input, password } from '@inquirer/prompts';
import { log } from '@helloao/tools';

export class S3Uploader implements Uploader {
    private _client: S3Client;

    private _bucketName: string;
    private _keyPrefix: string;

    get idealBatchSize() {
        return 75;
    }

    get retryCount() {
        return 10;
    }

    constructor(
        bucketName: string,
        keyPrefix: string,
        profile:
            | string
            | null
            | AwsCredentialIdentity
            | Provider<AwsCredentialIdentity>,
        region?: string
    ) {
        this._bucketName = bucketName;
        this._keyPrefix = keyPrefix;
        this._client = new S3Client({
            region: region,
            credentials:
                !profile || typeof profile === 'string'
                    ? fromNodeProviderChain({ profile: profile ?? undefined })
                    : profile,
            maxAttempts: 10,
            retryMode: 'standard',
        });

        if ((!process.env.AWS_REGION || !process.env.AWS_PROFILE) && !region) {
            const logger = log.getLogger();
            logger.warn(
                'No AWS_REGION or AWS_PROFILE environment variable set. This may cause issues with the S3 client.'
            );
        }
    }

    async upload(file: SerializedFile, overwrite: boolean): Promise<boolean> {
        const logger = log.getLogger();
        let lastErr: unknown;
        for (let attempt = 0; attempt <= this.retryCount; attempt++) {
            if (attempt > 0) {
                const delayMs = Math.pow(2, attempt - 1) * 1000;
                logger.warn(
                    `[s3] Retrying upload (attempt ${attempt}/${this.retryCount}) for ${file.path} after ${delayMs}ms`
                );
                await new Promise((resolve) => setTimeout(resolve, delayMs));
            }
            try {
                return await this._upload(file, overwrite);
            } catch (err) {
                lastErr = err;
                logger.error(
                    `[s3] Upload attempt ${attempt + 1} failed for file: ${file.path}`,
                    err
                );
            }
        }
        throw lastErr;
    }

    async delete(paths: string[]): Promise<void> {
        // DeleteObjects accepts at most 1000 keys per request.
        for (let i = 0; i < paths.length; i += 1000) {
            const keys = paths.slice(i, i + 1000).map((p) => this._getKey(p));
            const result = await this._client.send(
                new DeleteObjectsCommand({
                    Bucket: this._bucketName,
                    Delete: {
                        Objects: keys.map((Key) => ({ Key })),
                        Quiet: true,
                    },
                })
            );

            if (result.Errors && result.Errors.length > 0) {
                const first = result.Errors[0];
                throw new Error(
                    `[s3] Failed to delete ${result.Errors.length} objects. First error: ${first.Key}: ${first.Code} ${first.Message}`
                );
            }
        }
    }

    private _getKey(filePath: string): string {
        const path = filePath.startsWith('/')
            ? filePath.substring(1)
            : filePath;
        return this._keyPrefix ? `${this._keyPrefix}/${path}` : path;
    }

    private async _upload(
        file: SerializedFile,
        overwrite: boolean
    ): Promise<boolean> {
        const logger = log.getLogger();
        const key = this._getKey(file.path);

        const hash = file.sha256?.();
        const head = new HeadObjectCommand({
            Bucket: this._bucketName,
            Key: key,
            ChecksumMode: 'ENABLED',
        });

        if (hash || !overwrite) {
            try {
                const existingFile = await this._client.send(head);
                let matches = true;
                if (hash && existingFile.ChecksumSHA256) {
                    if (
                        hash.localeCompare(
                            existingFile?.ChecksumSHA256 ?? '',
                            undefined,
                            {
                                sensitivity: 'base',
                            }
                        ) === 0
                    ) {
                        // File is already uploaded and matches the checksum.
                        return false;
                    } else {
                        // File is already uploaded but the checksums don't match.
                        matches = false;
                    }
                } else {
                    // File is already uploaded but the checksum is not available.
                    logger.log(`[s3] Checksum not available: ${key}`);

                    // Assume the file has changed and needs to be uploaded again.
                    matches = false;
                }

                if (matches && !overwrite) {
                    return false;
                }
            } catch (err: any) {
                if (err instanceof NotFound) {
                    // not found, so we can try to write the file.
                } else {
                    throw err;
                }
            }
        }

        const command = new PutObjectCommand({
            Bucket: this._bucketName,
            Key: key,
            Body: file.content,
            ContentType: 'application/json',
            ChecksumSHA256: hash,
            ChecksumAlgorithm: 'SHA256',
        });

        await this._client.send(command);
        return true;
    }
}

/**
 * Reads the files of a bucket.
 */
export class S3Reader {
    private _client: S3Client;

    constructor(
        private _bucketName: string,
        credentials: AwsCredentialIdentity | Provider<AwsCredentialIdentity>,
        region?: string
    ) {
        this._client = new S3Client({ region, credentials, maxAttempts: 10 });
    }

    /**
     * Gets the text of a file, or null if there is none.
     * @param path The path, such as "/api/available_translations.json".
     */
    async read(path: string): Promise<string | null> {
        try {
            const { Body } = await this._client.send(
                new GetObjectCommand({
                    Bucket: this._bucketName,
                    Key: path.replace(/^\//, ''),
                })
            );
            return (await Body?.transformToString('utf-8')) ?? null;
        } catch (err) {
            if (err instanceof NoSuchKey) {
                return null;
            }
            throw err;
        }
    }

    /**
     * Lists the paths of all files in a folder and its folders.
     * @param folder The path of the folder, such as "/api/BSB/".
     */
    async listFiles(folder: string): Promise<string[]> {
        const paths: string[] = [];
        for await (const page of this._list(folder)) {
            for (const { Key } of page.Contents ?? []) {
                paths.push(`/${Key}`);
            }
        }
        return paths;
    }

    /**
     * Lists the paths of the folders that are directly in a folder.
     * @param folder The path of the folder, such as "/api/".
     */
    async listFolders(folder: string): Promise<string[]> {
        const paths: string[] = [];
        for await (const page of this._list(folder, '/')) {
            for (const { Prefix } of page.CommonPrefixes ?? []) {
                paths.push(`/${Prefix}`);
            }
        }
        return paths;
    }

    private async *_list(folder: string, delimiter?: string) {
        let token: string | undefined;
        do {
            const page = await this._client.send(
                new ListObjectsV2Command({
                    Bucket: this._bucketName,
                    Prefix: folder.replace(/^\//, ''),
                    Delimiter: delimiter,
                    ContinuationToken: token,
                })
            );
            yield page;
            token = page.NextContinuationToken;
        } while (token);
    }
}

/**
 * Parses the given S3 URL into its bucket name and object key.
 * @param url The URL to parse.
 */
export function parseS3Url(url: string) {
    const regex = /^s3:\/\/([a-z0-9.\-]+)(\/[^${}]*)?$/;
    const matched = url.match(regex);
    if (matched) {
        const arr = [...matched];
        let key = arr[2] ?? '';
        if (key.startsWith('/')) {
            key = key.substring(1);
        }
        return {
            bucketName: arr[1],
            objectKey: key,
        };
    }
    return undefined;
}

/**
 * Gets the HTTP URL for the given S3 URL.
 * @param s3Url The S3 URL to convert.
 */
export function getHttpUrl(s3Url: string) {
    const parsed = parseS3Url(s3Url);
    if (!parsed) {
        return undefined;
    }
    const { bucketName, objectKey } = parsed;
    if (objectKey) {
        return `https://${bucketName}.s3.amazonaws.com/${objectKey}`;
    } else {
        return `https://${bucketName}.s3.amazonaws.com`;
    }
}

/**
 * A provider that gets the credentials directly from the user input.
 */
export const askForAccessKeyProvider: Provider<
    AwsCredentialIdentity
> = async () => {
    const accessKeyId = await input({
        message: 'Enter your AWS Access Key ID',
    });
    const secretAccessKey = await password({
        message: 'Enter your AWS Secret Access Key',
    });

    return {
        accessKeyId,
        secretAccessKey,
    };
};

/**
 * Defines a provider that tries to get the credentials from the given list of providers.
 * @param providers The providers to try.
 */
export function providerChain(
    ...providers: Provider<AwsCredentialIdentity>[]
): Provider<AwsCredentialIdentity> {
    return async () => {
        for (const provider of providers) {
            const creds = await provider();
            if (creds?.accessKeyId && creds?.secretAccessKey) {
                return creds;
            }
        }

        return {
            accessKeyId: '',
            secretAccessKey: '',
        };
    };
}

/**
 * Gets the default provider for the given options.
 *
 * Defaults first to using the provided access key and secret access key, then to using the given profile, then finally to asking the user for the access key.
 * @param options
 */
export function defaultProviderForOptions(options: {
    accessKeyId?: string;
    secretAccessKey?: string;
    profile?: string;
}): Provider<AwsCredentialIdentity> | AwsCredentialIdentity {
    if (options.accessKeyId && options.secretAccessKey) {
        return {
            accessKeyId: options.accessKeyId,
            secretAccessKey: options.secretAccessKey,
        };
    }

    return providerChain(
        fromNodeProviderChain({ profile: options.profile }),
        askForAccessKeyProvider
    );
}
