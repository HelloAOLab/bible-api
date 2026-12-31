import type { Page } from '@playwright/test';
import { zip } from './local-site.js';
import {
    book,
    chooseApis,
    checkAccessibility,
    createAdmin,
    createGroup,
    expect,
    file,
    fillInDetails,
    newId,
    signIn,
    test,
} from './fixtures.js';

/** Starts a new translation, and stops at the page where files are uploaded. */
async function createTranslation(
    page: Page,
    id: string,
    group: string,
    api?: string
) {
    await page.goto('/resources/new');
    await page.getByLabel('ID', { exact: true }).fill(id);
    await page.getByLabel('Group').selectOption(group);
    await chooseApis(page, api);
    await page.getByRole('button', { name: 'Create translation' }).click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 1` })
    ).toBeVisible();
}

async function checkFiles(page: Page) {
    // Nothing can be checked while files are still being uploaded.
    await expect(page.getByRole('progressbar')).toHaveCount(0);
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(page.getByRole('heading', { name: 'Report' })).toBeVisible({
        timeout: 30_000,
    });
}

async function submitBook(page: Page) {
    await page
        .getByLabel('Add files')
        .setInputFiles(book('GEN', ['In the beginning', 'And the earth']));
    await fillInDetails(page);
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await checkFiles(page);
}

test('every screen can be used by people with disabilities', async ({
    page,
    local,
}) => {
    const admin = await createAdmin(local, `admin-${newId()}@example.org`);
    const name = `Screens ${newId()}`.replace('_', ' ');
    const groupId = await createGroup(local, name, admin);
    const id = newId();

    /** Goes to a screen, and checks it as it is on a phone and on a computer. */
    const check = async (path: string, heading: string | RegExp) => {
        await page.goto(path);
        await expect(
            page.getByRole('heading', { name: heading, level: 1 })
        ).toBeVisible();
        await checkScreen();
    };
    const checkScreen = async () => {
        await expect(page.getByText('Loading…')).toHaveCount(0);
        await checkAccessibility(page);
        await page.setViewportSize({ width: 360, height: 740 });
        const overflow = await page.evaluate(
            () =>
                document.documentElement.scrollWidth -
                document.documentElement.clientWidth
        );
        expect(overflow, `${page.url()} is too wide for a phone`).toBe(0);
        await page.setViewportSize({ width: 1280, height: 720 });
    };

    await check('/sign-in', 'Sign in');
    await check('/sign-in?mode=sign-up', 'Create an account');
    await check('/sign-in?mode=link', 'Sign in with a link');
    await check('/sign-in?mode=reset', 'Set a new password');
    await signIn(page, admin);
    await check('/', 'Groups');
    await check('/groups/new', 'New group');
    await check(`/groups/${groupId}`, name);
    await check(`/groups/${groupId}/members`, name);
    await check(`/groups/${groupId}/settings`, name);
    await check(`/groups/${groupId}/audit`, name);
    await check('/resources', 'Translations');
    await check('/resources/new', 'New translation');
    await check('/account/password', 'Set a new password');
    await check('/admins', 'Admins');
    await check('/audit', 'Activity');
    await check('/invites/unknown', 'You’re invited to a group');
    await check('/nothing', 'There is no such page');

    await page.goto('/account');
    await page.getByLabel('Name', { exact: true }).fill('Script');
    await page.getByRole('button', { name: 'Create token' }).click();
    await expect(page.getByLabel('Token “Script”')).toBeVisible();
    await checkScreen();

    // A form with mistakes, then a revision in each of its states.
    await createTranslation(page, id, name);
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByLabel('Name', { exact: true })).toBeFocused();
    await checkScreen();
    await submitBook(page);
    await checkScreen();
    const revision = new URL(page.url()).pathname;
    await check(`${revision}/preview`, `Preview of ${id}, version 1`);
    await check(`${revision}/changes`, `Changes in ${id}, version 1`);
    await check(`${revision}/publish`, `Publish version 1 of ${id}`);
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(page.getByRole('alertdialog')).toBeVisible();
    await checkScreen();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    await checkScreen();
    await check('/approvals', 'Approvals');
    await check('/proposals', 'Proposals');
    await check('/updates', 'Updates');
    await check('/updates/available', 'Updates');
    await check('/updates/settings', 'Updates');
    await check(`/resources/translation/${id}`, id);
    await check(`/resources/translation/${id}/settings`, `Settings of ${id}`);
    await check(
        `/resources/translation/${id}/sources/1`,
        `Files of ${id}, version 1`
    );
});

test('a translation can be published with only the keyboard', async ({
    page,
    local,
}) => {
    const member = await local.signUp(`keys-${newId()}@example.org`);
    const name = `Keys ${newId()}`.replace('_', ' ');
    await createGroup(local, name, member);
    const id = newId();

    /** Presses Tab until something with this name has the focus. */
    const tabTo = async (
        role: 'link' | 'button' | 'textbox' | 'combobox' | 'checkbox',
        name: string
    ) => {
        const target = page.getByRole(role, { name, exact: true });
        await expect(target.first()).toBeVisible({ timeout: 30_000 });
        for (let i = 0; i < 80; i += 1) {
            await page.keyboard.press('Tab');
            const hasFocus = await target.evaluateAll((elements) =>
                elements.some((e) => e === document.activeElement)
            );
            if (hasFocus) {
                return;
            }
        }
        throw new Error(`Tab doesn't lead to the ${role} "${name}"`);
    };
    const press = async (role: 'link' | 'button', name: string) => {
        await tabTo(role, name);
        await page.keyboard.press('Enter');
    };
    const type = async (label: string, text: string) => {
        await tabTo('textbox', label);
        await page.keyboard.type(text);
    };

    await page.goto('/');
    await type('Email address', member.email);
    await type('Password', member.password);
    await page.keyboard.press('Enter');
    await press('link', name);
    await press('link', 'New translation');
    await type('ID', id);
    await tabTo('checkbox', 'Free Use Bible API');
    await page.keyboard.press('Space');
    await page.keyboard.press('Enter');
    // Enter doesn't send a form from a checkbox.
    await press('button', 'Create translation');

    // The input opens the file chooser of the system, which can't be used from here.
    await expect(page.getByLabel('Add files')).toBeVisible();
    const chooser = page.waitForEvent('filechooser');
    await page.getByLabel('Add files').focus();
    await page.keyboard.press('Enter');
    await (await chooser).setFiles(book('GEN', ['In the beginning']));
    await expect(page.getByText('1 file was added')).toBeVisible();

    await type('Name', 'Test');
    await type('Name in English', 'Test');
    await type('Short name', 'TST');
    await tabTo('combobox', 'Language');
    await page.keyboard.type('eng');
    await expect(
        page.getByRole('option', { name: 'English eng', exact: true })
    ).toHaveAttribute('data-highlighted');
    // While the list is open, the rest is hidden from screen readers. Leaving the list closes it.
    await checkAccessibility(page, '[data-slot=combobox-content]');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('combobox', { name: 'Language' })).toHaveValue(
        'English (eng)'
    );
    await type('Website', 'https://example.org');
    await type('Address of the license', 'https://example.org/license');
    await page.keyboard.press('Enter');
    await expect(page.getByText('Saved.')).toBeVisible();
    await press('button', 'Check the files');
    await press('link', 'Publish…');
    await expect(
        page.getByRole('heading', { name: `Publish version 1 of ${id}` })
    ).toBeFocused();
    await press('button', 'Publish');
    await press('button', 'Publish');
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    expect(local.published.has(`/api/${id}/books.json`)).toBe(true);
});

