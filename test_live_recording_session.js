'use strict';

/**
 * Verifies that a live recording session preserves the complete sensor
 * time-series (timestamps, raw accelerometer/gyroscope channels and fused
 * orientation) and that the saved file can be retrieved later as JSON or CSV.
 *
 * The test uses the same gestureStorage module that the desktop recording
 * session uses, so it exercises the real persistence path without Electron.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('./recognition/gestureStorage');

const START_TIMESTAMP = 5000;
const SAMPLE_INTERVAL_MS = 20;

function buildFrameSeries() {
    const samples = [];

    for (let index = 0; index < 120; index += 1) {
        const timestamp = START_TIMESTAMP + index * SAMPLE_INTERVAL_MS;
        samples.push({
            timestamp,
            elapsedMs: timestamp - START_TIMESTAMP,
            ax: 0.1 + index * 0.001,
            ay: -0.2 + index * 0.002,
            az: 1 - index * 0.001,
            gx: 12.5 - index * 0.05,
            gy: -8.25 + index * 0.04,
            gz: 3.75 + index * 0.03,
            roll: 1.5 + index * 0.1,
            pitch: -2.25 + index * 0.08,
            yaw: 0.5 + index * 0.12,
            motion: 10 + index * 0.2
        });
    }

    return samples;
}

function assertCompleteRecording(recording, expected) {
    const lastIndex = expected.length - 1;

    assert.equal(recording.label, 'FOOD');
    assert.equal(recording.source, 'esp32');
    assert.equal(recording.endpoint, 'http://192.168.1.50/sensor');
    assert.equal(recording.sampleCount, expected.length);
    assert.equal(recording.samples.length, expected.length);

    recording.samples.forEach((sample, index) => {
        const source = expected[index];
        storage.SAMPLE_FIELDS.forEach((field) => {
            assert.equal(
                sample[field],
                source[field],
                `${field} changed at sample ${index}`
            );
        });
    });

    assert.equal(recording.samples[0].timestamp, expected[0].timestamp);
    assert.equal(recording.samples[lastIndex].timestamp, expected[lastIndex].timestamp);
    assert.equal(recording.samples[0].elapsedMs, 0);
    assert.equal(
        recording.samples[lastIndex].elapsedMs,
        expected[lastIndex].timestamp - expected[0].timestamp
    );
    assert.equal(recording.durationMs, expected[lastIndex].timestamp - expected[0].timestamp);
    assert.equal(Object.prototype.hasOwnProperty.call(recording, 'foodDirection'), false,
        'obsolete FOOD metadata must not be stored');
    assert.equal(Object.prototype.hasOwnProperty.call(recording, 'foodCircleCount'), false,
        'obsolete FOOD metadata must not be stored');
}

function roundTrip(format) {
    const directory = path.join(
        os.tmpdir(),
        'thuna-live-recording-test',
        `${format}-${Date.now()}-${process.pid}`
    );
    fs.mkdirSync(directory, { recursive: true });

    const expected = buildFrameSeries();
    const recording = storage.buildRecording('FOOD', expected, {
        source: 'esp32',
        endpoint: 'http://192.168.1.50/sensor',
        startedAt: new Date().toISOString()
    });

    assertCompleteRecording(recording, expected);

    const name = storage.uniqueFilename('FOOD', format, (candidate) =>
        fs.existsSync(path.join(directory, candidate)));
    const content = format === 'csv' ? storage.toCsv(recording) : storage.toJson(recording);
    const file = path.join(directory, name);
    fs.writeFileSync(file, content, 'utf8');

    const retrieved = storage.parse(fs.readFileSync(file, 'utf8'), format);
    assertCompleteRecording(retrieved, expected);

    console.log(`Live recording ${format.toUpperCase()} round-trip passed: ${name}`);
}

function main() {
    roundTrip('json');
    roundTrip('csv');
    console.log('Live recording session storage checks passed.');
}

main();
