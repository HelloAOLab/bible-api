import { exports } from 'cloudflare:workers';
import { expect, expectTypeOf, it } from 'vitest';
import { createPublisherClient } from '../../publisher-client/index.js';
import {
    createTestGroup,
    newTranslationId,
    useFakeServices,
} from './helpers/publisher.js';

useFakeServices();

it('works with the generated client', async () => {
    const { groupId, editor } = await createTestGroup();
    const publisher = createPublisherClient({
        baseUrl: 'https://publisher.test',
        token: () => Promise.resolve(editor.jwt),
        fetch: (request) => exports.default.fetch(request),
    });
    const id = newTranslationId();
    const created = await publisher.POST('/v1/resources', {
        body: {
            kind: 'translation',
            id,
            groupId,
            targets: ['free', 'private'],
        },
    });
    expect(created.data).toMatchObject({ id, status: 'draft' });

    const read = await publisher.GET('/v1/resources/{kind}/{id}', {
        params: { path: { kind: 'translation', id } },
    });
    expect(read.data?.groupId).toBe(groupId);
    type Data = NonNullable<typeof read.data>;
    expectTypeOf<Data['kind']>().toEqualTypeOf<
        'translation' | 'commentary' | 'dataset' | 'author'
    >();
    expectTypeOf<Data['approvedAt']>().toEqualTypeOf<string | null>();

    const refused = await publisher.POST('/v1/groups', {
        body: { slug: 'mine', name: 'Mine' },
    });
    expect(refused.response.status).toBe(403);
    expect(refused.error?.error.code).toBe('forbidden');
});