test('someone who is invited signs up and joins the group', async ({
    page,
    browser,
    site,
    local,
}) => {
    const email = `boaz-${newId()}@example.org`;
    await signIn(page, site);
    await page.getByRole('link', { name: 'Bethlehem Bibles' }).click();
    await page.getByRole('link', { name: 'Members' }).click();
    await page.getByLabel('Email address').fill(email);
    await page.getByRole('button', { name: 'Invite', exact: true }).click();
    await expect(page.getByText(`We sent an email to ${email}`)).toBeVisible();
    const invite = await page.getByLabel('Invite link').inputValue();
    expect(local.emails.find((e) => e.to === email)?.text).toContain(invite);

    const context = await browser.newContext({ baseURL: site.url });
    const other = await context.newPage();
    await local.connect(other);
    await other.goto(local.localUrl(invite));
    await other.getByRole('link', { name: 'Create an account' }).click();
    await other.getByLabel('Email address').fill(email);
    await other.getByLabel('Password').fill('short');
    await other.getByRole('button', { name: 'Create account' }).click();
    await expect(other.getByText('Use at least 8 characters')).toBeVisible();
    await other.getByLabel('Password').fill('a longer one');
    await other.getByRole('button', { name: 'Create account' }).click();
    await expect(other.getByText(`We sent a link to ${email}`)).toBeVisible();
    await other.goto(local.confirmations.get(email) ?? '');
    await other.getByRole('button', { name: 'Join the group' }).click();
    await expect(
        other.getByRole('heading', { name: 'Bethlehem Bibles' })
    ).toBeVisible();
    await context.close();
});

test('an admin approves a new translation, and revokes it later', async ({
    page,
    local,
}) => {
    const admin = await createAdmin(local, `admin-${newId()}@example.org`);
    const name = `Approval ${newId()}`.replace('_', ' ');
    const member = await local.signUp(`member-${newId()}@example.org`);
    await createGroup(local, name, member, { requiresApproval: true });
    const id = newId();
    await signIn(page, member);
    await createTranslation(page, id, name);
    await page.getByLabel('What changes?').fill('Our first book');
    await submitBook(page);
    await page.getByRole('link', { name: 'Publish…' }).click();
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(
        page.getByText(`An admin has to approve ${id} first`)
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await signIn(page, admin);
    await page.getByText(/waiting for approval/).click();
    await expect(page.getByRole('row', { name: id })).toContainText(
        'Our first book'
    );
    await page.getByRole('button', { name: `Approve ${id}` }).click();
    await page.getByRole('button', { name: 'Approve and publish' }).click();
    await expect(page.getByRole('row', { name: id })).toBeHidden();
    await page.goto(`/resources/translation/${id}`);
    await expect(page.getByText('In the API now')).toBeVisible({
        timeout: 60_000,
    });
    await expect(
        page.getByLabel('List of books in the Free Use Bible API')
    ).toHaveValue(`https://api.test/api/${id}/books.json`);

    await page.goto('/approvals');
    await page.getByRole('link', { name: 'Approved' }).click();
    await page
        .getByRole('button', { name: `Revoke approval of ${id}` })
        .click();
    await page.getByLabel('Reason').fill('The license has changed');
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'Revoke', exact: true }).click();
    await expect(page.getByRole('link', { name: 'Revoked' })).toHaveAttribute(
        'data-status',
        'active'
    );
    await expect(page.getByRole('row', { name: id })).toContainText(
        'The license has changed'
    );
    await page.goto(`/resources/translation/${id}`);
    await expect(
        page.getByText(`https://api.test/api/${id}/books.json`)
    ).toBeVisible({ timeout: 60_000 });
});

