'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('./recognition/gestureStorage');
const analysis = require('./recognition/gestureAnalysis');
const validation = require('./recognition/validationModel');
const classifierModule = require('./recognition/classifier');

function defaultGestureDir() {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
        'thuna', 'gesture-recordings');
}

function loadDirectory(directory, labelOverride) {
    if (!directory || !fs.existsSync(directory)) return [];

    return fs.readdirSync(directory)
        .filter((name) => /\.(json|csv)$/i.test(name))
        .sort()
        .map((name) => {
            const text = fs.readFileSync(path.join(directory, name), 'utf8');
            const recording = storage.parse(text, path.extname(name).slice(1));
            recording.name = name;
            if (labelOverride) recording.label = labelOverride;
            return recording;
        });
}

function loadRecordings() {
    const directory = path.resolve(process.env.THUNA_GESTURE_DIR || defaultGestureDir());
    assert.ok(fs.existsSync(directory),
        `Real recording directory not found: ${directory}\n` +
        'Set THUNA_GESTURE_DIR to the folder containing the 12 wristband recordings.');

    const recordings = loadDirectory(directory);
    const randomDirectory = process.env.THUNA_RANDOM_DIR
        ? path.resolve(process.env.THUNA_RANDOM_DIR)
        : null;
    const randomRecordings = randomDirectory
        ? loadDirectory(randomDirectory, 'UNCLEAR')
        : [];

    const seen = new Set(recordings.map((recording) => recording.name));
    randomRecordings.forEach((recording) => {
        if (!seen.has(recording.name)) {
            recordings.push(recording);
            seen.add(recording.name);
        }
    });

    return { directory, randomDirectory, recordings };
}

function classifyWithValidation(recordings) {
    return recordings.map((recording) => {
        const result = validation.classifyRecording(recording);
        return {
            file: recording.name,
            label: recording.label,
            recording,
            result,
            recognized: result.recognized,
            gesture: result.gesture,
            reason: result.reason,
            debug: result.debug
        };
    });
}

function classifyWithProduction(recordings) {
    const instance = classifierModule.createClassifier();
    return recordings.map((recording) => {
        const result = instance.classifyRecording(analysis.toClassifierRecording(recording));
        return {
            file: recording.name,
            label: recording.label,
            recognized: result.recognized,
            gesture: result.gesture,
            reason: result.reason,
            debug: result.debug
        };
    });
}

function countMatched(rows, label) {
    return rows.filter((row) => row.label === label &&
        row.recognized && row.gesture === label).length;
}

function countByLabel(recordings) {
    const counts = {};
    recordings.forEach((recording) => {
        counts[recording.label] = (counts[recording.label] || 0) + 1;
    });
    return counts;
}

