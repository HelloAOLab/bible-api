import type { UpdateParams } from '../workflows/update-upstreams.js';

export type StartUpdate = (params: UpdateParams) => Promise<void>;

/** Starts looking for updates, of one resource or of all of them. */
export async function startUpdate(
    env: Pick<Env, 'UPDATE_WORKFLOW'>,
    params: UpdateParams
): Promise<void> {
    await env.UPDATE_WORKFLOW.create({ params });
}
