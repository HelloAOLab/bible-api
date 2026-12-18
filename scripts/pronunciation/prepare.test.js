import { verifyLexicon } from '../../packages/helloao-cli/stepbible.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { selectRecording } from '../../packages/helloao-tools/generation/pronunciation.ts';
import { writeClip } from './output.js';
import { download } from './cache.js';
import { selectHebrew } from './match.js';
import { planRecordings } from './plan.js';
import { coverage } from './verify.js';

test('download rejects bad bytes, preserves upstream bytes and reuses a verified cache', async (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'pronunciation-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const file = join(dir, 'clip.mp3');
    const bytes = Buffer.from('verified recording');
    const digest = createHash('sha256').update(bytes).digest('hex');
    const url = 'https://example.org/clip.mp3';
    const request = t.mock.method(
        globalThis,
        'fetch',
        async () => new Response('bad')
    );
    await assert.rejects(download(url, file, digest), /SHA-256 mismatch/);
    assert.deepEqual(readdirSync(dir), []);
    request.mock.mockImplementation(async () => new Response(bytes));
    assert.deepEqual(await download(url, file, digest), bytes);
    assert.deepEqual(readFileSync(file), bytes);
    assert.deepEqual(await download(url, file, digest), bytes);
    assert.equal(request.mock.callCount(), 2);
});

test('selects the first matching NFC spelling and language, skipping stale candidates', () => {
    const sense = { id: 'G0001', language: 'greek', lemma: 'λόγος' };
    const indexes = {
        greek: { G0001: [sense.lemma.normalize('NFD'), 'G0001'] },
        hebrew: {},
        supplement: { G0001: ['greek', sense.lemma] },
        generated: { G0001: ['greek', sense.lemma, 'hash'] },
    };
    assert.equal(selectRecording(sense, indexes).imported, true);
    indexes.greek.G0001[0] = 'stale';
    assert.deepEqual(selectRecording(sense, indexes), {
        imported: false,
        path: 'v1/G0001.mp3',
    });
    indexes.supplement.G0001[0] = 'hebrew';
    assert.equal(selectRecording(sense, indexes).path, 'v2/hash.mp3');
    assert.equal(
        selectRecording({ ...sense, language: 'aramaic' }, indexes),
        undefined
    );
});

test('reviewed stress requires the exact H1961 spelling, ID, phonemes and checksum', () => {
    const sense = {
        id: 'H1961',
        language: 'hebrew',
        lemma: 'הָיָה',
        transliteration: 'ha.yah',
    };
    const hash =
        '0c4758df2172154b78b5dcd09cfe06e83ca473adee4e6e805a960f9c216c672f';
    const choices = new Map([
        ['ˈhaja', 'other'],
        ['haˈja', hash],
    ]);
    assert.equal(selectHebrew(sense, choices).hash, hash);
    for (const change of [
        { id: 'H1961B' },
        { language: 'aramaic' },
        { lemma: 'היה' },
        { transliteration: 'a.vad' },
    ]) {
        assert.equal(
            selectHebrew({ ...sense, ...change }, choices).hash,
            undefined
        );
    }
    choices.set('haˈja', 'changed');
    assert.equal(selectHebrew(sense, choices).hash, undefined);
    const plan = planRecordings(
        [{ ...sense, id: 'H1961B' }],
        { hebrew: {}, greek: {}, supplement: {} },
        { ['spelling:' + sense.lemma.normalize('NFD')]: ['ˈhaja', 'haˈja'] }
    );
    assert.equal(plan.reasons.H1961B, 'Conflicting readings');
    assert.deepEqual(plan.jobs, {});
});

test('H2530 distinct readings are preserved', () => {
    const indexes = {
        hebrew: { H2530A: ['חָמַד', 'H2530A'] },
        greek: {},
        supplement: { H2530B: ['hebrew', 'חֲמוּדָה', "xamu'da"] },
    };
    for (const [id, lemma] of [
        ['H2530A', 'חָמַד'],
        ['H2530B', 'חֲמוּדָה'],
    ]) {
        assert.equal(
            selectRecording({ id, language: 'hebrew', lemma }, indexes).path,
            `v1/${id}.mp3`
        );
    }
});

