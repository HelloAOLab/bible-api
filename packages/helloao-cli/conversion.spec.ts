import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    getBibleMultiConverterArgs,
    parseJavaMemorySize,
    preprocessUsfm,
    preprocessUsfmDirectory,
} from './conversion.js';

describe('preprocessUsfm()', () => {
    it('should replace \\ref with its display text', () => {
        expect(
            preprocessUsfm(
                '\\f + \\fr 4:6 \\ft See \\ref Psalm 91:11–12|PSA 91:11-12\\ref*\\f*'
            )
        ).toBe('\\f + \\fr 4:6 \\ft See Psalm 91:11–12\\f*');
    });

    it('should not add a space after an opening parenthesis', () => {
        expect(preprocessUsfm('\\ft (\\ref 1 Enoch 1:9|1:9\\ref*)')).toBe(
            '\\ft (1 Enoch 1:9)'
        );
    });

    it('should support \\ref without a target', () => {
        expect(preprocessUsfm('See \\ref Genesis 1:1\\ref*.')).toBe(
            'See Genesis 1:1.'
        );
    });

    it('should support attribute targets and nested \\+ref', () => {
        expect(
            preprocessUsfm(
                'A \\ref John 3:16|loc="JHN 3:16"\\ref* and \\+ref Mark 1:1|MRK 1:1\\+ref*'
            )
        ).toBe('A John 3:16 and Mark 1:1');
    });

    it('should handle multiple references on one line', () => {
        expect(
            preprocessUsfm(
                '\\ref Isaiah 40:3|ISA 40:3\\ref*; \\ref Malachi 3:1|MAL 3:1\\ref*'
            )
        ).toBe('Isaiah 40:3; Malachi 3:1');
    });

    it('should leave other markers unchanged', () => {
        const usfm =
            '\\v 1 In the beginning \\f + \\fr 1:1 \\ft text|with pipe\\f*\n\\rem \\refx';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });

    it('should remove bracketed closing quotes at the end of a chapter', () => {
        expect(
            preprocessUsfm(
                '\\v 37 cast five bronze bases for them.[’’]\n\\c 27\n\\p\n\\v 1 You are to build the altar'
            )
        ).toBe(
            '\\v 37 cast five bronze bases for them.\n\\c 27\n\\p\n\\v 1 You are to build the altar'
        );
    });

    it('should remove bracketed closing quotes at the end of the file', () => {
        expect(
            preprocessUsfm(
                '\\v 26 lest your nakedness be exposed on it.’[’’]\n'
            )
        ).toBe('\\v 26 lest your nakedness be exposed on it.’\n');
        expect(preprocessUsfm('\\v 48 is perfect. [”]')).toBe(
            '\\v 48 is perfect.'
        );
    });

    it('should remove bracketed closing quotes followed by closing character markers and empty paragraphs', () => {
        expect(
            preprocessUsfm(
                '\\v 31 \\wj Let us go on from here.[’’]\\wj*\n\\b\n\\c 15\n\\p'
            )
        ).toBe('\\v 31 \\wj Let us go on from here.\\wj*\n\\b\n\\c 15\n\\p');
    });

    it('should remove a bare pair of right single quotation marks at the end of a chapter', () => {
        expect(
            preprocessUsfm(
                '\\v 37 cast five bronze bases for them.’’\n\\c 27\n\\p\n\\v 1 You are to build the altar'
            )
        ).toBe(
            '\\v 37 cast five bronze bases for them.\n\\c 27\n\\p\n\\v 1 You are to build the altar'
        );
        expect(
            preprocessUsfm('\\v 31 \\wj Let us go on from here.’’\\wj*\n\\b\n')
        ).toBe('\\v 31 \\wj Let us go on from here.\\wj*\n\\b\n');
        expect(preprocessUsfm('\\v 26 exposed on it.’’’\n\\c 21')).toBe(
            '\\v 26 exposed on it.’\n\\c 21'
        );
    });

    it('should keep other closing quotation marks at the end of a chapter', () => {
        const usfm =
            '\\v 1 He said, “Go.”\n\\c 2\n\\v 1 ‘Go,’ he said.’\n\\c 3\n\\v 1 “Text.’”';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });

    it('should keep a pair of right single quotation marks that is not at the end of a chapter', () => {
        const usfm = '\\v 1 He said.’’\n\\v 2 More text.\n\\c 2';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });

    it('should keep bracketed closing quotes that are not at the end of a chapter', () => {
        const usfm =
            '\\v 1 He said.[’’]\n\\v 2 More text.\n\\c 2\n\\p\n\\v 1 Text [’’]\n\\s1 Heading';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });

    it('should keep brackets that contain more than closing quotes', () => {
        const usfm =
            '\\v 1 And he said, [“Go.”]\n\\c 2\n\\v 1 Text [a]\n\\c 3\n\\v 1 Empty []';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });
});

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
