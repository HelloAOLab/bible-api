import { buildSwordTestament } from '@helloao/tools/parser/test/sword-module-builder.js';
import type { PublishTarget } from '../../src/targets.js';
import { ResourceIdSchema } from '../../src/ids.js';
import { client, createTestGroup, createTestResource } from './publisher.js';
import { encode, type Files } from './sources.js';

/** A commentary in a group of its own, which doesn't need approvals. */
export async function createCommentary(targets: PublishTarget[] = ['free']) {
    const { groupId, owner, editor } = await createTestGroup();
    await client`update groups set requires_approval = false where id = ${groupId}`;
    const resource = await createTestResource(groupId, editor, {
        kind: 'commentary',
        id: ResourceIdSchema.parse(`test-${crypto.randomUUID().slice(0, 13)}`),
        targets,
    });
    return { groupId, owner, editor, ...resource };
}

export const commentaryMetadata = (id: string, values: object = {}) => ({
    id,
    name: 'Notes',
    englishName: 'Notes',
    language: 'eng',
    direction: 'ltr',
    licenseUrl: 'https://example.com/license',
    website: 'https://example.com',
    ...values,
});

export const commentaryFile = (id: string, values?: object): Files => ({
    'metadata.json': encode(JSON.stringify(commentaryMetadata(id, values))),
});

const quote = (text: string) => `"${text.replaceAll('"', '""')}"`;

/** A CSV file, from rows such as `['Genesis', '', '', 'The introduction']`. */
export const csv = (...rows: [string, string, string, string][]) =>
    encode(
        [
            'book,chapter,verse,commentaries',
            ...rows.map((row) => row.map(quote).join(',')),
        ].join('\n')
    );

interface TyndaleItem {
    type: 'StudyNote' | 'BookIntro' | 'BookIntroSummary' | 'Profile';
    refs: string;
    body: string;
    /** The name and the title of a profile. */
    name?: string;
}

/** A file of Tyndale's open resources. */
export const tyndale = (...items: TyndaleItem[]) =>
    encode(
        `<items release="1.25">${items
            .map(
                ({ type, refs, body, name = refs }) =>
                    `<item name="${name}" typename="${type}" product="Test"><title>About ${name}</title><refs>${refs}</refs><body><p>${body}</p></body></item>`
            )
            .join('\n')}</items>`
    );

type Entries = Parameters<typeof buildSwordTestament>[1];

/** A SWORD module, the way that CrossWire has them. */
export function swordModule(
    name: string,
    entries: { ot?: Entries; nt?: Entries }
): Files {
    const folder = `modules/comments/zcom/${name.toLowerCase()}`;
    const files: Files = {
        [`mods.d/${name.toLowerCase()}.conf`]: encode(
            `[${name}]\nDataPath=./${folder}/\nModDrv=zCom\nBlockType=BOOK\nEncoding=UTF-8\nSourceType=OSIS\n`
        ),
    };
    for (const testament of ['ot', 'nt'] as const) {
        const own = entries[testament];
        if (own) {
            const { index, blocks, data } = buildSwordTestament(testament, own);
            Object.assign(files, {
                [`${folder}/${testament}.bzv`]: index,
                [`${folder}/${testament}.bzs`]: blocks,
                [`${folder}/${testament}.bzz`]: data,
            });
        }
    }
    return files;
}
