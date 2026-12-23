import { defineConfig } from '@playwright/test';

const isDeployed = Boolean(process.env.PUBLISHER_URL);

export default defineConfig({
    testDir: './e2e',
    // Each worker starts its own publisher.
    workers: isDeployed ? 1 : 2,
    fullyParallel: true,
    forbidOnly: Boolean(process.env.CI),
    reporter: 'list',
    // A whole Bible is checked and published three times in one of them.
    timeout: isDeployed ? 30 * 60_000 : 5 * 60_000,
    ...(isDeployed && { grep: /@deployed/ }),
    expect: { timeout: 10_000 },
    use: {
        actionTimeout: 15_000,
        screenshot: 'only-on-failure',
        trace: 'retain-on-failure',
    },
});