test('a translation is added from eBible, and kept up to date', async ({
    page,
    local,
}) => {
    const admin = await createAdmin(local, `admin-${newId()}@example.org`);
    const group = `Updates ${newId()}`.replace('_', ' ');
    await createGroup(local, group, admin);
    const id = newId();
    const code = id.slice(4);
    const ebible = 'https://ebible.org/Scriptures';
    const putAtEBible = async (version: number, chapters: string[]) => {
        local.websites.set(
            `${ebible}/translations.csv`,
            `languageCode,translationId,title,shortTitle,Redistributable,Copyright,FCBHID,textDirection,UpdateDate\neng,${code},At eBible,At eBible,True,public domain,XXX${code},ltr,${version}`
        );
        local.websites.set(`${ebible}/details.php?id=${code}`, '<p>');
        local.websites.set(
            `${ebible}/${code}_usfm.zip`,
            await zip(
                'GEN.usfm',
                `\\id GEN\n\\h Genesis\n${chapters.map((text, i) => `\\c ${i + 1}\n\\p\n\\v 1 ${text}\n`).join('')}`
            )
        );
    };
    /** Updates are settled every few minutes, which would take too long here. */
    const expectSoon = async (text: string | RegExp) => {
        await expect(async () => {
            await local.runSchedule('*/5 * * * *');
            await page.reload();
            await expect(page.getByText(text).first()).toBeVisible({
                timeout: 1500,
            });
        }).toPass({ timeout: 60_000 });
    };

    await putAtEBible(1, ['In the beginning', 'Thus the heavens']);
    await signIn(page, admin);
    await page.goto('/updates/settings');
    await page.getByRole('button', { name: 'Check everything' }).click();
    await expect(page.getByText('It has started.')).toBeVisible();
    await page.getByRole('link', { name: 'Not here yet' }).click();
    await expectSoon('At eBible');
    await checkAccessibility(page);
    await page.getByRole('link', { name: `Add ${id}` }).click();
    await expect(page.getByLabel('ID', { exact: true })).toHaveValue(id);
    await page.getByLabel('Group').selectOption(group);
    await chooseApis(page);
    await page.getByRole('button', { name: 'Create translation' }).click();
    await expect(
        page.getByRole('heading', { name: id, level: 1 })
    ).toBeVisible();
    await expectSoon('Up to date');
    await page.getByRole('link', { name: 'Publish version 1' }).click();
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });

    // A chapter is gone, so it waits even though small updates don't have to.
    await page.goto(`/resources/translation/${id}`);
    await page
        .getByLabel('When it changes there')
        .selectOption('Publish small updates automatically');
    await page.getByRole('button', { name: 'Save' }).click();
    await putAtEBible(2, ['At first']);
    await page.getByRole('button', { name: 'Check now' }).click();
    await expectSoon('An update is waiting');
    await expect(page.getByText(/many verses are missing/)).toBeVisible();
    await checkAccessibility(page);
    await page.getByRole('link', { name: 'Updates', exact: true }).click();
    await expect(page.getByRole('row', { name: id })).toContainText(
        'many verses are missing'
    );
    await checkAccessibility(page);
    await page.getByRole('link', { name: `Changes of ${id}` }).click();
    await expect(page.locator('ins')).toContainText('At first');

    await page.goto(`/resources/translation/${id}`);
    await page.getByRole('button', { name: 'Skip this update' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Skip this update' })
        .click();
    await expect(page.getByText('Up to date')).toBeVisible();

    await putAtEBible(3, ['At first', 'Thus the heavens']);
    await page.getByRole('button', { name: 'Check now' }).click();
    await expect
        .poll(
            async () => {
                await local.runSchedule('*/5 * * * *');
                return local.published.get(`/api/${id}/GEN/1.json`)?.text;
            },
            { timeout: 60_000 }
        )
        .toContain('At first');
    // The files are there before the update is over, and it can't be disconnected until then.
    await expectSoon('Up to date');

    // The source can have the translation with another ID.
    await page.getByRole('button', { name: 'Disconnect' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Disconnect' })
        .click();
    await page
        .getByLabel('Name, ID or language at the source')
        .fill('nothing like this');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByText('No source has')).toBeVisible();
    await page
        .getByLabel('Name, ID or language at the source')
        .fill('At eBible');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page.getByLabel('Source', { exact: true })).toContainText(
        `eBible.org: At eBible (${code})`
    );
    await checkAccessibility(page);
    await page
        .getByLabel('Source', { exact: true })
        .selectOption(`eBible.org: At eBible (${code})`);
    await page
        .getByLabel('When it changes there')
        .selectOption('Publish small updates automatically');
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expectSoon('Up to date');

    // All of the group at once.
    await page.goto('/updates/settings');
    const whole = page.getByRole('form', { name: 'Change a whole group' });
    await whole.getByLabel('Group').selectOption(group);
    await whole
        .getByLabel('When something changes')
        .selectOption('Don’t look for updates');
    await whole.getByRole('button', { name: 'Change them' }).click();
    await expect(page.getByText('1 translation changed.')).toBeVisible();
});

