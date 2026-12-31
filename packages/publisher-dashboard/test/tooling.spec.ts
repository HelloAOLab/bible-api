import { ESLint } from 'eslint';
import path from 'node:path';
import ts from 'typescript';
import { expect, it } from 'vitest';

// Makes sure that a change of the API can't be missed in the dashboard.

const ROOT = path.resolve(import.meta.dirname, '..');

it('only lets the API client make requests', async () => {
    const eslint = new ESLint({
        cwd: ROOT,
        overrideConfig: {
            languageOptions: {
                parserOptions: {
                    // On CI, it would read the files from the disk instead of the code below.
                    disallowAutomaticSingleRunInference: true,
                },
            },
        },
    });
    const lint = async (code: string, filePath: string) => {
        const [result] = await eslint.lintText(code, {
            filePath: path.join(ROOT, filePath),
        });
        return (result?.messages ?? [])
            .map((m) => m.ruleId ?? m.message)
            .filter((rule) => rule.includes('no-restricted'));
    };
    const requests = [
        "void fetch('/v1/me');",
        "void window.fetch('/v1/me');",
        "void globalThis.fetch('/v1/me');",
        'new XMLHttpRequest();',
        "new WebSocket('wss://example.org');",
        "navigator.sendBeacon('/v1/me');",
        "import createClient from 'openapi-fetch';\ncreateClient();",
        "import { createPublisherClient } from '@helloao/publisher-client';\ncreatePublisherClient({ baseUrl: '', token: '' });",
    ];
    for (const code of requests) {
        // The rules that use types need a file that exists.
        expect(await lint(code, 'src/pages/account.tsx'), code).toHaveLength(1);
        expect(await lint(code, 'src/api/client.ts'), code).toEqual([]);
    }
});

/** Type checks the app with a changed version of the types that are generated from the API. */
function typeCheck(change: (schema: string) => string): string[] {
    const config = ts.getParsedCommandLineOfConfigFile(
        path.join(ROOT, 'tsconfig.json'),
        {},
        {
            ...ts.sys,
            onUnRecoverableConfigFileDiagnostic: (d) => {
                throw new Error(
                    ts.flattenDiagnosticMessageText(d.messageText, '\n')
                );
            },
        }
    );
    if (!config) {
        throw new Error('There is no tsconfig.json');
    }
    const host = ts.createCompilerHost(config.options);
    const readFile = host.readFile.bind(host);
    const getSourceFile = host.getSourceFile.bind(host);
    host.getSourceFile = (name, options, ...rest) =>
        name.endsWith('/publisher-client/schema.ts')
            ? ts.createSourceFile(name, change(readFile(name) ?? ''), options)
            : getSourceFile(name, options, ...rest);
    const program = ts.createProgram(
        config.fileNames.filter((f) => f.includes('/src/')),
        config.options,
        host
    );
    return ts
        .getPreEmitDiagnostics(program)
        .map((d) => path.relative(ROOT, d.file?.fileName ?? ''));
}

it('does not compile if a field of the API gets another name', () => {
    expect(typeCheck((schema) => schema)).toEqual([]);
    const files = typeCheck((schema) =>
        schema.replaceAll('liveRevisionId', 'publishedRevisionId')
    );
    expect(files).toContain('src/pages/resource.tsx');
    expect(files).toContain('src/pages/publish.tsx');
});
