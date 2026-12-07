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
        'Set THUNA_GESTURE_DIR to the folder containing the wristband recordings.');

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
        assert.equal(typeof result.recognized, 'boolean',
            `${recording.name} should report a boolean recognition result`);
        if (result.recognized) {
            assert.ok(['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP'].includes(result.gesture),
                `${recording.name} should report a recognised gesture label`);
        } else {
            assert.ok(result.reason && result.reason.length > 0,
                `${recording.name} should explain a rejection`);
        }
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

function countByLabel(recordings) {
    const counts = {};
    recordings.forEach((recording) => {
        counts[recording.label] = (counts[recording.label] || 0) + 1;
    });
    return counts;
}

function summariseProduction(rows) {
    const labels = Array.from(new Set(rows.map((row) => row.label))).sort();
    labels.forEach((label) => {
        const group = rows.filter((row) => row.label === label);
        const actual = {};
        group.forEach((row) => {
            const outcome = row.recognized ? row.gesture : 'REJECT';
            actual[outcome] = (actual[outcome] || 0) + 1;
        });
        const correct = group.filter((row) => row.recognized && row.gesture === label).length;
        const rejected = group.filter((row) => !row.recognized).length;
        const cross = group.filter((row) => row.recognized && row.gesture !== label).length;
        console.log(`${label}: ${group.length} recording(s), correct=${correct}, ` +
            `rejected=${rejected}, cross-label=${cross}, actual=${JSON.stringify(actual)}`);
    });

    const yesFoodConfusion = rows.filter((row) =>
        (row.label === 'YES' && row.gesture === 'FOOD') ||
        (row.label === 'FOOD' && row.gesture === 'YES')).length;
    console.log(`YES<->FOOD confusion: ${yesFoodConfusion}`);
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
    console.log('Production classifier.js is evaluated as shipped; this report does not tune it.');
    console.log('');

    const entries = intentional.map((recording) => ({
        name: recording.name,
        label: recording.label,
        metrics: analysis.analyseRecording(recording)
    }));

    entries.forEach((entry) => {
        assert.equal(entry.metrics.valid, true,
            `${entry.name} should produce valid analysis metrics`);
    });

    console.log('PER-RECORDING METRICS');
    console.log('=====================');
    entries.forEach((entry) => {
        console.log(analysis.formatRecordingLine(entry));
    });
    console.log('');

    const productionRows = classifyWithProduction(intentional);
    console.log('PRODUCTION CLASSIFIER RESULTS');
    console.log('=============================');
    console.log(analysis.formatClassifierResults(productionRows));
    console.log('');
    console.log('PRODUCTION CONFUSION (actual dataset counts)');
    console.log('===========================================');
    summariseProduction(productionRows);
    console.log('');

    const validationRows = classifyWithValidation(intentional);
    console.log('SEPARATE VALIDATION MODEL RESULTS (INFORMATIONAL ONLY)');
    console.log('=====================================================');
    console.log(validation.formatValidationResults(validationRows));
    console.log('validationModel.js is a candidate model from an earlier dataset;');
    console.log('no recognition accuracy is asserted for it here.');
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
    console.log('Validation report checks passed. No FOOD accuracy claim is made until new FOOD recordings are collected.');
}

main();
