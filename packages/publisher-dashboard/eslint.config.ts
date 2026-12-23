import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

const USE_API =
    'Use the client and the hooks in src/api. They know the types of the publisher.';

export default defineConfig(
    { ignores: ['dist', 'test-results', 'playwright-report'] },
    tseslint.configs.strictTypeChecked,
    {
        files: ['src/**'],
        extends: [reactHooks.configs.flat['recommended-latest']],
    },
    {
        languageOptions: {
            parserOptions: {
                project: ['./tsconfig.json', './tsconfig.node.json'],
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            '@typescript-eslint/no-unused-vars': [
                'error',
                { ignoreRestSiblings: true },
            ],
            '@typescript-eslint/restrict-template-expressions': [
                'error',
                { allowNumber: true },
            ],
            // Handlers of events can be async. Their errors are shown by the mutation that they start.
            '@typescript-eslint/no-misused-promises': [
                'error',
                { checksVoidReturn: { attributes: false } },
            ],
            // TanStack Router redirects by throwing.
            '@typescript-eslint/only-throw-error': [
                'error',
                {
                    allow: [
                        {
                            from: 'package',
                            package: '@tanstack/router-core',
                            name: ['Redirect', 'NotFoundError'],
                        },
                    ],
                },
            ],
        },
    },
    {
        // Made by the command line tool of shadcn/ui, which has another style.
        files: ['src/components/ui/**'],
        extends: [tseslint.configs.disableTypeChecked],
    },
    {
        // Every request goes through src/api, so that a change of the API can't be missed here.
        files: ['src/**'],
        ignores: ['src/api/**'],
        rules: {
            'no-restricted-globals': [
                'error',
                ...['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource'].map(
                    (name) => ({ name, message: USE_API })
                ),
            ],
            'no-restricted-properties': [
                'error',
                ...['window', 'globalThis', 'self'].flatMap((object) =>
                    ['fetch', 'XMLHttpRequest'].map((property) => ({
                        object,
                        property,
                        message: USE_API,
                    }))
                ),
                {
                    object: 'navigator',
                    property: 'sendBeacon',
                    message: USE_API,
                },
            ],
            '@typescript-eslint/no-restricted-imports': [
                'error',
                {
                    paths: [
                        {
                            name: '@helloao/publisher-client',
                            message: USE_API,
                            allowTypeImports: true,
                        },
                        { name: 'openapi-fetch', message: USE_API },
                        { name: 'openapi-react-query', message: USE_API },
                    ],
                },
            ],
        },
    }
);
