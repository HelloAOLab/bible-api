import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import {
    getBibleMultiConverterArgs,
    normalizeNestedCharacterMarkers,
    parseJavaMemorySize,
    preprocessUsfm,
    preprocessUsfmDirectory,
    splitCharacterMarkersAtVerses,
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

    it('should keep bracketed closing quotes that are not at the end of a chapter', () => {
        const usfm =
            '\\v 1 He said.[’’]\n\\v 2 More text.\n\\c 2\n\\p\n\\v 1 Text [’’]\n\\s1 Heading';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });

    it('should normalize nested character markers', () => {
        expect(preprocessUsfm('\\wj He gave \\add His\\add* Son\\wj*')).toBe(
            '\\wj He gave \\+add His\\+add* Son\\wj*'
        );
    });

    it('should split character markers at verses before normalizing nested markers', () => {
        expect(preprocessUsfm('\\v 1 \\wj a \\add b\\add* \\v 2 c\\wj*')).toBe(
            '\\v 1 \\wj a \\+add b\\+add*\\wj* \\v 2 \\wj c\\wj*'
        );
    });

    it('should keep brackets that contain more than closing quotes', () => {
        const usfm =
            '\\v 1 And he said, [“Go.”]\n\\c 2\n\\v 1 Text [a]\n\\c 3\n\\v 1 Empty []';
        expect(preprocessUsfm(usfm)).toBe(usfm);
    });
});

