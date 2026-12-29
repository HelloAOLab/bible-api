import { expect, it } from 'vitest';
import {
    authorValues,
    checkAuthor,
    checkText,
    textValues,
} from '../src/lib/text-metadata.js';

const TEXT = {
    title: 'On prayer',
    language: 'eng',
    licenseUrl: 'https://example.org/license',
};

it('makes an author.json without what is empty', () => {
    const values = { ...authorValues({}), name: ' Ann ' };
    expect(checkAuthor(values, {})).toEqual({
        file: { name: 'Ann' },
        issues: [],
    });
});

it('says which fields are wrong', () => {
    expect(
        checkAuthor({ ...authorValues({}), website: 'javascript:1' }, {}).issues
    ).toEqual([
        { path: 'name', message: 'This is required' },
        {
            path: 'website',
            message: expect.stringContaining('web address') as string,
        },
    ]);
    const { file, issues } = checkText(
        { ...textValues({}), date: '1741-13', translationOf: 'on-prayer' },
        {}
    );
    expect(file).toBeNull();
    expect(issues.map((i) => i.path)).toEqual([
        'title',
        'language',
        'licenseUrl',
        'date',
        'translationOf',
    ]);
});

it('keeps what the form of a text does not have', () => {
    const original = {
        ...TEXT,
        description: 'Old',
        parts: { 1: { title: 'First' } },
        authors: [{ id: 'ann' }, { id: 'bob', role: 'editor' }],
        translationOf: { authorId: 'carl', id: 'gebet' },
    };
    const values = textValues(original);
    expect(checkText(values, original).file).toEqual(original);
    const { file } = checkText(
        {
            ...values,
            description: '',
            translationOf: '',
            license: 'CC BY',
        },
        original
    );
    expect(file).toEqual({
        ...TEXT,
        parts: original.parts,
        authors: original.authors,
        license: expect.objectContaining({
            attribution: 'required',
        }) as object,
    });
});

it('explains mistakes in what the form does not have', () => {
    const original = { ...TEXT, unknown: 1 };
    const { file, issues } = checkText(textValues(original), original);
    expect(file).toBeNull();
    expect(issues).toEqual([
        { path: '', message: expect.stringContaining('unknown') as string },
    ]);
});
