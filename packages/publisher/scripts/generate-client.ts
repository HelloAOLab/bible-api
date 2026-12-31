/**
 * Generates the types of @helloao/publisher-client from the publisher's OpenAPI document.
 * With --check, it fails if the committed types are out of date instead.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import openapiTS, { astToString, type OpenAPI3 } from 'openapi-typescript';
import { format, resolveConfig } from 'prettier';
import { createApp, OPENAPI_INFO } from '../src/app.js';

const file = path.resolve(
    import.meta.dirname,
    '../../publisher-client/schema.ts'
);

// Both types describe OpenAPI 3.1, but they come from different packages.
const document = createApp().getOpenAPI31Document(
    OPENAPI_INFO
) as unknown as OpenAPI3;
const types = await format(
    `// Generated from the publisher's OpenAPI document. Run \`pnpm openapi\` in packages/publisher to update it.\n\n${astToString(await openapiTS(document, { alphabetize: true }))}`,
    { ...(await resolveConfig(file)), filepath: file }
);

if (!process.argv.includes('--check')) {
    writeFileSync(file, types);
} else if (readFileSync(file, 'utf-8') !== types) {
    console.error(
        "The client doesn't match the API. Run `pnpm openapi` in packages/publisher and commit the result."
    );
    process.exitCode = 1;
}