test('offline readings preserve language, voice, phonemes and stress', () => {
    const rows = [
        {
            id: 'H0016',
            language: 'hebrew',
            lemma: 'אֵ֫בֶה',
            transliteration: 'e.veh',
        },
        {
            id: 'H0104',
            language: 'aramaic',
            lemma: 'אִגְּרָא',
            transliteration: 'ig.g.ra',
        },
        { id: 'G0003', language: 'greek', lemma: 'Ἀβαδδών' },
    ];
    const { jobs } = planRecordings(
        rows,
        { hebrew: {}, greek: {}, supplement: {} },
        {}
    );
    assert.deepEqual(Object.values(jobs), [
        ['he', "'eve"],
        ['he', "igr'a"],
        ['grc', "ava'Don"],
    ]);
});

test('counts partial entries and refuses unexplained gaps, hidden losses and unreviewed replacements', () => {
    const rows = ['H0001A', 'H0001B'].map((id) => ({
        id,
        language: 'hebrew',
        strongs: 'H0001',
    }));
    const initial = { senses: { H0001A: 'a' }, files: { a: 'first' } };
    const reasons = { H0001B: 'Unknown stress' };
    const report = coverage(rows, reasons, initial, initial, {});
    assert.equal(report.ok, true);
    assert.equal(report.overall.entries.partial, 1);
    assert.equal(report.languages.hebrew.senses.covered, 1);
    assert.equal(coverage(rows, {}, initial, initial, {}).ok, false);
    const lost = coverage(
        rows,
        { H0001A: 'Unknown stress' },
        initial,
        { senses: { H0001B: 'b' }, files: { b: 'new' } },
        {}
    );
    assert.equal(lost.ok, false);
    assert.equal(lost.changes[0].id, 'H0001A');
    const replaced = { senses: { H0001A: 'b' }, files: { b: 'new' } };
    assert.equal(coverage(rows, reasons, initial, replaced, {}).ok, false);
    assert.equal(
        coverage(
            rows,
            reasons,
            initial,
            replaced,
            {},
            { H0001A: { previous: 'a', digest: 'new', reason: 'Reviewed' } }
        ).ok,
        true
    );
    assert.equal(
        coverage(
            rows,
            reasons,
            initial,
            { ...initial, files: { a: 'different' } },
            {}
        ).ok,
        false
    );
    const absent = coverage(
        rows,
        reasons,
        initial,
        { ...initial, files: {} },
        { a: 'Missing audio file' }
    );
    assert.equal(absent.ok, false);
    assert.equal(absent.missing[0].id, 'H0001A');
    assert.equal(absent.missing[0].path, 'a');
});

test('preserves shared assignments and gives revised readings repeatable new paths', (t) => {
    const dir = mkdtempSync(join(tmpdir(), 'readings-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const first = Buffer.from('first');
    const next = Buffer.from('updated');
    const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
    const original = 'v1/H0002.mp3';
    const baseline = {
        senses: { H0002: original },
        files: { [original]: digest(first) },
    };
    assert.equal(writeClip(['H0001', 'H0002'], first, baseline, dir), 'H0002');
    const stem = writeClip(['H0002'], next, baseline, dir);
    assert.equal(stem, 'H0002-' + digest(next).slice(0, 20));
    assert.equal(writeClip(['H0002'], next, baseline, dir), stem);
    assert.deepEqual(readFileSync(join(dir, 'H0002.mp3')), first);
    assert.deepEqual(readFileSync(join(dir, stem + '.mp3')), next);
    const supplement = { H0002: ['aramaic', 'אַב', "'av", stem] };
    assert.equal(
        selectRecording(
            { id: 'H0002', language: 'aramaic', lemma: 'אַב' },
            { supplement }
        ).path,
        'v1/' + stem + '.mp3'
    );
});

test('rejects changed STEPBible inputs before planning', () => {
    for (const file of ['stepbible/tbesh.txt', 'stepbible/tbesg.txt']) {
        assert.throws(
            () => verifyLexicon(file, Buffer.from('changed')),
            /checksum mismatch/
        );
    }
});
