import { defineConfig } from 'eslint/config';
import tseslint from 'typescript-eslint';

export default defineConfig(
    {
        ignores: [
            'dist',
            '.wrangler',
            'worker-configuration.d.ts',
            'src/imports/linkedom.js',
        ],
    },
    tseslint.configs.strictTypeChecked,
    {
        languageOptions: {
            parserOptions: {
                project: ['./tsconfig.json', './tsconfig.node.json'],
                tsconfigRootDir: import.meta.dirname,
            },
        },
        rules: {
            '@typescript-eslint/switch-exhaustiveness-check': 'error',
            // Destructuring is how fields are left out.
            '@typescript-eslint/no-unused-vars': [
                'error',
                { ignoreRestSiblings: true },
            ],
            '@typescript-eslint/restrict-template-expressions': [
                'error',
                { allowNumber: true },
            ],
        },
    }
);