function main() {
    const { directory, randomDirectory, recordings } = loadRecordings();
    const intentional = recordings.filter((recording) => recording.label !== 'UNCLEAR');
    const unclear = recordings.filter((recording) => recording.label === 'UNCLEAR');

    console.log('GESTURE VALIDATION — REAL WRISTBAND DATA');
    console.log('=========================================');
    console.log(`Recording folder: ${directory}`);
    if (randomDirectory) console.log(`Random-movement folder: ${randomDirectory}`);
    console.log(`Labels: ${JSON.stringify(countByLabel(recordings))}`);
    console.log(`Intentional recordings: ${intentional.length}`);
    console.log(`UNCLEAR recordings: ${unclear.length}`);
    console.log('Production classifier.js was not modified in this validation stage.');
    console.log('');

    assert.equal(intentional.length, 12,
        `Expected 12 intentional recordings, found ${intentional.length}`);

    assert.equal(countByLabel(intentional).YES, 4, 'Expected 4 YES recordings');
    assert.equal(countByLabel(intentional).NO, 3, 'Expected 3 NO recordings');
    assert.equal(countByLabel(intentional).FOOD, 5, 'Expected 5 FOOD recordings');

    const entries = intentional.map((recording) => ({
        name: recording.name,
        label: recording.label,
        metrics: analysis.analyseRecording(recording)
    }));

    entries.forEach((entry) => {
        assert.equal(entry.metrics.valid, true,
            `${entry.name} should produce valid analysis metrics`);
    });

    console.log('PER-RECORDING METRICS AND VALIDATION RESULT');
    console.log('============================================');
    const validationRows = classifyWithValidation(intentional);
    validationRows.forEach((row, index) => {
        const actual = row.recognized ? row.gesture : 'REJECT';
        const expected = row.label;
        const ok = actual === expected;
        console.log(`${ok ? 'OK  ' : 'MISS'} ${analysis.formatRecordingLine(entries[index])}`);
        console.log(`     expected=${expected} actual=${actual}` +
            (row.reason ? ` reason=${row.reason}` : ''));
    });
    console.log('');

    const summary = analysis.summariseRecordings(entries);
    console.log(analysis.formatSummary(summary));
    console.log('');

    const productionRows = classifyWithProduction(intentional);
    console.log(analysis.formatClassifierResults(productionRows));
    console.log('');
    console.log(validation.formatValidationResults(validationRows));
    console.log('');

    const yesHits = countMatched(validationRows, 'YES');
    const noHits = countMatched(validationRows, 'NO');
    const foodHits = countMatched(validationRows, 'FOOD');
    const crossLabels = validationRows.filter((row) =>
        row.recognized && row.gesture !== row.label);
    const correct = validationRows.filter((row) =>
        row.recognized ? row.gesture === row.label : false).length;

    console.log('VALIDATION ASSERTIONS');
    console.log('=====================');
    console.log(`YES recognised: ${yesHits}/4`);
    console.log(`NO recognised: ${noHits}/3`);
    console.log(`FOOD recognised: ${foodHits}/5`);
    console.log(`Correct overall: ${correct}/12`);
    console.log(`Cross-label errors: ${crossLabels.length}`);

    assert.equal(yesHits, 4, 'validation model should recognise all YES recordings');
    assert.equal(noHits, 3, 'validation model should recognise all NO recordings');
    assert.equal(foodHits, 3, 'validation model should recognise three clear FOOD recordings');
    assert.equal(correct, 10, 'validation model should be correct on 10/12 recordings');
    assert.equal(crossLabels.length, 0, 'validation model must not produce cross-label errors');

    const productionCrossLabels = productionRows.filter((row) =>
        row.recognized && row.gesture !== row.label);
    assert.equal(productionCrossLabels.length, 0,
        'production classifier baseline should not produce cross-label errors');

    console.log('');
    console.log('RANDOM MOVEMENT / UNCLEAR TEST');
    console.log('==============================');
    if (!unclear.length) {
        console.log('NOT TESTED: 0 real UNCLEAR recordings.');
        console.log(`At least ${validation.BASE_CONFIG.UNCLEAR.requiredSamples} ordinary, ` +
            'unintended movements are required.');
        console.log('No synthetic UNCLEAR measurements were generated.');
        console.log('False-positive prevention is NOT claimed.');
    } else {
        const randomRows = classifyWithValidation(unclear);
        const rejected = randomRows.filter((row) => !row.recognized).length;
        console.log(validation.formatValidationResults(randomRows));
        console.log(`UNCLEAR rejected: ${rejected}/${unclear.length}`);
        if (unclear.length >= validation.BASE_CONFIG.UNCLEAR.requiredSamples) {
            assert.equal(rejected, unclear.length,
                'all real UNCLEAR recordings should be rejected');
        } else {
            console.log(`Incomplete random set (${unclear.length}/` +
                `${validation.BASE_CONFIG.UNCLEAR.requiredSamples}); rejection is not claimed yet.`);
        }
    }

    console.log('');
    console.log('Validation model checks passed. Production classifier unchanged.');
}

main();
