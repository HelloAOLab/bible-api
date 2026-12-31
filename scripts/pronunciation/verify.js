import { lexiconFingerprint } from '../../packages/helloao-cli/lexicon-fingerprint.ts';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { selectRecording } from '../../packages/helloao-tools/generation/pronunciation.ts';
import { preparationInputs, readJson } from './inputs.js';
import { planRecordings } from './plan.js';

function count(rows, covered) {
    const entries = { total: 0, full: 0, partial: 0, unrecorded: 0 };
    let recorded = 0;
    for (const group of Map.groupBy(rows, (row) => row.strongs).values()) {
        const matches = group.filter(({ id }) => covered.has(id)).length;
        entries.total++;
        recorded += matches;
        if (!matches) entries.unrecorded++;
        else if (matches === group.length) entries.full++;
        else entries.partial++;
    }
    return {
        entries,
        senses: {
            total: rows.length,
            covered: recorded,
            missing: rows.length - recorded,
        },
    };
}

export function coverage(
    rows,
    reasons,
    baseline,
    current,
    errors,
    approvals = {}
) {
    const covered = new Set();
    const missing = [];
    for (const { id, strongs, language, lemma } of rows) {
        const path = current.senses[id];
        if (path && current.files[path]) covered.add(id);
        else
            missing.push({
                id,
                strongs,
                language,
                lemma,
                path,
                reason: path ? errors[path] : reasons[id]?.trim(),
            });
    }
    const changedFiles = Object.keys(current.files).filter(
        (path) =>
            baseline.files[path] && baseline.files[path] !== current.files[path]
    );
    const changes = [];
    for (const [id, previous] of Object.entries(baseline.senses)) {
        const path = current.senses[id] ?? null;
        if (previous !== path) {
            // Bind each review to the old path and the exact replacement bytes (or a loss).
            const digest = path ? current.files[path] : null;
            const review = approvals[id];
            const reason =
                review?.previous === previous && review?.digest === digest
                    ? review.reason?.trim()
                    : null;
            changes.push({ id, previous, path, digest, reason });
        }
    }
    return {
        ok:
            !Object.keys(errors).length &&
            !changedFiles.length &&
            changes.every((change) => change.reason) &&
            missing.every((gap) => gap.reason && !gap.path),
        overall: count(rows, covered),
        languages: Object.fromEntries(
            Array.from(
                Map.groupBy(rows, (row) => row.language),
                ([language, senses]) => [language, count(senses, covered)]
            )
        ),
        additions: [...covered].filter((id) => !baseline.senses[id]).sort(),
        changes,
        changedFiles,
        errors,
        missing,
    };
}

export function verifyAramaic(sense, recording, voices, aramaicReadings) {
    const review = voices.aramaicReview[sense.id];
    if (!recording) {
        if (review?.[0] !== sense.lemma || review[1] !== null)
            throw new Error('Unreviewed Aramaic gap: ' + sense.id);
        return review[2];
    } else {
        if (!recording.path.startsWith('v4/'))
            throw new Error('Aramaic fallback: ' + sense.id);
        const reading = voices.danielAramaic[sense.id][1];
        if (
            aramaicReadings.has(recording.path) &&
            aramaicReadings.get(recording.path) !== reading
        )
            throw new Error('Conflicting Aramaic readings: ' + sense.id);
        aramaicReadings.set(recording.path, reading);
    }
}

export function assessRecordings({
    indexDirectory = 'temp/pronunciation/corpus/indexes',
    conflictFile = 'temp/pronunciation/corpus/conflicts.json',
    clips = 'temp/pronunciation/corpus/clips',
    baseline,
    approvals,
} = {}) {
    const { senses, existing, conflicts } = preparationInputs(
        indexDirectory,
        conflictFile
    );
    const { index, reasons } = planRecordings(senses, existing, conflicts);
    const generated = readJson(indexDirectory + '/generated.json');
    if (!isDeepStrictEqual(generated, index))
        throw new Error(
            'Generated index does not match the current plan. Run generate.mjs and review changes.'
        );
    const indexes = {
        ...existing,
        generated,
        voices: {
            thorsten: readJson(indexDirectory + '/thorsten.json'),
            daniel: readJson(indexDirectory + '/daniel.json'),
            danielAramaic: readJson(indexDirectory + '/daniel-aramaic.json'),
            aramaicReview: readJson(indexDirectory + '/aramaic-review.json'),
            danielGreek: readJson(indexDirectory + '/daniel-greek.json'),
        },
    };
    const selected = {};
    const recordings = {};
    const aramaicReadings = new Map();
    for (const sense of senses) {
        const recording = selectRecording(sense, indexes);
        if (sense.language === 'aramaic') {
            const gap = verifyAramaic(
                sense,
                recording,
                indexes.voices,
                aramaicReadings
            );
            if (gap) reasons[sense.id] = gap;
        }
        if (!recording) continue;
        const { path } = recording;
        if (!/^v\d+\/[a-zA-Z0-9_-]+\.mp3$/.test(path))
            throw new Error('Invalid clip path for ' + sense.id);
        selected[sense.id] = path;
        recordings[sense.id] = [
            path,
            recording.imported,
            recording.transcription,
            recording.entry,
        ];
    }
    const paths = [...new Set(Object.values(selected))].sort();
    const { files, errors } = JSON.parse(
        execFileSync(
            'python3',
            ['scripts/pronunciation/check_audio.py', clips],
            {
                input: JSON.stringify(paths),
                maxBuffer: 16 * 1024 * 1024,
            }
        )
    );
    const current = {
        voices: true,
        lexiconSha256: lexiconFingerprint(senses),
        files,
        senses: Object.fromEntries(
            Object.entries(selected).sort(([a], [b]) =>
                a < b ? -1 : a > b ? 1 : 0
            )
        ),
    };
    const report = coverage(
        senses,
        reasons,
        baseline ?? current,
        current,
        errors,
        approvals
    );
    return { report, current, recordings, indexes, conflicts };
}

function verify() {
    const { values } = parseArgs({
        options: {
            approvals: { type: 'string' },
            'save-baseline': { type: 'boolean' },
        },
    });
    const baseline = readJson('temp/pronunciation/corpus/baseline.json');
    const { report, current } = assessRecordings({
        baseline,
        approvals: values.approvals && readJson(values.approvals),
    });
    if (
        !values['save-baseline'] &&
        baseline.lexiconSha256 !== current.lexiconSha256
    ) {
        report.ok = false;
        report.lexiconError =
            'Lexicon differs from the reviewed pronunciation baseline';
    }
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
    else if (values['save-baseline']) {
        writeFileSync(
            'temp/pronunciation/corpus/baseline.json',
            JSON.stringify(current, null, 2) + '\n'
        );
    }
}
if (import.meta.main) verify();
