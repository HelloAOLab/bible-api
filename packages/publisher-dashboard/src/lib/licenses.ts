import { COMMON_LICENSES } from '@helloao/publisher/metadata-schema.js';

/** The license of the file, if it isn't one of the common ones. */
const KEEP = 'keep';
const NOT_SAID = '';

const isSame = (a: object, b: object) =>
    JSON.stringify(Object.entries(a).sort()) ===
    JSON.stringify(Object.entries(b).sort());

/** Finds out which of the choices the license of a file is. */
export function findLicense(license: unknown): {
    value: string;
    options: { value: string; label: string }[];
    /** Gets the license for a choice. Undefined if it isn't said. */
    choose: (value: string) => unknown;
} {
    const isGiven = typeof license === 'object' && license !== null;
    const value = isGiven
        ? (Object.entries(COMMON_LICENSES).find(([, common]) =>
              isSame(common, license)
          )?.[0] ?? KEEP)
        : NOT_SAID;
    return {
        value,
        options: [
            { value: NOT_SAID, label: 'Something else, or I’m not sure' },
            ...Object.keys(COMMON_LICENSES).map((name) => ({
                value: name,
                label: name,
            })),
            ...(value === KEEP
                ? [{ value: KEEP, label: 'As it is in the file now' }]
                : []),
        ],
        choose: (chosen) =>
            chosen === KEEP
                ? license
                : COMMON_LICENSES[chosen as keyof typeof COMMON_LICENSES],
    };
}
