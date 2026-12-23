/**
 * Metadata that isn't valid, and what is said about it. The tests of the API and of the dashboard's form both use these
 * (packages/publisher-dashboard/test/metadata-form.spec.tsx), so that people always read the same.
 */
export interface MetadataCase {
    /** The changed fields of metadata that is valid otherwise. */
    values: Record<string, string>;
    issues: { path: string; message: string }[];
}

const REQUIRED = 'This is required';
const ADDRESS = 'Use a full web address, such as "https://example.org"';
const LANGUAGE = 'Use a language code, such as "eng"';
const LICENSE = 'Say where the license can be found';

export const METADATA_CASES: Record<string, MetadataCase> = {
    'no name': {
        values: { name: '' },
        issues: [{ path: 'name', message: REQUIRED }],
    },
    'a name of only spaces': {
        values: { englishName: '   ' },
        issues: [{ path: 'englishName', message: REQUIRED }],
    },
    'no short name': {
        values: { shortName: '' },
        issues: [{ path: 'shortName', message: REQUIRED }],
    },
    'the name of a language': {
        values: { language: 'English' },
        issues: [{ path: 'language', message: LANGUAGE }],
    },
    'no language': {
        values: { language: '' },
        issues: [{ path: 'language', message: LANGUAGE }],
    },
    'no website': {
        values: { website: '' },
        issues: [{ path: 'website', message: ADDRESS }],
    },
    'a website without https://': {
        values: { website: 'example.org' },
        issues: [{ path: 'website', message: ADDRESS }],
    },
    'a website that runs code': {
        values: { website: 'javascript:alert(1)' },
        issues: [{ path: 'website', message: ADDRESS }],
    },
    'no license': {
        values: { licenseUrl: '' },
        issues: [{ path: 'licenseUrl', message: LICENSE }],
    },
    'the name of a license': {
        values: { licenseUrl: 'CC BY 4.0' },
        issues: [{ path: 'licenseUrl', message: ADDRESS }],
    },
    'several mistakes': {
        values: { name: '', website: 'www', licenseUrl: '' },
        issues: [
            { path: 'name', message: REQUIRED },
            { path: 'website', message: ADDRESS },
            { path: 'licenseUrl', message: LICENSE },
        ],
    },
};
