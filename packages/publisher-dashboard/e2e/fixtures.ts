import { AxeBuilder } from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { startLocalSite, type Account, type LocalSite } from './local-site.js';

/**
 * Where the tests run. By default, that's a publisher that they start themselves. With PUBLISHER_URL, E2E_EMAIL and
 * E2E_PASSWORD, only the tests with the tag "@deployed" run, against that publisher.
 */
export interface Site {
    url: string;
    email: string;
    password: string;
    /** Null for a deployed publisher. */
    local: LocalSite | null;
}

function required(name: string): string {
    const value = process.env[name];
    if (!value) {
        throw new Error(`${name} is missing`);
    }
    return value;
}

export const test = base.extend<{ local: LocalSite }, { site: Site }>({
    site: [
        async ({}, use) => {
            if (process.env.PUBLISHER_URL) {
                const response = await fetch(
                    new URL('/v1/config', process.env.PUBLISHER_URL)
                );
                const { apiUrl } = (await response.json()) as {
                    apiUrl: string;
                };
                if (!new URL(apiUrl).hostname.includes('staging')) {
                    throw new Error(`The tests would publish to ${apiUrl}`);
                }
                await use({
                    url: process.env.PUBLISHER_URL,
                    email: required('E2E_EMAIL'),
                    password: required('E2E_PASSWORD'),
                    local: null,
                });
                return;
            }
            const local = await startLocalSite();
            const member = await local.signUp('ruth@example.org');
            await createGroup(local, 'Bethlehem Bibles', member);
            await use({
                url: local.url,
                email: member.email,
                password: member.password,
                local,
            });
            await local.close();
        },
        { scope: 'worker', timeout: 60_000 },
    ],
    /** For tests that need to prepare something in the database. */
    local: async ({ site }, use) => {
        if (!site.local) {
            throw new Error('This test only works locally');
        }
        await use(site.local);
    },
    baseURL: async ({ site }, use) => {
        await use(site.url);
    },
    page: async ({ site, page }, use) => {
        const problems: string[] = [];
        page.on('pageerror', (error) => problems.push(error.message));
        page.on('console', (message) => {
            // Browsers also log every response with an error, which some tests expect.
            if (
                message.type() === 'error' &&
                !message.text().startsWith('Failed to load resource')
            ) {
                problems.push(message.text());
            }
        });
        await site.local?.connect(page);
        await use(page);
        expect(problems, 'errors in the console').toEqual([]);
    },
});
export { expect };

/** Creates a group with an owner. */
export async function createGroup(
    { sql }: LocalSite,
    name: string,
    owner: Account,
    { requiresApproval = false } = {}
): Promise<string> {
    const id = randomUUID();
    const slug = name.toLowerCase().replaceAll(' ', '-');
    await sql`insert into profiles (user_id) values (${owner.id}) on conflict do nothing`;
    await sql`insert into groups (id, slug, name, description, requires_approval, created_by)
        values (${id}, ${slug}, ${name}, 'For the tests', ${requiresApproval}, ${owner.id})`;
    await sql`insert into group_members (group_id, user_id, role, added_by)
        values (${id}, ${owner.id}, 'owner', ${owner.id})`;
    return id;
}

export async function createAdmin(local: LocalSite, email: string) {
    const admin = await local.signUp(email);
    await local.sql`insert into profiles (user_id, is_admin) values (${admin.id}, true)`;
    return admin;
}

export async function signIn(
    page: Page,
    { email, password }: { email: string; password: string }
) {
    await page.goto('/');
    await page.getByLabel('Email address').fill(email);
    await page.getByLabel('Password').fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Sign out' })).toBeVisible();
}

/** An ID that is free, also on a publisher that the tests ran on before. */
export function newId(): string {
    const random = crypto.getRandomValues(new Uint8Array(8));
    return `eng_e2e${Array.from(random, (b) => 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('')}`;
}

/** The names of the fields in the form for the details, and what to enter. */
export const DETAILS = {
    Name: 'Berean Standard Bible',
    'Name in English': 'Berean Standard Bible',
    'Short name': 'BSB',
    Website: 'https://berean.bible',
    'Address of the license': 'https://berean.bible/licensing.htm',
} as const;

/** Chooses where a new translation is published. A publisher with only one API doesn't ask. */
export async function chooseApis(page: Page, name = 'Free Use Bible API') {
    await expect(page.getByLabel('Group')).toBeVisible();
    const checkbox = page.getByRole('checkbox', { name });
    if (await checkbox.isVisible()) {
        await checkbox.check();
    }
}

export async function fillInDetails(page: Page) {
    for (const [label, value] of Object.entries(DETAILS)) {
        await page.getByLabel(label, { exact: true }).fill(value);
    }
    await page.getByRole('combobox', { name: 'Language' }).fill('english');
    await page
        .getByRole('option', { name: 'English eng', exact: true })
        .click();
    await page
        .getByLabel('License', { exact: true })
        .selectOption('Public domain, CC0');
}

/** A file to choose in the browser. */
export const file = (name: string, text: string) => ({
    name,
    mimeType: '',
    buffer: Buffer.from(text),
});

export const book = (id: string, verses: string[]) =>
    file(
        `${id}.usfm`,
        `\\id ${id}\n\\h Name of ${id}\n\\c 1\n\\p\n${verses.map((text, i) => `\\v ${i + 1} ${text}\n`).join('')}`
    );

const BSB = path.resolve(import.meta.dirname, '../../../bible/bsb');
/** The 66 books of the Berean Standard Bible. */
export const bsbFiles = () =>
    readdirSync(BSB)
        .filter((name) => name.endsWith('.usfm'))
        .map((name) => ({
            name,
            mimeType: '',
            buffer: readFileSync(path.join(BSB, name)),
        }));

/** Looks for problems for people with disabilities, in the light and the dark colors. */
export async function checkAccessibility(page: Page, part = 'html') {
    for (const colorScheme of ['light', 'dark'] as const) {
        // Without animations, because colors that are still changing can have too little contrast.
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        const { violations } = await new AxeBuilder({ page })
            .include(part)
            .analyze();
        expect(
            violations
                .filter(
                    (v) => v.impact === 'serious' || v.impact === 'critical'
                )
                .map((v) => ({
                    id: v.id,
                    nodes: v.nodes.map((n) => n.html),
                })),
            `${page.url()} (${colorScheme})`
        ).toEqual([]);
    }
}
