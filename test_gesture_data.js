'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('./recognition/gestureStorage');
const analysis = require('./recognition/gestureAnalysis');
const simulator = require('./recognition/sensorSimulator');
const processorModule = require('./recognition/sensorProcessor');
const classifierModule = require('./recognition/classifier');

function idleSample(timestamp) {
    return { ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0, timestamp };
}

/** Build a saved-recording-shaped object from the existing simulator + processor. */
function makeRecording(label, directory, format, attempt) {
    const sim = simulator.createSensorSimulator({ noise: true });
    const processor = processorModule.createSensorProcessor();

    processor.startCalibration(50);
    for (let i = 0; i < 60; i++) {
        processor.processSample(idleSample(i * 20));
    }
    assert.equal(processor.getState().calibrated, true, 'processor should calibrate');

    const rawSamples = sim.generateSequenceSamples(label, {
        preStillMs: 1000,
        activeMs: label === 'FOOD'
            ? simulator.FOOD_ACTIVE_MS
            : (label === 'UNCLEAR' ? 1500 : 2000 + attempt * 120),
        postStillMs: 2500,
        startTimestamp: 2000
    });

    const samples = [];
    rawSamples.forEach((raw) => {
        const frame = processor.processSample(raw);
        if (!frame) return;
        samples.push({
            timestamp: frame.timestamp,
            elapsedMs: 0,
            ax: frame.raw.ax,
            ay: frame.raw.ay,
            az: frame.raw.az,
            gx: frame.raw.gx,
            gy: frame.raw.gy,
            gz: frame.raw.gz,
            roll: frame.roll,
            pitch: frame.pitch,
            yaw: frame.yaw,
            motion: frame.motion
        });
    });

    const recording = storage.buildRecording(label, samples, {
        source: 'simulator',
        endpoint: 'simulator://local',
        startedAt: new Date().toISOString()
    });

    const name = storage.uniqueFilename(label, format, (candidate) =>
        fs.existsSync(path.join(directory, candidate)));
    const content = format === 'csv' ? storage.toCsv(recording) : storage.toJson(recording);
    fs.writeFileSync(path.join(directory, name), content, 'utf8');
    recording.name = name;
    return recording;
}

function loadRecordings(directory) {
    const files = fs.readdirSync(directory)
        .filter((name) => /\.(json|csv)$/i.test(name))
        .sort();

    assert.ok(files.length > 0, `no recordings found in ${directory}`);

    return files.map((name) => {
        const text = fs.readFileSync(path.join(directory, name), 'utf8');
        const recording = storage.parse(text, path.extname(name).slice(1));
        recording.name = name;
        return recording;
    });
}

function testStorageRoundTrip(recording) {
    const json = storage.toJson(recording);
    const csv = storage.toCsv(recording);

    const fromJson = storage.parse(json, 'json');
    const fromCsv = storage.parse(csv, 'csv');

    assert.equal(fromJson.label, recording.label);
    assert.equal(fromCsv.label, recording.label);
    assert.equal(fromJson.sampleCount, recording.sampleCount);
    assert.equal(fromCsv.sampleCount, recording.sampleCount);
    assert.ok(Math.abs(fromCsv.durationMs - recording.durationMs) < 1,
        'CSV round-trip should preserve duration');
}

function testUniqueFilename() {
    const used = new Set();
    const first = storage.uniqueFilename('YES', 'json', (name) => used.has(name));
    used.add(first);
    const second = storage.uniqueFilename('YES', 'json', (name) => used.has(name));
    assert.notEqual(first, second, 'uniqueFilename must not overwrite an existing file');
}

function classifyRecordings(recordings) {
    const instance = classifierModule.createClassifier();
    const results = [];

    instance.onResult((result) => results.push(result));
    recordings.forEach((recording) => {
        instance.classifyRecording(analysis.toClassifierRecording(recording));
    });

    return results;
}

function testClassifierAgainstRecordings(recordings) {
    const results = classifyRecordings(recordings);

    results.forEach((result, index) => {
        const recording = recordings[index];
        if (recording.label === 'UNCLEAR') {
            assert.equal(result.recognized, false,
                `UNCLEAR recording ${recording.name} should be rejected`);
        } else {
            assert.equal(result.recognized, true,
                `${recording.label} recording ${recording.name} was rejected: ${result.reason}`);
            assert.equal(result.gesture, recording.label,
                `${recording.name} should classify as ${recording.label}`);
        }
    });

    const rows = results.map((result, index) => ({
        file: recordings[index].name,
        label: recordings[index].label,
        recognized: result.recognized,
        gesture: result.gesture,
        reason: result.reason,
        debug: result.debug
    }));

    console.log(analysis.formatClassifierResults(rows));
}

