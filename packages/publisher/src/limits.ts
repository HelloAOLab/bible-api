const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

/** The limits on uploads. Errors name the limit that was exceeded. */
export const LIMITS = {
    /** One file. They are parsed in memory, and a Worker has 128 MB. Real books are at most about 2 MB. */
    file_size: 10 * MB,
    /** One file of a SWORD module, which has the commentary on a testament. The largest at CrossWire have about 12 MB. */
    module_file_size: 30 * MB,
    /** One file that is sent through the API instead of to a presigned URL. */
    inline_file_size: 5 * MB,
    /** All files of a revision, except for audio. */
    revision_size: 500 * MB,
    /** The number of files of a revision, except for audio, or of entries of an archive. */
    file_count: 2000,
    /** The recording of one chapter. They are never in memory as a whole. */
    audio_file_size: 100 * MB,
    /** All recordings of a revision, and their timings. */
    audio_size: 20 * GB,
    /** Their number. A Bible has 1,189 chapters. */
    audio_file_count: 10_000,
    /** All files of a proposal. Anyone can make one. A whole Bible has about 2 GB. */
    proposal_size: 5 * GB,
    /** Their number. A recording and timings for each chapter of a Bible are 2,378. */
    proposal_file_count: 3000,
    /** The proposals of one person that nobody has decided on yet. */
    proposals_waiting: 3,
    /** The proposals that one person can start within 24 hours. */
    proposals_per_day: 10,
    /** The number of files of a revision that have to be parsed. */
    source_file_count: 400,
    /** The number of texts of an author. Each one is a few steps of a workflow. */
    text_count: 800,
    /** The people, places, words and so on of a dataset. Each one is a file of the API. The largest has 18,085. */
    entity_count: 40_000,
    /** What an import from a URL downloads. */
    download_size: 200 * MB,
    /** What an archive expands to. */
    expanded_size: 1024 * MB,
    /** What is downloaded of one translation when it's updated automatically. All of it is in memory. */
    upstream_size: 48 * MB,
} as const;

export type LimitName = keyof typeof LIMITS;

export const DOWNLOAD_TIMEOUT_MS = 20_000;
export const UPLOAD_URL_LIFETIME_S = 15 * 60;

/** After this, a lifecycle rule deletes uploads. Proposals that nobody has decided on expire then. */
export const UPLOAD_LIFETIME_DAYS = 60;
