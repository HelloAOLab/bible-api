import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    getBibleMultiConverterArgs,
    parseJavaMemorySize,
    preprocessUsfmDirectory,
} from './conversion.js';

describe('preprocessUsfmDirectory()', () => {
    let dir: string;

    beforeEach(async () => {
        dir = await mkdtemp(path.join(tmpdir(), 'conversion-spec-'));
    });

    afterEach(async () => {
        await rm(dir, { recursive: true, force: true });
    });

    it('should write preprocessed USFM files to the output directory without changing the input', async () => {
        const input = path.join(dir, 'in');
        const output = path.join(dir, 'out');
        await mkdir(input);
        const original =
            '\\id MAT\n\\v 6 \\ref Psalm 91:11–12|PSA 91:11-12\\ref*\n';
        await writeFile(path.join(input, 'MAT.usfm'), original);
        await writeFile(path.join(input, 'GEN.usfm'), '\\id GEN\n');
        await writeFile(
            path.join(input, 'notes.json'),
            '{"a":"\\\\ref x|y\\\\ref*"}'
        );

        const changed = await preprocessUsfmDirectory(input, output);

        expect(changed).toBe(1);
        expect(await readFile(path.join(output, 'MAT.usfm'), 'utf-8')).toBe(
            '\\id MAT\n\\v 6 Psalm 91:11–12\n'
        );
        expect(await readFile(path.join(output, 'GEN.usfm'), 'utf-8')).toBe(
            '\\id GEN\n'
        );
        expect(await readFile(path.join(output, 'notes.json'), 'utf-8')).toBe(
            '{"a":"\\\\ref x|y\\\\ref*"}'
        );
        expect(await readFile(path.join(input, 'MAT.usfm'), 'utf-8')).toBe(
            original
        );
    });
});

describe('parseJavaMemorySize()', () => {
    it('should accept sizes that Java -Xmx accepts', () => {
        expect(parseJavaMemorySize('512m')).toBe('512m');
        expect(parseJavaMemorySize(' 2G ')).toBe('2G');
        expect(parseJavaMemorySize('1048576')).toBe('1048576');
        expect(parseJavaMemorySize('4096k')).toBe('4096k');
    });

    it('should reject invalid sizes', () => {
        for (const value of [
            '',
            '0',
            '0m',
            '-1g',
            '1.5g',
            '512mb',
            'abc',
            '2 g',
        ]) {
            expect(() => parseJavaMemorySize(value)).toThrow(
                /Invalid Java memory size/
            );
        }
    });
});

describe('getBibleMultiConverterArgs()', () => {
    it('should run the jar without -Xmx by default', () => {
        expect(getBibleMultiConverterArgs('in', 'out', 'bmc.jar')).toEqual([
            '-jar',
            'bmc.jar',
            'ParatextConverter',
            'USFM',
            'in',
            'USX3',
            'out',
            '*.usx',
        ]);
    });

    it('should pass the max memory to Java before -jar', () => {
        expect(
            getBibleMultiConverterArgs('in', 'out', 'bmc.jar', {
                javaMaxMemory: '512m',
            }).slice(0, 3)
        ).toEqual(['-Xmx512m', '-jar', 'bmc.jar']);
    });
});