test('a private translation stays private until an admin agrees', async ({
    page,
    local,
}) => {
    const owner = await local.signUp(`private-${newId()}@example.org`);
    const name = `Private ${newId()}`.replace('_', ' ');
    await createGroup(local, name, owner);
    const id = newId();
    const books = `/api/${id}/books.json`;
    await signIn(page, owner);

    await page.goto('/resources/new');
    await page.getByLabel('ID', { exact: true }).fill(id);
    await page.getByRole('button', { name: 'Create translation' }).click();
    await expect(page.getByText('Choose at least one')).toBeVisible();
    const free = page.getByRole('checkbox', { name: 'Free Use Bible API' });
    const only = page.getByRole('checkbox', { name: 'Private API' });
    await free.check();
    await expect(only).toBeChecked();
    await only.uncheck();
    await expect(free).not.toBeChecked();
    await checkAccessibility(page);

    await createTranslation(page, id, name, 'Private API');
    await submitBook(page);
    await page.getByRole('link', { name: 'Preview' }).click();
    await expect(page.getByText('That isn’t possible for')).toBeVisible();
    await page.getByRole('link', { name: 'Version 1' }).click();
    await page.getByRole('link', { name: 'Publish…' }).click();
    await page.getByRole('button', { name: 'Publish' }).click();
    await expect(
        page.getByText('It is published to the private API.')
    ).toBeVisible();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    expect(local.privatelyPublished.has(books)).toBe(true);
    expect(local.published.has(books)).toBe(false);

    await page.goto(`/resources/translation/${id}`);
    await expect(page.getByText('Only for the private API')).toBeVisible();
    await expect(
        page.getByLabel('List of books in the private API')
    ).toHaveValue(`https://private.test${books}`);
    await page.getByRole('link', { name: 'Settings' }).click();
    await expect(page.getByLabel('Everyone can download')).toBeHidden();
    await free.check();
    await page.getByRole('button', { name: 'Change the APIs' }).click();
    await page.getByRole('button', { name: 'Change them' }).click();
    await expect(
        page.getByText('An admin has to approve this first.')
    ).toBeVisible();
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'Sign out' }).click();

    await signIn(
        page,
        await createAdmin(local, `admin-${newId()}@example.org`)
    );
    await page.goto('/approvals');
    await page.getByRole('button', { name: `Approve ${id}` }).click();
    await expect(page.getByText('where everyone can read it')).toBeVisible();
    await page.getByRole('button', { name: 'Approve and publish' }).click();
    await expect
        .poll(() => local.published.has(books), { timeout: 60_000 })
        .toBe(true);
    await page.goto(`/resources/translation/${id}`);
    await expect(
        page.getByLabel('List of books in the Free Use Bible API')
    ).toHaveValue(`https://api.test${books}`, { timeout: 60_000 });

    // An admin takes it out of the private one, which only they can do.
    await page.getByRole('link', { name: 'Settings' }).click();
    await only.uncheck();
    await expect(free).toBeChecked();
    await page.getByRole('button', { name: 'Change the APIs' }).click();
    await page.getByRole('button', { name: 'Change them' }).click();
    await expect(page.getByText('Done.')).toBeVisible({ timeout: 60_000 });
    expect(local.privatelyPublished.has(books)).toBe(false);
    expect(local.published.has(books)).toBe(true);
});