function testLabelCoverage(recordings) {
    const sample = recordings.find((recording) => recording.label === 'YES');
    assert.ok(sample, 'a base recording is required for the label-coverage check');
    const metrics = analysis.analyseRecording(sample);

    // The analysis summary used to hard-code a fixed label set and silently
    // drop every other label. WASHROOM, HELP and any future label must be
    // counted and printed.
    const entries = [
        { name: 'WASHROOM_synthetic.json', label: 'WASHROOM', metrics },
        { name: 'HELP_synthetic.json', label: 'HELP', metrics },
        { name: 'CUSTOM_synthetic.json', label: 'CUSTOM', metrics }
    ];
    const summary = analysis.summariseRecordings(entries);

    entries.forEach((entry) => {
        assert.equal(summary.groups[entry.label].count, 1,
            `${entry.label} should be summarised instead of filtered out`);
    });

    const text = analysis.formatSummary(summary);
    assert.ok(text.includes('I WANT TO GO TO THE WASHROOM (1 recording)'),
        'the WASHROOM display name should appear in the summary');
    assert.ok(text.includes('HELP (1 recording)'),
        'HELP should appear in the summary');
    assert.ok(text.includes('CUSTOM (1 recording)'),
        'dynamically added labels should appear in the summary');
}

function testAnalysis(recordings) {
    const entries = recordings.map((recording) => ({
        name: recording.name,
        label: recording.label,
        metrics: analysis.analyseRecording(recording)
    }));

    entries.forEach((entry) => {
        assert.equal(entry.metrics.valid, true,
            `${entry.name} should produce valid analysis metrics`);
        assert.ok(entry.metrics.dominantRange > 0, `${entry.name} should have movement`);
    });

    const summary = analysis.summariseRecordings(entries);
    ['YES', 'NO', 'FOOD'].forEach((label) => {
        assert.equal(summary.proposals[label].available, true,
            `${label} should produce proposed ranges from recordings`);
    });

    console.log('');
    console.log(analysis.formatSummary(summary));
    console.log('');

    entries.forEach((entry) => {
        console.log(
            `${entry.name} | ${entry.label} | dominant=${entry.metrics.dominantAxis} ` +
            `range=${entry.metrics.dominantRange.toFixed(1)}° ` +
            `cross=${entry.metrics.crossAxisRatio.toFixed(2)} ` +
            `cycles=${entry.metrics.cycles[entry.metrics.dominantAxis].toFixed(2)} ` +
            `turns=${entry.metrics.circle.turns.toFixed(2)} ` +
            `duration=${entry.metrics.durationMs.toFixed(0)}ms`
        );
    });
}

function main() {
    const supplied = process.env.THUNA_GESTURE_DIR;
    let directory;
    let recordings;

    if (supplied) {
        directory = path.resolve(supplied);
        recordings = loadRecordings(directory);
        console.log(`GESTURE RECORDING TEST — using supplied recordings in ${directory}`);
    } else {
        directory = path.join(os.tmpdir(), 'thuna-gesture-data', `demo-${Date.now()}-${process.pid}`);
        fs.mkdirSync(directory, { recursive: true });
        makeRecording('YES', directory, 'json', 0);
        makeRecording('YES', directory, 'csv', 1);
        makeRecording('NO', directory, 'json', 0);
        makeRecording('NO', directory, 'csv', 1);
        makeRecording('FOOD', directory, 'json', 0);
        makeRecording('FOOD', directory, 'csv', 1);
        makeRecording('UNCLEAR', directory, 'json', 0);
        makeRecording('UNCLEAR', directory, 'csv', 1);
        recordings = loadRecordings(directory);
        console.log(`GESTURE RECORDING TEST — generated simulator recordings in ${directory}`);
        console.log('Replace these with real wristband recordings via the app recording lab.');
    }

    testStorageRoundTrip(recordings[0]);
    testUniqueFilename();
    testLabelCoverage(recordings);
    testAnalysis(recordings);
    testClassifierAgainstRecordings(recordings);
    console.log('');
    console.log('Gesture recording/analysis checks passed.');
}

main();
