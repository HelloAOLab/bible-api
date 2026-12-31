/** Fails if src/db/schema.ts has changes that no migration makes. */
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';

// drizzle-kit only accepts relative paths, so the copy is made inside the package.
const copy = mkdtempSync('node_modules/.drizzle-check-');
try {
    cpSync('migrations', copy, { recursive: true });
    const { status, error } = spawnSync('drizzle-kit', ['generate'], {
        stdio: 'inherit',
        env: { ...process.env, DRIZZLE_OUT: `./${copy}` },
    });
    if (error) {
        throw error;
    }
    const added = readdirSync(copy).filter(
        (file) => !readdirSync('migrations').includes(file)
    );
    if (status !== 0 || added.length > 0) {
        console.error(
            'The schema has changes without a migration. Run `pnpm db:generate` and commit the result.'
        );
        process.exitCode = 1;
    }
} finally {
    rmSync(copy, { recursive: true });
}