test('mistakes are explained, and can be fixed in a new version', async ({
    page,
    site,
}) => {
    const id = newId();
    await signIn(page, site);
    await createTranslation(page, id, 'Bethlehem Bibles');
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(
        page.getByText('Fill in and save the details first.')
    ).toBeVisible();
    // The file has a different ID, which the form replaces.
    await page
        .getByLabel('Add files')
        .setInputFiles([
            file('metadata.json', '{"id": "eng_other", "name": "Old name"}'),
            file('01.sfm', '\\id XXX\n\\c 1\n\\p\n\\v 1 Text\n'),
        ]);
    await expect(page.getByRole('row', { name: /01\.usfm/ })).toBeVisible();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
        'Old name'
    );
    await page.getByRole('combobox', { name: 'Language' }).fill('arab');
    await expect(page.getByRole('option', { name: /arb/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await fillInDetails(page);
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(page.getByText('Save the details first.')).toBeVisible();
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await checkFiles(page);
    await expect(page.getByText('to fix before it can be')).toBeVisible();
    await expect(page.getByText('XXX')).toBeVisible();

    await page.getByRole('button', { name: 'Fix it in a new version' }).click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 2` })
    ).toBeVisible();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue(
        'Berean Standard Bible'
    );
    await page.getByRole('button', { name: 'Remove 01.usfm' }).click();
    await expect(page.getByRole('row', { name: /01\.usfm/ })).toBeHidden();

    // Nothing can be checked while a file is still being uploaded.
    let finishUpload = () => {};
    const isFinishing = new Promise<void>((resolve) => {
        finishUpload = resolve;
    });
    await page.route('**/upload-urls', async (route) => {
        await isFinishing;
        await route.continue();
    });
    await page.getByLabel('Add files').setInputFiles(book('GEN', ['Text']));
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(
        page.getByText('Wait until the files have been added.')
    ).toBeVisible();
    finishUpload();
    await expect(page.getByRole('row', { name: /GEN\.usfm/ })).toBeVisible();
    await expect(page.getByText('1 file was added')).toBeVisible();
    await expect(
        page.getByText('Wait until the files have been added.')
    ).toBeHidden();
    await checkFiles(page);
    await expect(
        page.getByText('1 book, 1 chapter and 1 verse are ready.')
    ).toBeVisible();
});

test('the changes of a version show what is different', async ({
    page,
    site,
}) => {
    const id = newId();
    const genesis = (text: string) =>
        file('GEN.usfm', `\\id GEN\n\\h Genesis\n${text}`);
    await signIn(page, site);
    await createTranslation(page, id, 'Bethlehem Bibles');
    await page
        .getByLabel('Add files')
        .setInputFiles([
            genesis(
                '\\c 1\n\\s The Creation\n\\p\n\\v 1 In the beginning God made\\f + \\ft Or formed\\f* the earth\n\\v 2 And it was empty\n\\v 3 Let there be light\n\\c 2\n\\p\n\\v 1 Thus\n\\c 3\n\\p\n\\v 1 Now\n'
            ),
            book('EXO', ['These are the names']),
        ]);
    await fillInDetails(page);
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(page.getByText('There is no earlier version')).toBeVisible();
    await page.getByRole('link', { name: 'Version 1' }).click();

    await page
        .getByRole('button', { name: 'New version from this one' })
        .click();
    await page.getByRole('button', { name: 'Remove EXO.usfm' }).click();
    await page
        .getByLabel('Add files')
        .setInputFiles([
            genesis(
                '\\c 1\n\\s The Beginning\n\\p\n\\v 1 In the beginning God created\\f + \\ft Or shaped\\f* the earth\n\\v 2 And it was empty\n\\q1\n\\v 3 Let there be light\n\\v 4 It was good\n\\c 2\n\\p\n\\v 1 Thus\n\\c 4\n\\p\n\\v 1 Adam\n'
            ),
            book('LEV', ['And he called']),
        ]);
    await page.getByLabel('Name', { exact: true }).fill('New name');
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(page.getByRole('row', { name: /^name/ })).toContainText(
        'New name'
    );
    for (const text of [/^New Name of LEV/, /^Removed Name of EXO/]) {
        await expect(page.getByText(text)).toBeVisible();
    }
    await page.getByText(/^Changed Genesis/).click();
    for (const text of [
        'Heading at verse 1, changed',
        /^Verse 1, changed/,
        'Footnote of verse 1, changed',
        'Formatting of verse 3, changed',
        'Verse 4, new',
        /^New Genesis 4/,
        /^Removed Genesis 3/,
    ]) {
        await expect(page.getByText(text)).toBeVisible();
    }
    await expect(page.locator('ins')).toHaveText([
        /Beginning/,
        /created/,
        /shaped/,
        /It was good/,
    ]);
    await checkAccessibility(page);
});

test('anybody can propose audio, and the group decides', async ({
    page,
    browser,
    local,
    site,
}) => {
    const id = newId();
    await signIn(page, site);
    await createTranslation(page, id, 'Bethlehem Bibles');
    await submitBook(page);
    await page.goto(`${new URL(page.url()).pathname}/publish`);
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });

    const boaz = await local.signUp(`boaz-${id}@example.org`);
    const context = await browser.newContext({ baseURL: site.url });
    const other = await context.newPage();
    await local.connect(other);
    await signIn(other, boaz);
    await other.goto(`/resources/translation/${id}`);
    await other.getByRole('button', { name: 'Choose the files' }).click();
    await expect(other.getByLabel('About the recording')).toBeFocused();
    await other
        .getByLabel('About the recording')
        .fill('Read by Boaz, free for everybody');
    await checkAccessibility(other);
    await other.getByRole('button', { name: 'Choose the files' }).click();
    await expect(other.getByText('Add files first.')).toBeVisible();
    await other.getByLabel('Reader', { exact: true }).fill('boaz');
    await other.getByLabel('Recordings and timings').setInputFiles([
        {
            name: 'Genesis 1.mp3',
            mimeType: 'audio/mpeg',
            buffer: Buffer.from(`ID3 ${id}`),
        },
        file(
            'timings.json',
            '[{"bookId":"GEN","chapterNumber":1,"verses":[0.5,2]}]'
        ),
    ]);
    await other.getByRole('button', { name: 'Add 2 audio files' }).click();
    await expect(other.getByRole('row', { name: /^boaz 1 1/ })).toBeVisible();
    await checkAccessibility(other);
    await other.getByRole('button', { name: 'Send to the group' }).click();
    await expect(other.getByText('Waiting for the group')).toBeVisible();
    await other.goto('/proposals?show=own');
    await expect(other.getByRole('link', { name: id })).toBeVisible();

    await page.goto(`/resources/translation/${id}`);
    await page.getByRole('link', { name: 'Listen and decide' }).click();
    await expect(
        page.getByText('Read by Boaz, free for everybody')
    ).toBeVisible();
    await expect(page.getByText(`boaz-${id}@example.org`)).toBeVisible();
    await page.getByRole('button', { name: 'Listen to GEN 1' }).click();
    await expect(page.getByLabel('GEN 1')).toHaveAttribute('src', /^blob:/);
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'Accept' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Accept' })
        .click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 2` })
    ).toBeVisible();
    await expect(
        page
            .getByRole('table', { name: 'Audio' })
            .getByRole('row', { name: 'boaz 1 1' })
    ).toBeVisible({ timeout: 30_000 });

    await other.goto('/proposals?show=own');
    await other.getByRole('link', { name: id }).click();
    await expect(
        other.getByText('It was added to a new version.')
    ).toBeVisible();
    await context.close();
});

