import { eq, and } from 'drizzle-orm';
import { jobs } from '../../src/db/schema.js';
import { ResourceIdSchema } from '../../src/ids.js';
import type { PublishTarget } from '../../src/targets.js';
import {
    client,
    createTestGroup,
    createTestResource,
    db,
} from './publisher.js';
import { encode, waitForJob, type Files } from './sources.js';

export const newAuthorId = (name = 'author') =>
    ResourceIdSchema.parse(`${name}_${crypto.randomUUID().slice(0, 13)}`);

/** An author in a group of its own, which doesn't need approvals. */
export async function createAuthor({
    id = newAuthorId(),
    targets = ['free'],
}: { id?: string; targets?: PublishTarget[] } = {}) {
    const { groupId, owner, editor } = await createTestGroup();
    await client`update groups set requires_approval = false where id = ${groupId}`;
    const resource = await createTestResource(groupId, editor, {
        kind: 'author',
        id: ResourceIdSchema.parse(id),
        targets,
    });
    return { groupId, owner, editor, ...resource };
}

const json = (value: unknown) => encode(JSON.stringify(value, null, 2));

/** An author.json. */
export const authorFile = (name: string, values: object = {}): Files => ({
    'author.json': json({ name, ...values }),
});

/** The files of a text. Each part is plain text. */
export function textFiles(
    id: string,
    parts: string[],
    values: object = {}
): Files {
    return {
        [`${id}/text.json`]: json({
            title: `About ${id}`,
            language: 'eng',
            licenseUrl: 'https://example.com/license',
            ...values,
        }),
        ...Object.fromEntries(
            parts.map((text, i) => [`${id}/${i + 1}.txt`, encode(text)])
        ),
    };
}

/** Waits until the job that publishes the author again is over. */
export async function waitForRefresh(id: string, count = 1) {
    for (let i = 0; i < 400; i++) {
        const all = await db
            .select({ id: jobs.id, createdBy: jobs.createdBy })
            .from(jobs)
            .where(
                and(
                    eq(jobs.resourceId, ResourceIdSchema.parse(id)),
                    eq(jobs.type, 'refresh')
                )
            );
        if (all.length >= count) {
            await Promise.all(all.map((j) => waitForJob(j.id)));
            return all;
        }
        await new Promise((resolve) => setTimeout(resolve, 50));
    }
    throw new Error(`Nothing refreshed ${id}`);
}
