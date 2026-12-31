import { mergeConfig } from 'vitest/config';
import viteConfig from './vite.config.js';

export default mergeConfig(viteConfig, {
    test: {
        include: ['test/**/*.spec.{ts,tsx}'],
        testTimeout: 60_000,
    },
});
