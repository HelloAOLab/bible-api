/**
 * A file that can be uploaded to a destination.
 */
export interface UploadableFile {
    /**
     * The path of the file in the destination, such as `/api/eng_kjv/GEN/1.json`.
     */
    readonly path: string;

    /**
     * Gets the base64-encoded SHA-256 hash of the content of the file, if known.
     */
    sha256?(): string;
}

/**
 * Uploads files to a destination (an S3 bucket, a directory, a zip file, ...).
 * @typeParam TFile The type of files that the uploader accepts.
 */
export interface Uploader<TFile extends UploadableFile = UploadableFile> {
    /**
     * Gets the ideal batch size for the uploader.
     * Null if the uploader does not need batching.
     */
    readonly idealBatchSize: number | null;

    /**
     * Uploads the given file.
     * @param file The file to upload.
     * @param overwrite Whether the file should be overwritten if it already exists.
     * @returns True if the file was uploaded. False if the file was skipped due to already existing.
     */
    upload(file: TFile, overwrite: boolean): Promise<boolean>;

    /**
     * Deletes the files at the given paths.
     * Paths that don't exist are ignored.
     * Optional because some destinations (like zip files) are always written from scratch.
     * @param paths The paths of the files to delete.
     */
    delete?(paths: string[]): Promise<void>;

    /**
     * Disposes resources that the uploader uses.
     */
    dispose?(): Promise<void>;
}
