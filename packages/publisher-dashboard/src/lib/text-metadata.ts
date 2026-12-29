import {
    AuthorSourceSchema,
    AuthorTextSourceSchema,
} from '@helloao/tools/generation/texts.js';
import { findLicense } from './licenses.js';

// What the forms for an author and a text have, and the files that they make of it. They have to be what the API accepts,
// so they are checked with the same code.

export type Fields = Readonly<Record<string, unknown>>;
export type Values = Record<string, string>;

export interface Checked {
    /** Null if there are issues. */
    file: Fields | null;
    /** The path is empty if it isn't about one of the fields of the form. */
    issues: { path: string; message: string }[];
}

const REQUIRED = 'This is required';
const toText = (value: unknown) => (typeof value === 'string' ? value : '');

/** Leaves out what is empty, and keeps what the form doesn't have. */
function toFile(original: Fields, values: Fields): Fields {
    return Object.fromEntries(
        Object.entries({ ...original, ...values }).filter(
            ([, value]) => value !== '' && value !== undefined
        )
    );
}

/** The tools have a Zod of their own. */
interface Schema {
    safeParse: (value: unknown) => {
        error?:
            | { issues: { path: PropertyKey[]; message: string }[] }
            | undefined;
    };
}

function check(
    schema: Schema,
    file: Fields,
    {
        names,
        required,
        urls,
    }: {
        /** The fields of the form. */
        names: readonly string[];
        required: readonly string[];
        urls: readonly string[];
    }
): Checked {
    const missing = required.filter((name) => file[name] === undefined);
    const wrong = urls.filter(
        (name) =>
            file[name] !== undefined &&
            !/^https?:\/\/[^\s/]/i.test(toText(file[name]))
    );
    const others = (schema.safeParse(file).error?.issues ?? []).filter(
        ({ path }) => !missing.includes(String(path[0]))
    );
    const issues = [
        ...missing.map((path) => ({ path, message: REQUIRED })),
        ...wrong.map((path) => ({
            path,
            message: 'Use a full web address, such as “https://example.org”',
        })),
        ...others.map(({ path, message }) => {
            const name = String(path[0] ?? '');
            return names.includes(name)
                ? { path: name, message }
                : { path: '', message: [...path, message].join(': ') };
        }),
    ];
    return { file: issues.length > 0 ? null : file, issues };
}

const AUTHOR_FIELDS = ['name', 'description', 'website', 'imageUrl'] as const;

export const authorValues = (file: Fields): Values =>
    Object.fromEntries(AUTHOR_FIELDS.map((name) => [name, toText(file[name])]));

/** Makes an author.json. */
export const checkAuthor = (values: Values, original: Fields): Checked =>
    check(AuthorSourceSchema, toFile(original, trim(values)), {
        names: AUTHOR_FIELDS,
        required: ['name'],
        urls: ['website', 'imageUrl'],
    });

const TEXT_FIELDS = [
    'title',
    'language',
    'description',
    'date',
    'licenseUrl',
    'licenseNotice',
] as const;

export function textValues(file: Fields): Values {
    const { translationOf, license } = file;
    const original = (translationOf ?? {}) as {
        authorId?: string;
        id?: string;
    };
    return {
        ...Object.fromEntries(
            TEXT_FIELDS.map((name) => [name, toText(file[name])])
        ),
        license: findLicense(license).value,
        translationOf:
            original.authorId && original.id
                ? `${original.authorId}/${original.id}`
                : '',
    };
}

/** Makes a text.json. */
export function checkText(values: Values, original: Fields): Checked {
    const { license = '', translationOf = '', ...rest } = trim(values);
    const [, authorId, id] =
        /^([a-z0-9][a-z0-9_-]*)\/([a-z0-9][a-z0-9_-]*)$/.exec(translationOf) ??
        [];
    const checked = check(
        AuthorTextSourceSchema,
        toFile(original, {
            ...rest,
            license: findLicense(original.license).choose(license),
            translationOf: authorId && id ? { authorId, id } : undefined,
        }),
        {
            names: TEXT_FIELDS,
            required: ['title', 'language', 'licenseUrl'],
            urls: ['licenseUrl'],
        }
    );
    return translationOf && !id
        ? {
              file: null,
              issues: [
                  ...checked.issues,
                  {
                      path: 'translationOf',
                      message:
                          'Use the ID of the author, a slash, and the ID of the text',
                  },
              ],
          }
        : checked;
}

const trim = (values: Values): Values =>
    Object.fromEntries(
        Object.entries(values).map(([name, value]) => [name, value.trim()])
    );