describe('normalizeNestedCharacterMarkers()', () => {
    it('should add + to a character marker that is nested in \\wj (#181)', () => {
        expect(
            normalizeNestedCharacterMarkers(
                '\\v 16 \\wj For God so loved the world that He gave \\add His\\add* one and only\\f + \\fr 3:16 \\ft Or \\fq his only begotten\\f* Son, ... eternal life.\\wj*'
            )
        ).toBe(
            '\\v 16 \\wj For God so loved the world that He gave \\+add His\\+add* one and only\\f + \\fr 3:16 \\ft Or \\fq his only begotten\\f* Son, ... eternal life.\\wj*'
        );
    });

    it('should support the examples from the USFM documentation', () => {
        expect(
            normalizeNestedCharacterMarkers(
                "\\v 14 That is why \\bk The Book of the \\nd Lord\\nd*'s Battles\\bk* speaks of"
            )
        ).toBe(
            "\\v 14 That is why \\bk The Book of the \\+nd Lord\\+nd*'s Battles\\bk* speaks of"
        );
        expect(
            normalizeNestedCharacterMarkers(
                '\\p When the \\nd Lord\\nd* \\f + \\fr 2.4: \\fk the \\nd Lord\\nd*: \\ft this translation employs \\nd Lord\\nd* with capital letters.\\f* God made'
            )
        ).toBe(
            '\\p When the \\nd Lord\\nd* \\f + \\fr 2.4: \\fk the \\+nd Lord\\+nd*: \\ft this translation employs \\+nd Lord\\+nd* with capital letters.\\f* God made'
        );
    });

    it('should support multiple levels of nesting', () => {
        expect(
            normalizeNestedCharacterMarkers(
                '\\wj a \\add b \\nd c\\nd* d\\add* e\\wj*'
            )
        ).toBe('\\wj a \\+add b \\+nd c\\+nd* d\\+add* e\\wj*');
    });

    it('should support several nested markers in one outer marker', () => {
        expect(
            normalizeNestedCharacterMarkers(
                '\\wj a \\add b\\add* c \\nd d\\nd* e\\wj* \\add f\\add*'
            )
        ).toBe('\\wj a \\+add b\\+add* c \\+nd d\\+nd* e\\wj* \\add f\\add*');
    });

    it('should support an inner marker that is closed together with the outer marker', () => {
        expect(
            normalizeNestedCharacterMarkers('\\wj a \\add b\\add*\\wj*')
        ).toBe('\\wj a \\+add b\\+add*\\wj*');
    });

    it('should keep markers that are already nested with +', () => {
        const usfm = '\\wj a \\+add b\\+add* c \\+nd d\\wj* e';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should keep markers that are not inside another character marker', () => {
        const usfm =
            '\\v 1 \\wj Go.\\wj* \\add He said\\add* \\nd Lord\\nd*\n\\p \\add a\\add*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should keep a marker that ends the previous formatting', () => {
        // The \wj is never closed after the \add, so the \add ends it.
        const usfm = '\\v 1 \\wj Go \\add away\\add* now\n\\v 2 Next\\wj*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should not nest across verses or paragraphs', () => {
        const usfm =
            '\\v 1 \\wj a \\add b\n\\v 2 c\\add* d\\wj*\n\\p \\wj e \\add f\n\\p g\\add* h\\wj*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should not nest a marker that is never closed', () => {
        const usfm = '\\wj a \\add b c\\wj*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should not nest a marker that is followed by a marker without + that ends the outer marker', () => {
        const usfm = '\\wj a \\add b\\add* \\nd c\\nd* d\\wj*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(
            '\\wj a \\+add b\\+add* \\+nd c\\+nd* d\\wj*'
        );
        const notNested = '\\wj a \\add b\\add* \\nd c d\\wj*';
        expect(normalizeNestedCharacterMarkers(notNested)).toBe(notNested);
    });

    it('should not nest a marker inside the same marker', () => {
        const usfm = '\\add a \\add b\\add* c\\add*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should not count closing markers inside a footnote for the main text', () => {
        const usfm = '\\wj a \\add b \\f + \\ft x\\add*\\f* c\\wj*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should keep the main text formatting separate from footnotes', () => {
        expect(
            normalizeNestedCharacterMarkers(
                '\\wj a\\f + \\fr 1:1 \\ft see \\add b\\add* c\\f* d \\add e\\add* f\\wj*'
            )
        ).toBe(
            '\\wj a\\f + \\fr 1:1 \\ft see \\+add b\\+add* c\\f* d \\+add e\\+add* f\\wj*'
        );
    });

    it('should not nest note markers or markers that are closed after the next note marker', () => {
        const usfm =
            '\\f + \\fr 1:1 \\ft see \\fv 2\\fv* and \\add x \\fq y\\add*\\f*';
        expect(normalizeNestedCharacterMarkers(usfm)).toBe(usfm);
    });

    it('should ignore milestones and attributes', () => {
        expect(
            normalizeNestedCharacterMarkers(
                '\\qt-s |who="Jesus"\\*\\wj a \\w grace|lemma="charis"\\w* b\\wj*\\qt-e\\*'
            )
        ).toBe(
            '\\qt-s |who="Jesus"\\*\\wj a \\+w grace|lemma="charis"\\+w* b\\wj*\\qt-e\\*'
        );
    });
});

describe('splitCharacterMarkersAtVerses()', () => {
    it('should split \\wj at verse markers (BSB John 7:16-19)', () => {
        expect(
            splitCharacterMarkersAtVerses(
                '\\p \\wj \\v 16 “My teaching is not My own,”\\wj* Jesus replied. \\wj “It comes from Him who sent Me. \\v 17 If anyone desires to do His will. \\v 18 He who speaks. \\v 19 Why are you trying to kill Me?”\\wj*\n\\p \\v 20 “You have a demon,”'
            )
        ).toBe(
            '\\p \\v 16 \\wj “My teaching is not My own,”\\wj* Jesus replied. \\wj “It comes from Him who sent Me.\\wj* \\v 17 \\wj If anyone desires to do His will.\\wj* \\v 18 \\wj He who speaks.\\wj* \\v 19 \\wj Why are you trying to kill Me?”\\wj*\n\\p \\v 20 “You have a demon,”'
        );
    });

    it('should split nested markers and keep their + prefix', () => {
        expect(
            splitCharacterMarkersAtVerses(
                '\\v 1 \\wj a \\+add b \\v 2 c\\+add* d\\wj*'
            )
        ).toBe(
            '\\v 1 \\wj a \\+add b\\+add*\\wj* \\v 2 \\wj \\+add c\\+add* d\\wj*'
        );
    });

    it('should support verse ranges and verses without a space after the number', () => {
        expect(
            splitCharacterMarkersAtVerses('\\v 1 \\wj a\n\\v 2-3\nb\\wj*')
        ).toBe('\\v 1 \\wj a\\wj*\n\\v 2-3 \\wj \nb\\wj*');
    });

    it('should not reopen a marker for an empty verse', () => {
        expect(
            splitCharacterMarkersAtVerses('\\v 1 \\wj a \\v 2 \\v 3 b\\wj*')
        ).toBe('\\v 1 \\wj a\\wj* \\v 2 \\v 3 \\wj b\\wj*');
    });

    it('should leave markers that are closed in the same verse unchanged', () => {
        const usfm =
            '\\p \\v 1 \\wj a\\wj* b \\v 2 \\wj c \\add d\\add*\\wj*\n\\p \\v 3 \\wj e\\wj*';
        expect(splitCharacterMarkersAtVerses(usfm)).toBe(usfm);
    });

    it('should leave markers that are not closed before the next paragraph unchanged', () => {
        const usfm = '\\p \\v 1 \\wj a \\v 2 b\n\\p \\v 3 c\\wj*';
        expect(splitCharacterMarkersAtVerses(usfm)).toBe(usfm);
    });

    it('should skip footnotes', () => {
        expect(
            splitCharacterMarkersAtVerses(
                '\\v 1 \\wj a\\f + \\fr 1:1 \\ft x \\fv 2\\fv* y\\f* \\v 2 b\\f + \\ft z\\wj* q\\f* c\\wj*'
            )
        ).toBe(
            '\\v 1 \\wj a\\f + \\fr 1:1 \\ft x \\fv 2\\fv* y\\f*\\wj* \\v 2 \\wj b\\f + \\ft z\\wj* q\\f* c\\wj*'
        );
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
