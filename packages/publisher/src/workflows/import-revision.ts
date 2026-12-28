import {
    WorkflowEntrypoint,
    type WorkflowEvent,
    type WorkflowStep,
    type WorkflowStepConfig,
} from 'cloudflare:workers';
import { z } from 'zod';
import { connect } from '../db/client.js';
import { JobIdSchema } from '../ids.js';
import {
    abandonImport,
    addBookAudio,
    commitSources,
    findBooksWithAudio,
    parseFile,
    readAudio,
    storeUploads,
    summarize,
    validateManifest,
    type FileOutcome,
    type ImportContext,
    type Manifest,
    type SourceFile,
} from '../imports/import.js';
import { Issues } from '../imports/report.js';
import { PROCESSOR_VERSION } from '../processor-version.js';
import { listTargets } from '../publishing/destination.js';
import { SourceRepository } from '../storage/source-repository.js';
import { mapConcurrently } from '../storage/streams.js';

export const ImportParamsSchema = z.object({ jobId: JobIdSchema });
export type ImportParams = z.infer<typeof ImportParamsSchema>;

/** For steps that only fail when a service does. They are retried for about 5 minutes. */
const RELIABLE = {
    retries: { limit: 6, delay: '5 seconds', backoff: 'exponential' },
    timeout: '10 minutes',
} as const satisfies WorkflowStepConfig;

/** Parsing depends on what users upload. A file that crashes it will most likely do so again. */
export const PARSE = {
    retries: { limit: 2, delay: '2 seconds', backoff: 'exponential' },
    timeout: '1 minute',
} as const satisfies WorkflowStepConfig;

/** Stores the sources of a submitted revision, then parses and checks them. The instance ID is the job's ID. */
export class ImportRevision extends WorkflowEntrypoint<Env, ImportParams> {
    override async run(
        event: Readonly<WorkflowEvent<ImportParams>>,
        step: WorkflowStep
    ): Promise<void> {
        const { jobId } = ImportParamsSchema.parse(event.payload);
        try {
            for (let i = 0, more = true; more; i++) {
                more = await step.do(`store-uploads:${i}`, RELIABLE, () =>
                    this.withContext((context) => storeUploads(context, jobId))
                );
            }
            await step.do('commit-sources', RELIABLE, () =>
                this.withContext((context) => commitSources(context, jobId))
            );
            const manifest = await step.do('validate-manifest', RELIABLE, () =>
                this.withContext((context) => validateManifest(context, jobId))
            );

            let done = 0;
            const files = await mapConcurrently(
                [...manifest.sources.entries()],
                // Every file that is being parsed takes up memory.
                2,
                async ([i, source]): Promise<FileOutcome> => {
                    const result = await step
                        .do(`parse-file:${i}`, PARSE, () =>
                            this.withContext((context) =>
                                parseFile(
                                    context,
                                    jobId,
                                    source,
                                    manifest.metadata,
                                    done + 1
                                )
                            )
                        )
                        .catch((error: unknown) => crashed(source, error));
                    done += 1;
                    return { ...source, result };
                }
            );

            const audio = manifest.hasAudio
                ? await this.readAudio(step, jobId, manifest, files)
                : null;
            await step.do('summarize', RELIABLE, () =>
                this.withContext((context) =>
                    summarize(context, jobId, manifest, files, audio)
                )
            );
        } catch (error) {
            console.error('The import crashed', jobId, error);
            await step.do('abandon', RELIABLE, () =>
                this.withContext(({ db }) => abandonImport(db, jobId))
            );
        }
    }

    /** Checks the audio, and adds it to the books. */
    private async readAudio(
        step: WorkflowStep,
        jobId: ImportParams['jobId'],
        { metadata }: Manifest,
        files: FileOutcome[]
    ) {
        const audio = await step.do('read-audio', RELIABLE, () =>
            this.withContext((context) => readAudio(context, jobId))
        );
        const books = metadata
            ? await mapConcurrently(
                  findBooksWithAudio(audio, files),
                  2,
                  ({ bookId, file }) =>
                      step.do(`add-audio:${bookId}`, RELIABLE, () =>
                          this.withContext((context) =>
                              addBookAudio(
                                  context,
                                  jobId,
                                  bookId,
                                  file,
                                  metadata
                              )
                          )
                      )
              )
            : [];
        return { ...audio, books };
    }

    /**
     * Steps can run on different machines, so each one needs its own connection.
     * It has to be closed after the step. Otherwise they all stay open until the import ends, and there can be hundreds.
     */
    private async withContext<T>(
        run: (context: ImportContext) => Promise<T>
    ): Promise<T> {
        const { env } = this;
        const db = connect(env.HYPERDRIVE.connectionString);
        try {
            return await run({
                db,
                staging: env.STAGING_BUCKET,
                sources: new SourceRepository(
                    db,
                    env.SOURCES_BUCKET,
                    env.STAGING_BUCKET
                ),
                processorVersion: PROCESSOR_VERSION,
                urls: listTargets(env).map((t) => t.url),
            });
        } finally {
            await db.$client.end({ timeout: 5 });
        }
    }
}

function crashed(source: SourceFile, error: unknown) {
    console.error('Could not parse', source.sha256, error);
    const issues = new Issues(1);
    issues.error({
        code: 'parse_error',
        message:
            'The file could not be parsed within the time and memory limits',
    });
    return { books: [], issues: issues.toJSON() };
}
