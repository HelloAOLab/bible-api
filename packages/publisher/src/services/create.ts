import { getWorkflows, startJob } from '../maintenance/jobs.js';
import { CODE_HASHES } from '../processor-version.js';
import { getDestination, listTargets } from '../publishing/destination.js';
import type { RequestEnv } from '../routes/common.js';
import { UploadSigner } from '../storage/upload-signer.js';
import type { ServiceContext } from './context.js';
import { createMailer } from './mailer.js';

/** Gives the services what they need. The REST API and the MCP server both use this. */
export function createService(
    env: RequestEnv,
    {
        db,
        principal,
        sources,
    }: Pick<ServiceContext, 'db' | 'principal' | 'sources'>
): ServiceContext {
    return {
        db,
        principal,
        sources,
        staging: env.STAGING_BUCKET,
        uploadSigner: UploadSigner.create({
            accountId: env.R2_ACCOUNT_ID,
            bucket: env.R2_STAGING_BUCKET_NAME,
            accessKeyId: env.R2_ACCESS_KEY_ID,
            secretAccessKey: env.R2_SECRET_ACCESS_KEY,
        }),
        startJob: (job) => startJob(getWorkflows(env), job),
        targets: listTargets(env),
        getDestination: (target, signal) => getDestination(env, target, signal),
        codeHashes: CODE_HASHES,
        mailer: createMailer({
            from: env.INVITE_FROM,
            region: env.SES_REGION,
            accessKeyId: env.SES_ACCESS_KEY_ID,
            secretAccessKey: env.SES_SECRET_ACCESS_KEY,
        }),
        dashboardUrl: env.DASHBOARD_URL,

        publisherUrl: env.PUBLISHER_URL,
        links: env.OAUTH_KV,
        oauth: env.OAUTH_PROVIDER,
    };
}
