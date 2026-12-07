'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

// Minimal browser event bus so the UMD modules' default instances are wired
// exactly the way index.html wires them in Electron.
global.window = new EventTarget();

const simulator = require('./recognition/sensorSimulator');
const receiver = require('./recognition/sensorReceiver');
const processor = require('./recognition/sensorProcessor');
const recorder = require('./recognition/gestureRecorder');
const classifier = require('./recognition/classifier');

function testBrowserGlobalExposure() {
    const context = vm.createContext({
        console,
        window: new EventTarget(),
        CustomEvent,
        EventTarget,
        URL,
        Date,
        Math,
        JSON,
        Object,
        Array,
        Number,
        String,
        Boolean,
        Error,
        setTimeout,
        clearTimeout,
        setInterval,
        clearInterval
    });
    context.globalThis = context;

    const files = [
        'config.js',
        'circleAnalysis.js',
        'sensorReceiver.js',
        'sensorProcessor.js',
        'gestureRecorder.js',
        'classifier.js',
        'sensorSimulator.js',
        'gestureStorage.js',
        'gestureAnalysis.js',
        'validationModel.js'
    ];

    files.forEach((file) => {
        const code = fs.readFileSync(path.join(__dirname, 'recognition', file), 'utf8');
        vm.runInContext(code, context, { filename: file });
    });

    assert.ok(context.thunaConfig, 'config should be exposed as a browser global');
    assert.ok(context.thunaCircleAnalysis, 'circle analysis should be exposed as a browser global');
    assert.ok(context.thunaSensorReceiver, 'receiver should be exposed as a browser global');
    assert.ok(context.thunaSensorProcessor, 'processor should be exposed as a browser global');
    assert.ok(context.thunaGestureRecorder, 'recorder should be exposed as a browser global');
    assert.ok(context.thunaClassifier, 'classifier should be exposed as a browser global');
    assert.ok(context.thunaSensorSimulator, 'simulator should be exposed as a browser global');
    assert.ok(context.thunaGestureStorage, 'gesture storage should be exposed as a browser global');
    assert.ok(context.thunaGestureAnalysis, 'gesture analysis should be exposed as a browser global');
    assert.ok(context.thunaValidationModel, 'validation model should be exposed as a browser global');
}

function dispatchRaw(sample) {
    window.dispatchEvent(new CustomEvent('thuna:sensor-raw', { detail: sample }));
}

function testDefaultEventPipeline() {
    const results = [];
    window.addEventListener('thuna:gesture-result', (event) => {
        results.push(event.detail);
    });

    processor.defaultProcessor.startCalibration(50);
    const idleSamples = simulator.generateSequenceSamples('IDLE', {
        preStillMs: 1000,
        activeMs: 0,
        postStillMs: 0,
        startTimestamp: 0
    });
    idleSamples.forEach(dispatchRaw);

    assert.equal(
        processor.defaultProcessor.getState().calibrated,
        true,
        'default processor should finish calibration through the event bus'
    );

    const yesSamples = simulator.generateSequenceSamples('YES', {
        startTimestamp: 1020,
        preStillMs: 1000
    });
    yesSamples.forEach(dispatchRaw);

    assert.equal(results.length, 1, 'event pipeline should classify exactly one recording');
    assert.equal(results[0].recognized, true, 'YES gesture should be recognized');
    assert.equal(results[0].message, classifier.MESSAGES.YES, 'YES message should be preserved');
}

function testSimulatorIngestion() {
    const state = receiver.defaultReceiver.connectSimulator();
    assert.equal(state.source, 'simulator', 'simulator mode should be available');

    const sample = simulator.generateSampleAt(0, 'IDLE', 5000);
    const result = receiver.defaultReceiver.ingestRawSample(sample, 'simulator');
    assert.equal(result.accepted, true, 'simulator samples should enter the pipeline');

    receiver.defaultReceiver.stop();
}

function testUiHelpers() {
    const payload = {
        ax: -0.0139,
        ay: 0.0132,
        az: 0.9893,
        gx: -1.6183,
        gy: 1.9847,
        gz: 0.2214,
        timestamp: 42384
    };

    const check = receiver.validateSensorPayload(payload);
    assert.equal(check.valid, true, 'verified hardware payload should validate');
    assert.equal(receiver.buildSensorEndpoint('192.168.1.50'), 'http://192.168.1.50/sensor');
}

testBrowserGlobalExposure();
testDefaultEventPipeline();
testSimulatorIngestion();
testUiHelpers();
console.log('Phase 6 pipeline checks passed.');
