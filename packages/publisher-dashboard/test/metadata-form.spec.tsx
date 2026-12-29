// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { METADATA_CASES } from '../../publisher/test/metadata-cases.js';
import { MetadataForm } from '../src/components/metadata-form.js';

const ID = 'eng_test';
const VALID = {
    id: ID,
    name: 'Test',
    englishName: 'Test',
    shortName: 'TST',
    language: 'eng',
    direction: 'ltr',
    website: 'https://example.com',
    licenseUrl: 'https://example.com/license',
};

const LABELS: Record<string, string> = {
    name: 'Name',
    englishName: 'Name in English',
    shortName: 'Short name',
    language: 'Language',
    website: 'Website',
    licenseUrl: 'Address of the license',
};
const inputOf = (path: string) =>
    screen.getByLabelText(LABELS[path] ?? path, { exact: true });

afterEach(cleanup);

function renderForm(metadata: Record<string, unknown>) {
    const onSave = vi.fn(() => Promise.resolve());
    render(
        <MetadataForm
            kind="translation"
            resourceId={ID}
            metadata={metadata}
            onSave={onSave}
        />
    );
    const save = () =>
        userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    return { onSave, save };
}

/** The messages by field, as people see them. */
const shownMessages = () =>
    Object.keys(LABELS).flatMap((path) => {
        const input = inputOf(path);
        const id = input.getAttribute('aria-describedby') ?? '';
        const message = id
            .split(' ')
            .filter((i) => i.endsWith('-error'))
            .map((i) => document.getElementById(i)?.textContent ?? '')[0];
        return message ? [{ path, message }] : [];
    });

// The test of the API uses the same cases (packages/publisher/test/import.spec.ts).
it.each(Object.entries(METADATA_CASES))(
    'refuses %s with the same message as the API',
    async (_, { values, issues }) => {
        const { language = VALID.language, ...typed } = values;
        // People can only choose a language that exists, but the file can have anything.
        const { onSave, save } = renderForm({ ...VALID, language });
        for (const [path, value] of Object.entries(typed)) {
            await userEvent.clear(inputOf(path));
            if (value) {
                await userEvent.type(inputOf(path), value);
            }
        }
        await save();
        await waitFor(() => {
            expect(shownMessages()).toHaveLength(issues.length);
        });
        const byPath = (a: { path: string }, b: { path: string }) =>
            a.path.localeCompare(b.path);
        expect(shownMessages().sort(byPath)).toEqual([...issues].sort(byPath));
        expect(onSave).not.toHaveBeenCalled();
    }
);

it('saves what is valid, and only the fields that the API knows', async () => {
    const { onSave, save } = renderForm({
        ...VALID,
        id: 'eng_other',
        unknown: 1,
    });
    await userEvent.selectOptions(screen.getByLabelText('License'), 'CC BY-SA');
    await save();
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith({
            ...VALID,
            license: {
                attribution: 'required',
                commercialUse: 'allowed',
                derivatives: 'allowed',
                copyleft: true,
                publicDomain: false,
            },
        });
    });
    expect(await screen.findByText('Saved.')).toBeTruthy();
});

it('finds a language by its name, and saves its code', async () => {
    const { onSave, save } = renderForm({ ...VALID, language: 'zh-Hant' });
    const input = screen.getByRole<HTMLInputElement>('combobox', {
        name: 'Language',
    });
    expect(input.value).toBe('zh-Hant');
    await userEvent.clear(input);
    await userEvent.type(input, 'swahili');
    await userEvent.click(
        await screen.findByRole('option', { name: 'Swahili Kiswahili swh' })
    );
    expect(input.value).toBe('Swahili (swh)');
    // What isn't chosen doesn't count.
    await userEvent.type(input, 'x');
    await userEvent.tab();
    expect(input.value).toBe('Swahili (swh)');
    await save();
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith({ ...VALID, language: 'swh' });
    });
});

it('keeps the code of a language that is not in the list', async () => {
    const { onSave, save } = renderForm({ ...VALID, language: 'zh-Hant' });
    await save();
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith({ ...VALID, language: 'zh-Hant' });
    });
});

it('keeps a license that is none of the common ones', async () => {
    const license = {
        attribution: 'not-required',
        commercialUse: 'not-allowed',
        derivatives: 'allowed',
        copyleft: true,
        publicDomain: false,
    };
    const { onSave, save } = renderForm({ ...VALID, license });
    await save();
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith({ ...VALID, license });
    });
});

it('has the fields of a commentary', async () => {
    const { shortName, ...rest } = { ...VALID, id: 'test-notes' };
    const metadata = { ...rest, licenseNotes: 'From a library' };
    const onSave = vi.fn(() => Promise.resolve());
    render(
        <MetadataForm
            kind="commentary"
            resourceId="test-notes"
            metadata={{ ...metadata, shortName }}
            onSave={onSave}
        />
    );
    expect(screen.queryByLabelText('Short name')).toBeNull();
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith(metadata);
    });
});

it('has the fields of a dataset', async () => {
    const { shortName, ...rest } = { ...VALID, id: 'test-data' };
    const metadata = { ...rest, licenseNotes: 'From a library' };
    const onSave = vi.fn(() => Promise.resolve());
    render(
        <MetadataForm
            kind="dataset"
            resourceId="test-data"
            metadata={{ ...metadata, shortName, licenseNotice: 'x' }}
            onSave={onSave}
        />
    );
    for (const label of ['Short name', 'License', 'Notice (optional)']) {
        expect(screen.queryByLabelText(label, { exact: true })).toBeNull();
    }
    await userEvent.click(screen.getByRole('button', { name: 'Save details' }));
    await waitFor(() => {
        expect(onSave).toHaveBeenCalledWith(metadata);
    });
});
