import type { Page } from '@playwright/test';
import {
    bsbFiles,
    chooseApis,
    expect,
    fillInDetails,
    newId,
    signIn,
    test,
} from './fixtures.js';

// Importing and publishing a whole Bible takes a while, much longer on a deployed publisher.
const LONG = { timeout: process.env.PUBLISHER_URL ? 15 * 60_000 : 120_000 };

async function publish(page: Page, button: string) {
    await page.getByRole('button', { name: button }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: button })
        .click();
    await expect(page.getByText(/^Version \d+ is in the API now/)).toBeVisible(
        LONG
    );
}

test('publishes the BSB, goes back a version, and makes a token @deployed', async ({
    page,
    site,
}) => {
    const id = newId();
    await signIn(page, site);

    await test.step('create a translation', async () => {
        await page.getByRole('link', { name: 'Translations' }).click();
        await page.getByRole('link', { name: 'New translation' }).click();
        await page.getByLabel('ID', { exact: true }).fill(id);
        await chooseApis(page);
        await page.getByRole('button', { name: 'Create translation' }).click();
        await expect(
            page.getByRole('heading', { name: `${id}, version 1` })
        ).toBeVisible();
    });

    await test.step('upload the files', async () => {
        await page.getByLabel('Add files').setInputFiles(bsbFiles());
        await expect(page.getByText('66 files were added')).toBeVisible(LONG);
        await fillInDetails(page);
        await page.getByRole('button', { name: 'Save details' }).click();
        await expect(page.getByText('Saved.')).toBeVisible();
        await page.getByRole('button', { name: 'Check the files' }).click();
    });

    await test.step('read the report', async () => {
        await expect(
            page.getByText(/^66 books, 1,189 chapters and 31,\d+ verses/)
        ).toBeVisible(LONG);
        await expect(
            page.getByRole('row', { name: /^Genesis 50 1,533/ })
        ).toBeVisible();
    });

    await test.step('open the preview in Seed Bible', async () => {
        await page.getByRole('link', { name: 'Preview' }).click();
        await expect(
            page
                .frameLocator('iframe[title="The preview in Seed Bible"]')
                .getByText('In the beginning God created')
        ).toBeVisible(LONG);
        await expect(
            page.getByRole('link', { name: 'Open in Seed Bible' })
        ).toHaveAttribute('href', /^https:\/\/seedbible\.org\/\?translation=/);
        await page.getByRole('link', { name: 'Version 1' }).click();
    });

    await test.step('publish it', async () => {
        await page.getByRole('link', { name: 'Publish…' }).click();
        await expect(page.getByText('It isn’t in the API yet')).toBeVisible();
        await publish(page, 'Publish');
        await page.getByRole('link', { name: id, exact: true }).click();
        await expect(
            page.getByLabel('List of books in the Free Use Bible API')
        ).toHaveValue(new RegExp(`^https://.+/api/${id}/books\\.json$`));
    });

    await test.step('publish a second version', async () => {
        await page.getByLabel('What changes?').fill('A test');
        await page.getByRole('button', { name: 'Start a new version' }).click();
        await expect(
            page.getByRole('heading', { name: `${id}, version 2` })
        ).toBeVisible();
        const ruth = bsbFiles().find((f) => f.name.includes('RUT'));
        if (!ruth) {
            throw new Error('There is no Ruth');
        }
        const text = ruth.buffer.toString();
        const changed = text.replace(/(\\v 2 )/, '$1Changed. ');
        await page
            .getByLabel('Add files')
            .setInputFiles({ ...ruth, buffer: Buffer.from(changed) });
        await expect(page.getByText('1 file was added')).toBeVisible(LONG);
        const note = page.getByLabel('What changes?');
        await expect(note).toHaveValue('A test');
        await note.fill('A better test');
        await page.getByRole('button', { name: 'Save note' }).click();
        await expect(page.getByText('The note was saved')).toBeVisible();
        await page.reload();
        await expect(note).toHaveValue('A better test');
        // It's also saved without the button.
        await note.fill('The best test');
        await page.getByRole('button', { name: 'Check the files' }).click();
        await page.getByRole('link', { name: 'Changes' }).click(LONG);
        await expect(page.getByText('The best test')).toBeVisible();
        await expect(
            page.getByText('1 book; 1 chapter changed; 1 verse changed.')
        ).toBeVisible();
        await expect(page.getByText('Verse 2, changed')).toBeVisible();
        await expect(page.locator('ins')).toContainText('Changed. ');
        await expect(page.locator('del')).toHaveCount(0);
        await page.getByRole('link', { name: 'Version 2' }).click();
        await expect(page.getByText('The best test')).toBeVisible();
        await page.getByRole('link', { name: 'Publish…' }).click();
        await expect(page.getByText('The best test')).toBeVisible();
        await expect(page.getByText('1 verse changed.')).toBeVisible();
        await publish(page, 'Publish');
    });

    await test.step('go back to the first version', async () => {
        await page.getByRole('link', { name: id, exact: true }).click();
        await page.getByRole('link', { name: 'Go back to version 1' }).click();
        await publish(page, 'Go back to this version');
        await page.getByRole('link', { name: id, exact: true }).click();
        await expect(
            page.getByRole('row', { name: /^Version 1 In the API now/ })
        ).toBeVisible();
    });

    await test.step('create and revoke a token', async () => {
        await page.getByRole('link', { name: 'Account' }).click();
        await page.getByLabel('Name', { exact: true }).fill(id);
        await page.getByRole('button', { name: 'Create token' }).click();
        const secret = await page.getByLabel(`Token “${id}”`).inputValue();
        const me = () =>
            page.request.get('/v1/me', {
                headers: { Authorization: `Bearer ${secret}` },
            });
        expect((await me()).status()).toBe(200);
        await page.getByRole('button', { name: `Revoke ${id}` }).click();
        await page
            .getByRole('alertdialog')
            .getByRole('button', { name: 'Revoke' })
            .click();
        // What is behind a dialog counts as hidden too.
        await expect(page.getByRole('alertdialog')).toBeHidden();
        await expect(
            page.getByRole('button', { name: `Revoke ${id}` })
        ).toBeHidden();
        expect((await me()).status()).toBe(401);
    });

    await test.step('delete the translation', async () => {
        await page.goto(`/resources/translation/${id}/settings`);
        await page.getByRole('button', { name: 'Delete' }).click();
        await page
            .getByRole('alertdialog')
            .getByRole('button', { name: 'Delete' })
            .click();
        await expect(page.getByText('Done.')).toBeVisible(LONG);
    });
});