test('audio is added for a reader, and stays in new versions', async ({
    page,
    site,
}) => {
    const id = newId();
    const mp3 = (name: string) => ({
        name,
        mimeType: 'audio/mpeg',
        buffer: Buffer.from(`ID3 ${id} ${name}`),
    });
    await signIn(page, site);
    await createTranslation(page, id, 'Bethlehem Bibles');
    await page
        .getByLabel('Add files')
        .setInputFiles([book('GEN', ['Text']), book('1JN', ['Text'])]);
    await fillInDetails(page);
    await page.getByRole('button', { name: 'Save details' }).click();
    await expect(page.getByText('Saved.')).toBeVisible();

    const audio = page.getByLabel('Recordings and timings');
    const chosen = [
        mp3('BSB_01_Gen_001_H.mp3'),
        mp3('1 John 1.mp3'),
        mp3('Introduction.mp3'),
        file('GEN 1.json', '{"verses":[0.5]}'),
    ];
    await audio.setInputFiles(chosen);
    await expect(page.getByText('Say who the reader is first')).toBeVisible();
    await page.getByLabel('Reader', { exact: true }).fill('ann');
    await audio.setInputFiles(chosen);
    await expect(
        page.getByRole('row', { name: /BSB_01.*GEN 1, recording of ann/ })
    ).toBeVisible();
    await expect(page.getByText(/1 file will be left out/)).toContainText(
        'Introduction.mp3'
    );
    await checkAccessibility(page);
    await page.getByRole('button', { name: 'Add 3 audio files' }).click();
    await expect(page.getByText('3 audio files were added.')).toBeVisible();
    // What was saved is still there, after everything was loaded again.
    await expect(page.getByLabel('Name', { exact: true })).not.toHaveValue('');
    await expect(page.getByRole('row', { name: /^ann 2 1/ })).toBeVisible();

    await checkFiles(page);
    await expect(
        page
            .getByRole('table', { name: 'Audio' })
            .getByRole('row', { name: 'ann 2 1' })
    ).toBeVisible();

    await page
        .getByRole('button', { name: 'New version from this one' })
        .click();
    await expect(page.getByRole('row', { name: /^ann 2 1/ })).toBeVisible();
    await page.getByLabel('Reader', { exact: true }).fill('ann');
    await audio.setInputFiles({ ...mp3('GEN 1.mp3') });
    await page.getByRole('button', { name: 'Add 1 audio file' }).click();
    await expect(page.getByText('1 audio file was added.')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(page.getByText('Audio, changed')).toBeVisible();
    await expect(
        page.getByText('The recording or its timings are different.')
    ).toBeVisible();
    await page.getByRole('link', { name: 'Version 2' }).click();

    await page
        .getByRole('button', { name: 'New version from this one' })
        .click();
    await page.getByRole('button', { name: 'Remove ann' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Remove ann' })
        .click();
    await expect(page.getByRole('row', { name: /^ann/ })).toBeHidden();
    await expect(page.getByRole('row', { name: /GEN\.usfm/ })).toBeVisible();
});

test('links only lead to pages of the dashboard after signing in', async ({
    page,
    site,
}) => {
    for (const bad of ['//example.org', '/\\example.org', 'https://a.org']) {
        await page.goto(`/sign-in?redirect=${encodeURIComponent(bad)}`);
        await expect(page).not.toHaveURL(/redirect/);
    }
    await page.goto('/account');
    await expect(page).toHaveURL(/sign-in/);
    await page.getByLabel('Email address').fill(site.email);
    await page.getByLabel('Password').fill('wrong');
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
        page.getByText('The email address or the password is wrong.')
    ).toBeVisible();
    await page.getByLabel('Password').fill(site.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(
        page.getByRole('heading', { name: 'Account', exact: true })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('the texts of an author are published, with their audio', async ({
    page,
    browser,
    local,
    site,
}) => {
    const id = newId().replace('eng_', 'ann-');
    const mp3 = (name: string) => ({
        name,
        mimeType: 'audio/mpeg',
        buffer: Buffer.from(`ID3 ${id} ${name}`),
    });
    await signIn(page, site);
    await page.goto('/resources');
    await page.getByRole('link', { name: 'New author' }).click();
    await page.getByLabel('ID', { exact: true }).fill(id);
    await page.getByLabel('Group').selectOption('Bethlehem Bibles');
    await chooseApis(page);
    await page.getByRole('button', { name: 'Create author' }).click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 1` })
    ).toBeVisible();

    const author = page.getByRole('form', { name: 'Details of the author' });
    await author.getByRole('button', { name: 'Save details' }).click();
    await expect(author.getByLabel('Name', { exact: true })).toBeFocused();
    await author.getByLabel('Name', { exact: true }).fill('Ann of Bethlehem');
    await author.getByRole('button', { name: 'Save details' }).click();
    await expect(author.getByText('Saved.')).toBeVisible();

    await page.getByLabel('ID of a new text').fill('On prayer');
    await page.getByRole('button', { name: 'Add text' }).click();
    await expect(page.getByText('Use small letters')).toBeVisible();
    await page.getByLabel('ID of a new text').fill('on-prayer');
    await page.getByRole('button', { name: 'Add text' }).click();
    await page
        .getByLabel('Parts of on-prayer')
        .setInputFiles([
            file('1.txt', 'Pray always.\n\nNever give up.'),
            file('2.txt', 'Give thanks.'),
        ]);
    await expect(page.getByText('2 parts were added.')).toBeVisible();
    await expect(page.getByText('It has parts 1–2 now.')).toBeVisible();
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(
        page.getByText('Fill in and save the details of on-prayer first.')
    ).toBeVisible();
    const text = page.getByRole('form', { name: 'Details of on-prayer' });
    await text.getByLabel('Title').fill('On prayer');
    await text.getByRole('combobox', { name: 'Language' }).fill('english');
    await page
        .getByRole('option', { name: 'English eng', exact: true })
        .click();
    await text
        .getByLabel('Address of the license')
        .fill('https://example.org/license');
    // Everything is loaded again now, but what wasn't saved is still there.
    await page
        .getByLabel('Parts of on-prayer')
        .setInputFiles(file('1.txt', 'Pray always.\n\nNever give up.'));
    await expect(page.getByText('1 part was added.')).toBeVisible();
    await expect(text.getByLabel('Title')).toHaveValue('On prayer');
    await page.getByRole('button', { name: 'Check the files' }).click();
    await expect(page.getByText('details first.')).toBeVisible();
    await text.getByRole('button', { name: 'Save details' }).click();
    await expect(text.getByText('Saved.')).toBeVisible();

    // The only text doesn't have to be chosen.
    await expect(page.getByLabel('Text of the audio')).toHaveValue('on-prayer');
    await page.getByLabel('Name of the audio').fill('original');
    await page
        .getByLabel('Recordings and timings')
        .setInputFiles([mp3('Part 1.mp3'), mp3('Part 2.mp3')]);
    await page.getByRole('button', { name: 'Add 2 audio files' }).click();
    await expect(
        page.getByRole('row', { name: /^on-prayer, original 2 0/ })
    ).toBeVisible();
    await checkAccessibility(page);
    await checkFiles(page);
    await expect(
        page.getByText('1 text, 2 parts and 3 paragraphs are ready.')
    ).toBeVisible();

    await page.getByRole('link', { name: 'Preview' }).click();
    await expect(page.getByText('Never give up.')).toBeVisible();
    await page.getByRole('button', { name: 'Listen to original' }).click();
    await expect(page.getByLabel('original')).toHaveAttribute('src', /^blob:/);
    await page.getByRole('button', { name: 'Next part' }).click();
    await expect(page.getByText('Give thanks.')).toBeVisible();
    await expect(page.getByLabel('List of texts')).toHaveValue(
        new RegExp(`/api/t/${id}/texts\\.json$`)
    );
    await checkAccessibility(page);
    await page.getByRole('link', { name: 'Version 1' }).click();
    await page.getByRole('link', { name: 'Publish…' }).click();
    await expect(page.getByText('3 paragraphs are added.')).toBeVisible();
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    expect(local.published.has(`/api/t/${id}/on-prayer/2.json`)).toBe(true);

    // A folder replaces the files that have the same names.
    await page.goto(`/resources/author/${id}`);
    await expect(
        page.getByLabel('List of texts in the Free Use Bible API')
    ).toHaveValue(`https://api.test/api/t/${id}/texts.json`);
    await page.getByRole('button', { name: 'Start a new version' }).click();
    await page.getByLabel('Add a zip').setInputFiles({
        name: 'ann.zip',
        mimeType: 'application/zip',
        buffer: Buffer.from(
            await zip('ann/on-prayer/2.txt', 'Give thanks to God.')
        ),
    });
    await expect(page.getByText('1 file was added.')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(
        page.getByText('1 text; 1 part changed; 1 paragraph changed.')
    ).toBeVisible();
    await expect(page.getByText('Paragraph 1, changed')).toBeVisible();
    await checkAccessibility(page);

    // Somebody else reads it.
    const context = await browser.newContext({ baseURL: site.url });
    const other = await context.newPage();
    await local.connect(other);
    await signIn(other, await local.signUp(`reader-${id}@example.org`));
    await other.goto(`/resources/author/${id}`);
    await other.getByLabel('About the recording').fill('Read by Ruth, free');
    await other.getByRole('button', { name: 'Choose the files' }).click();
    await other.getByLabel('Text of the audio').fill('on-prayer');
    await other.getByLabel('Name of the audio').fill('ruth');
    await other
        .getByLabel('Recordings and timings')
        .setInputFiles(mp3('1.mp3'));
    await other.getByRole('button', { name: 'Add 1 audio file' }).click();
    await other.getByRole('button', { name: 'Send to the group' }).click();
    await expect(other.getByText('Waiting for the group')).toBeVisible();
    await context.close();
    await page.goto(`/resources/author/${id}`);
    await page.getByRole('link', { name: 'Listen and decide' }).click();
    await expect(
        page.getByRole('button', { name: 'Listen to on-prayer, part 1' })
    ).toBeVisible();
});

test('a commentary is published, with its profiles', async ({
    page,
    local,
    site,
}) => {
    const id = newId().replace('eng_', 'notes-');
    await signIn(page, site);
    await page.goto('/resources');
    await page.getByRole('link', { name: 'New commentary' }).click();
    await page.getByLabel('ID', { exact: true }).fill(id);
    await page.getByLabel('Group').selectOption('Bethlehem Bibles');
    await chooseApis(page);
    await page.getByRole('button', { name: 'Create commentary' }).click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 1` })
    ).toBeVisible();

    const notes = (verse: string) =>
        file(
            'notes.csv',
            [
                'book,chapter,verse,commentaries',
                `Genesis,,,"About Genesis, ${id}"`,
                ',1,,About the first chapter',
                `,,Genesis 1:1,${verse}`,
                ',2,,',
                ',,Genesis 2:7,Made of dust',
            ].join('\n')
        );
    const profile = file(
        'profiles.xml',
        `<items><item name="Adam" typename="Profile"><title>Adam</title><refs>Gen.1.26</refs><body><p>The first man of ${id}</p></body></item></items>`
    );
    await page
        .getByLabel('Add files')
        .setInputFiles([notes('God made it'), profile]);
    await expect(page.getByText('2 files were added')).toBeVisible();
    const details = page.getByRole('form', { name: 'Details' });
    await expect(details.getByLabel('Short name')).toHaveCount(0);
    await details.getByLabel('Name', { exact: true }).fill('Notes');
    await details.getByLabel('Name in English').fill('Notes');
    await details.getByRole('combobox', { name: 'Language' }).fill('english');
    await page
        .getByRole('option', { name: 'English eng', exact: true })
        .click();
    await details.getByLabel('Website').fill('https://example.org');
    await details
        .getByLabel('Address of the license')
        .fill('https://example.org/license');
    await details.getByRole('button', { name: 'Save details' }).click();
    await expect(details.getByText('Saved.')).toBeVisible();
    await checkAccessibility(page);
    await checkFiles(page);
    await expect(
        page.getByText(
            '1 book, 2 chapters and 2 verses, and 1 profile, are ready.'
        )
    ).toBeVisible();

    await page.getByRole('link', { name: 'Preview' }).click();
    await expect(page.getByText('God made it')).toBeVisible();
    await page.getByText('Introduction to the book').click();
    await expect(page.getByText(`About Genesis, ${id}`)).toBeVisible();
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(page.getByText('Made of dust')).toBeVisible();
    await expect(page.getByText(`The first man of ${id}`)).toBeVisible();
    await expect(page.getByLabel('List of books')).toHaveValue(
        new RegExp(`/api/c/${id}/books\\.json$`)
    );
    await checkAccessibility(page);
    await page.getByRole('link', { name: 'Version 1' }).click();
    await page.getByRole('link', { name: 'Publish…' }).click();
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    expect(local.published.has(`/api/c/${id}/GEN/1.json`)).toBe(true);
    expect(local.published.has(`/api/c/${id}/profiles/adam.json`)).toBe(true);

    await page.goto(`/resources/commentary/${id}`);
    await page.getByRole('button', { name: 'Start a new version' }).click();
    await page.getByLabel('Add files').setInputFiles(notes('God created it'));
    await expect(page.getByText('1 file was added')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(
        page.getByText('1 book; 1 chapter changed; 1 verse changed.')
    ).toBeVisible();
    await expect(page.locator('ins')).toContainText('created');
    await checkAccessibility(page);
});

test('a dataset is published, with its people', async ({
    page,
    local,
    site,
}) => {
    const id = newId().replace('eng_', 'data-');
    await signIn(page, site);
    await page.goto('/resources');
    await page.getByRole('link', { name: 'New dataset' }).click();
    await page.getByLabel('ID', { exact: true }).fill(id);
    await page.getByLabel('Group').selectOption('Bethlehem Bibles');
    await chooseApis(page);
    await page.getByRole('button', { name: 'Create dataset' }).click();
    await expect(
        page.getByRole('heading', { name: `${id}, version 1` })
    ).toBeVisible();
    await expect(page.getByText('Audio (optional)')).toHaveCount(0);

    const people = (description: string) =>
        file(
            'people.json',
            JSON.stringify([
                {
                    id: 'adam_1',
                    name: 'Adam',
                    description: [description],
                    partners: [{ id: 'eve_1', type: 'people', name: 'Eve' }],
                    references: [{ book: 'GEN', chapter: 2, verse: 7 }],
                },
                { id: 'eve_1', name: 'Eve', references: [] },
            ])
        );
    const genesis = file(
        'GEN.json',
        JSON.stringify({
            chapters: [1, 2].map((number) => ({
                number,
                content: [
                    {
                        verse: number,
                        references: [
                            {
                                book: 'JHN',
                                chapter: number,
                                verse: 3,
                                score: 9,
                            },
                        ],
                    },
                ],
            })),
        })
    );
    await page
        .getByLabel('Add files')
        .setInputFiles([people(`The first man of ${id}`), genesis]);
    await expect(page.getByText('2 files were added')).toBeVisible();
    const details = page.getByRole('form', { name: 'Details' });
    await expect(details.getByLabel('Short name')).toHaveCount(0);
    await details.getByLabel('Name', { exact: true }).fill('Data');
    await details.getByLabel('Name in English').fill('Data');
    await details.getByRole('combobox', { name: 'Language' }).fill('english');
    await page
        .getByRole('option', { name: 'English eng', exact: true })
        .click();
    await details.getByLabel('Website').fill('https://example.org');
    await details
        .getByLabel('Address of the license')
        .fill('https://example.org/license');
    await details.getByRole('button', { name: 'Save details' }).click();
    await expect(details.getByText('Saved.')).toBeVisible();
    await checkAccessibility(page);
    await checkFiles(page);
    await expect(
        page.getByText('1 book, 2 chapters, 2 people are ready.')
    ).toBeVisible();

    await page.getByRole('link', { name: 'Preview' }).click();
    await expect(page.getByText('JHN 1:3 (9)')).toBeVisible();
    await page.getByRole('button', { name: 'Next chapter' }).click();
    await expect(page.getByText('JHN 2:3 (9)')).toBeVisible();
    await page.getByLabel('Search the people').fill('ada');
    await expect(page.getByRole('button', { name: 'Eve' })).toHaveCount(0);
    await page.getByRole('button', { name: 'Adam' }).click();
    await expect(page.getByText(`The first man of ${id}`)).toBeVisible();
    await expect(page.getByText('GEN 2:7')).toBeVisible();
    await expect(page.getByLabel('List of books')).toHaveValue(
        new RegExp(`/api/d/${id}/books\\.json$`)
    );
    await checkAccessibility(page);
    await page.getByRole('link', { name: 'Version 1' }).click();
    await page.getByRole('link', { name: 'Publish…' }).click();
    await expect(page.getByText('2 verses, 2 people are added')).toBeVisible();
    await page.getByRole('button', { name: 'Publish' }).click();
    await page
        .getByRole('alertdialog')
        .getByRole('button', { name: 'Publish' })
        .click();
    await expect(page.getByText('Version 1 is in the API now')).toBeVisible({
        timeout: 60_000,
    });
    expect(local.published.has(`/api/d/${id}/GEN/1.json`)).toBe(true);
    expect(local.published.has(`/api/d/${id}/people/adam_1.json`)).toBe(true);

    await page.goto(`/resources/dataset/${id}`);
    await page.getByRole('button', { name: 'Start a new version' }).click();
    await page.getByLabel('Add files').setInputFiles(people('Made of dust'));
    await expect(page.getByText('1 file was added')).toBeVisible();
    await checkFiles(page);
    await page.getByRole('link', { name: 'Changes' }).click();
    await expect(page.getByText('1 person changed.')).toBeVisible();
    await expect(page.getByText('adam_1: description')).toBeVisible();
    await expect(page.getByText('Made of dust')).toBeVisible();
    await checkAccessibility(page);
});
