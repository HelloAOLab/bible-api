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
        <MetadataForm resourceId={ID} metadata={metadata} onSave={onSave} />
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
        const { onSave, save } = renderForm(VALID);
        for (const [path, value] of Object.entries(values)) {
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
