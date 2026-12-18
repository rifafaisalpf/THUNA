'use strict';

const assert = require('node:assert/strict');
const config = require('./recognition/config');
const simulator = require('./recognition/sensorSimulator');
const processorModule = require('./recognition/sensorProcessor');
const recorderModule = require('./recognition/gestureRecorder');
const classifierModule = require('./recognition/classifier');

const RAD = Math.PI / 180;

function idleSample(timestamp) {
    return { ax: 0, ay: 0, az: 1, gx: 0, gy: 0, gz: 0, timestamp };
}

function anglesToAccel(rollDeg, pitchDeg) {
    const r = rollDeg * RAD;
    const p = pitchDeg * RAD;
    return {
        ax: -Math.sin(p),
        ay: Math.sin(r) * Math.cos(p),
        az: Math.cos(r) * Math.cos(p)
    };
}

function gestureSample(tSec, kind, opts, timestamp) {
    const amp = opts.amplitude;
    const freq = opts.frequency;
    const omega = 2 * Math.PI * freq;
    let roll = 0;
    let pitch = 0;
    let gx = 0;
    let gy = 0;
    let gz = 0;

    if (kind === 'YES') {
        pitch = amp * Math.sin(omega * tSec);
        gy = amp * omega * Math.cos(omega * tSec);
        roll = opts.coupling * amp * Math.sin(omega * tSec);
        gx = opts.coupling * amp * omega * Math.cos(omega * tSec);
    } else if (kind === 'NO') {
        const yaw = amp * Math.sin(omega * tSec);
        gz = amp * omega * Math.cos(omega * tSec); // d(yaw)/dt, deg/s
        pitch = opts.coupling * amp * Math.sin(omega * tSec);
        gy = opts.coupling * amp * omega * Math.cos(omega * tSec);
        roll = opts.coupling * 0.5 * amp * Math.sin(omega * tSec);
        gx = opts.coupling * 0.5 * amp * omega * Math.cos(omega * tSec);
    } else if (kind === 'FOOD') {
        // Repeated up/down pitch movement; the cycle count comes from opts.
        // Real FOOD recordings reach the MPU6050 gyro-Y limit on every sweep,
        // so the synthetic gyro signal is scaled to that observed level while
        // `opts.frequency` still controls the number of cycles.
        pitch = amp * Math.sin(omega * tSec);
        gy = 250 * Math.cos(omega * tSec);
        roll = (opts.coupling || 0) * amp * Math.sin(omega * tSec);
        gx = (opts.coupling || 0) * amp * Math.cos(omega * tSec);
    } else if (kind === 'FOOD_IRREGULAR') {
        // Three up/down cycles with uneven timing: two quick cycles followed
        // by one slow cycle. The count stays in the FOOD band, but the rhythm
        // check must reject it as ambiguous.
        const phase = Math.max(0, Math.min(1, tSec / opts.activeSec));
        const split = opts.split === undefined ? 0.3 : opts.split;
        let cyclePos;
        let cycleRate;
        if (phase < split) {
            cyclePos = phase / split * 2;
            cycleRate = 2 / split;
        } else {
            cyclePos = 2 + (phase - split) / (1 - split);
            cycleRate = 1 / (1 - split);
        }
        const angle = 2 * Math.PI * cyclePos;
        const rate = 2 * Math.PI * cycleRate / opts.activeSec;
        pitch = amp * Math.sin(angle);
        // Same gyro-Y saturation seen in the real FOOD logs; the uneven phase
        // timing is what this case is meant to reject.
        gy = 250 * Math.cos(angle);
        roll = (opts.coupling || 0) * amp * Math.sin(angle);
        gx = (opts.coupling || 0) * amp * 250 * Math.cos(angle);
    } else if (kind === 'CIRCLE') {
        const turns = opts.turns === undefined ? 1 : opts.turns;
        const direction = opts.direction === undefined ? 1 : opts.direction;
        const rate = 2 * Math.PI * turns / opts.activeSec;
        const angle = rate * tSec;
        roll = amp * Math.cos(angle);
        pitch = direction * amp * Math.sin(angle);
        gx = -amp * rate * Math.sin(angle);
        gy = direction * amp * rate * Math.cos(angle);
    } else if (kind === 'ONE_SWEEP') {
        const halfPi = Math.PI / 2;
        pitch = amp * Math.sin(halfPi * tSec / opts.activeSec);
        gy = amp * halfPi / opts.activeSec * Math.cos(halfPi * tSec / opts.activeSec);
    }

    return Object.assign(anglesToAccel(roll, pitch), {
        gx,
        gy,
        gz,
        timestamp
    });
}

function buildSequence(kind, opts) {
    const step = opts.stepMs || 20;
    const pre = opts.preStillMs === undefined ? 1000 : opts.preStillMs;
    const post = opts.postStillMs === undefined ? 2500 : opts.postStillMs;
    const activeMs = opts.activeMs;
    const start = 2000;
    const samples = [];

    for (let elapsed = 0; elapsed <= pre + activeMs + post; elapsed += step) {
        const timestamp = start + elapsed;
        if (elapsed < pre || elapsed > pre + activeMs) {
            samples.push(idleSample(timestamp));
        } else {
            samples.push(gestureSample((elapsed - pre) / 1000, kind, opts, timestamp));
        }
    }
    return samples;
}

function runPipeline(samples) {
    const processor = processorModule.createSensorProcessor();
    const recorder = recorderModule.createGestureRecorder();
    const classifier = classifierModule.createClassifier();
    const results = [];

    processor.startCalibration(50);
    for (let i = 0; i < 60; i++) {
        processor.processSample(idleSample(i * 20));
    }
    assert.equal(processor.getState().calibrated, true, 'calibration should complete');

    recorder.onRecordingComplete((recording) => {
        results.push(classifier.classifyRecording(recording));
    });

    samples.forEach((raw) => {
        const frame = processor.processSample(raw);
        if (frame) recorder.processFrame(frame);
    });

    return results;
}

function classify(kind, opts) {
    const results = runPipeline(buildSequence(kind, opts));
    assert.equal(results.length, 1, `${kind} should produce exactly one recording`);
    return results[0];
}

function testConfigurableStartThreshold() {
    const custom = recorderModule.createGestureRecorder({
        ADAPTIVE_START: false,
        START_DPS: 15
    });

    function frame(timestamp, motion) {
        return { timestamp, motion, roll: 0, pitch: 0, yaw: 0 };
    }

    for (let t = 0; t <= 900; t += 20) custom.processFrame(frame(t, 0));
    assert.equal(custom.getState().status, 'READY', 'recorder should arm after 800 ms stillness');
    custom.processFrame(frame(920, 20));
    assert.equal(custom.getState().state, 'ACTIVE', 'custom START_DPS 15 should start at 20 deg/s');

    const strict = recorderModule.createGestureRecorder({ ADAPTIVE_START: false, START_DPS: 30 });
    for (let t = 0; t <= 900; t += 20) strict.processFrame(frame(t, 0));
    strict.processFrame(frame(920, 20));
    assert.equal(strict.getState().state, 'IDLE', 'default START_DPS 30 should ignore 20 deg/s');
}

function testAdaptiveStartThreshold() {
    const recorder = recorderModule.createGestureRecorder();
    const base = { roll: 0, pitch: 0, yaw: 0, motion: 0 };

    recorder.processFrame(Object.assign({ timestamp: 0 }, base, { calibrated: false, restNoise: 3 }));
    assert.equal(recorder.getState().startDps, 30, 'uncalibrated frames use the fixed START_DPS');

    recorder.processFrame(Object.assign({ timestamp: 20 }, base, { calibrated: true, restNoise: 2 }));
    assert.equal(recorder.getState().startDps, 20, 'quiet sensor clamps to MIN_START_DPS');

    recorder.processFrame(Object.assign({ timestamp: 40 }, base, { calibrated: true, restNoise: 9 }));
    assert.equal(recorder.getState().startDps, 30, 'noisy sensor clamps to START_DPS');

    const tuned = recorderModule.createGestureRecorder({
        START_DPS: 25,
        MIN_START_DPS: 18,
        START_NOISE_MULTIPLIER: 2
    });
    tuned.processFrame(Object.assign({ timestamp: 0 }, base, { calibrated: true, restNoise: 8 }));
    assert.equal(tuned.getState().startDps, 18, 'custom minimum applies');
    tuned.processFrame(Object.assign({ timestamp: 20 }, base, { calibrated: true, restNoise: 20 }));
    assert.equal(tuned.getState().startDps, 25, 'custom upper bound applies');
}

function testRestNoiseEstimate() {
    const processor = processorModule.createSensorProcessor();
    processor.startCalibration(50);
    for (let i = 0; i < 50; i++) {
        processor.processSample({
            ax: 0, ay: 0, az: 1,
            gx: 2 * Math.sin(i),
            gy: 1.5 * Math.cos(i),
            gz: 0.8 * Math.sin(2 * i),
            timestamp: i * 20
        });
    }
    assert.ok(processor.getState().restNoise > 0.1, 'resting gyro noise should be estimated');
}

function testSmallYesWithCoupling() {
    const result = classify('YES', {
        amplitude: 14,
        frequency: 1.25,
        coupling: 0.55,
        activeMs: 2000
    });
    assert.equal(result.recognized, true, `small YES with coupling should be recognised: ${result.reason}`);
    assert.equal(result.gesture, 'YES');
}

function testSmallNoWithCoupling() {
    const result = classify('NO', {
        amplitude: 12,
        frequency: 1.25,
        coupling: 0.55,
        activeMs: 2000
    });
    assert.equal(result.recognized, true, `small NO with coupling should be recognised: ${result.reason}`);
    assert.equal(result.gesture, 'NO');
}

function circleOptions(direction, turns) {
    const activeMs = Math.round((turns / 0.85) * 1000);
    return {
        amplitude: 24,
        direction,
        turns,
        coupling: 0,
        activeMs,
        activeSec: activeMs / 1000
    };
}

function testOneCompleteCircleIsWashroom() {
    for (const direction of [1, -1]) {
        const result = classify('CIRCLE', circleOptions(direction, 1));
        assert.equal(result.recognized, true,
            `one ${direction > 0 ? 'anticlockwise' : 'clockwise'} circle should be WASHROOM: ${result.reason}`);
        assert.equal(result.gesture, 'WASHROOM');
        assert.equal(result.metrics.circle.completedTurns, 1);
    }
}

function testMultipleCirclesAreNotWashroom() {
    for (const turns of [1.7, 2, 3]) {
        const result = classify('CIRCLE', circleOptions(1, turns));
        assert.equal(result.recognized, false, `${turns} circles must not be WASHROOM`);
        assert.notEqual(result.gesture, 'WASHROOM');
    }
}

function foodOptions(cycles, frequency, amplitude) {
    return {
        amplitude: amplitude === undefined ? 22 : amplitude,
        frequency,
        coupling: 0.05,
        activeMs: Math.round((cycles / frequency) * 1000)
    };
}

function assertFood(result, label) {
    assert.equal(result.recognized, true, `${label} should be FOOD: ${result.reason}`);
    assert.equal(result.gesture, 'FOOD', `${label} should classify as FOOD, got ${result.gesture}`);
    assert.equal(result.message, 'I NEED FOOD');
    assert.notEqual(result.gesture, 'YES', `${label} must not fall through to YES`);
    const food = result.metrics.food;
    assert.ok(food.cycles >= config.DEFAULT_CLASSIFIER_THRESHOLDS.FOOD_MIN_CYCLES &&
        food.cycles <= config.DEFAULT_CLASSIFIER_THRESHOLDS.FOOD_MAX_CYCLES,
        `${label} cycles ${food.cycles} should sit in the allowed band`);
    assert.ok(typeof food.confidence === 'number' && food.confidence >=
        config.DEFAULT_CLASSIFIER_THRESHOLDS.FOOD_MIN_CONFIDENCE,
        `${label} confidence ${food.confidence} should pass the configured minimum`);
}

function testThreeFoodMovementsAccepted() {
    assertFood(classify('FOOD', foodOptions(3, 2.0)), 'three up/down movements');
}

function testTwoFoodMovementsAccepted() {
    // A little short of the nominal target must still be accepted: natural
    // performance varies and the whole pattern is what matters.
    assertFood(classify('FOOD', foodOptions(2, 2.0)), 'two up/down movements');
}

function testTwoAndAHalfFoodMovementsAccepted() {
    assertFood(classify('FOOD', foodOptions(2.5, 2.0)), '2.5 up/down movements');
}

function testThreeAndAHalfFoodMovementsAccepted() {
    assertFood(classify('FOOD', foodOptions(3.5, 2.0)), '3.5 up/down movements');
}

function testFourFoodMovementsAccepted() {
    assertFood(classify('FOOD', foodOptions(4, 2.0)), 'four up/down movements');
}

function testFoodAcceptsVariedSpeedAndAmplitude() {
    // Slower, faster, weaker and stronger performances of the same pattern.
    assertFood(classify('FOOD', foodOptions(3, 1.4)), 'slower FOOD');
    assertFood(classify('FOOD', foodOptions(3, 2.6)), 'faster FOOD');
    assertFood(classify('FOOD', foodOptions(3, 2.0, 12)), 'weaker FOOD');
    assertFood(classify('FOOD', foodOptions(3, 2.0, 40)), 'stronger FOOD');
}

function testTwoCycleYesIsNotFood() {
    const result = classify('YES', {
        amplitude: 26,
        frequency: 1.25,
        coupling: 0.05,
        activeMs: 1600
    });
    assert.equal(result.recognized, true, `2 slow cycles should remain YES: ${result.reason}`);
    assert.equal(result.gesture, 'YES');
    assert.notEqual(result.gesture, 'FOOD');
}

function testSlowThreeCycleYesIsNotFood() {
    // Three cycles at 1.0 Hz is inside the YES cycle-count range but slower
    // than the FOOD frequency band, so it must remain YES.
    const result = classify('YES', {
        amplitude: 26,
        frequency: 1.0,
        coupling: 0.05,
        activeMs: 3000
    });
    assert.equal(result.recognized, true,
        `slow 3-cycle nod should remain YES: ${result.reason}`);
    assert.equal(result.gesture, 'YES');
    assert.notEqual(result.gesture, 'FOOD');
}

function testOneFoodMovementRejected() {
    const result = classify('FOOD', foodOptions(1, 2.0));
    assert.equal(result.recognized, false,
        `a single up/down movement is incomplete and must not be FOOD: ${result.reason}`);
    assert.notEqual(result.gesture, 'FOOD');
}

function testFiveFastCyclesAreNotFood() {
    // More than the allowed 2-4 band is outside the FOOD pattern, and it also
    // exceeds the YES cycle limit, so it must be rejected.
    const result = classify('FOOD', foodOptions(5, 2.0));
    assert.equal(result.recognized, false,
        `five fast cycles must not be FOOD: ${result.reason}`);
    assert.notEqual(result.gesture, 'FOOD');
    assert.notEqual(result.gesture, 'YES');
}

function testIrregularThreeCycleFoodRejected() {
    // Uneven rhythm is a different failure mode from cycle count: the count is
    // fine, but two rush-then-pause cycles are not steady enough to be FOOD.
    const activeMs = 2400;
    const result = classify('FOOD_IRREGULAR', {
        amplitude: 22,
        coupling: 0.05,
        activeMs,
        activeSec: activeMs / 1000,
        split: 0.3
    });
    assert.equal(result.recognized, false,
        `irregular three-cycle movement must be ambiguous: ${result.reason}`);
    assert.notEqual(result.gesture, 'FOOD');
    assert.notEqual(result.gesture, 'YES');
}

function buildTapSequence(firstDps, secondDps, options) {
    const opts = options || {};
    const stepMs = 20;
    const preStillMs = opts.preStillMs === undefined ? 1000 : opts.preStillMs;
    const postStillMs = opts.postStillMs === undefined ? 1600 : opts.postStillMs;
    const tapMs = opts.tapMs === undefined ? 100 : opts.tapMs;
    const gapMs = opts.gapMs === undefined ? 340 : opts.gapMs;
    const start = 2000;
    const totalMs = preStillMs + tapMs + gapMs + tapMs + postStillMs;
    const samples = [];

    for (let elapsed = 0; elapsed <= totalMs; elapsed += stepMs) {
        const sample = idleSample(start + elapsed);
        const firstTapStart = preStillMs;
        const firstTapEnd = firstTapStart + tapMs;
        const secondTapStart = firstTapEnd + gapMs;
        const secondTapEnd = secondTapStart + tapMs;

        if (elapsed >= firstTapStart && elapsed < firstTapEnd) {
            sample.gy = firstDps;
        } else if (elapsed >= secondTapStart && elapsed < secondTapEnd) {
            sample.gy = secondDps;
        }
        samples.push(sample);
    }
    return samples;
}

function testTwoGentleTapsIsHelp() {
    const results = runPipeline(buildTapSequence(120, 110));
    assert.equal(results.length, 1, 'two taps should produce one recording');
    assert.equal(results[0].recognized, true,
        `two gentle taps should be HELP: ${results[0].reason}`);
    assert.equal(results[0].gesture, 'HELP');
    assert.equal(results[0].metrics.help.tapCount, 2);
    assert.equal(results[0].metrics.help.gapsOk, true);
}

function testSingleTapIsNotHelp() {
    const results = runPipeline(buildTapSequence(120, 0));
    assert.equal(results.length, 0, 'a single tap is too short to communicate');
}

function testHelpTapGapRejectedWhenTooWide() {
    const results = runPipeline(buildTapSequence(120, 110, { gapMs: 900 }));
    if (results.length) {
        assert.notEqual(results[0].gesture, 'HELP',
            'taps separated by more than the allowed gap must not be HELP');
    }
}

function testRandomMovementRejected() {
    const result = classify('ONE_SWEEP', {
        amplitude: 35,
        frequency: 1,
        coupling: 0,
        activeSec: 0.4,
        activeMs: 400
    });
    assert.equal(result.recognized, false, 'single sweep must not trigger communication');
    assert.ok(result.reason && result.reason.length > 0, 'rejection reason should be present');
}

function testUnclearRejected() {
    const sim = simulator.createSensorSimulator({ noise: false });
    const samples = sim.generateSequenceSamples('UNCLEAR', {
        preStillMs: 1000,
        activeMs: 1500,
        postStillMs: 2500,
        startTimestamp: 2000
    });
    const results = runPipeline(samples);
    assert.equal(results.length, 1, 'unclear movement should produce one recording');
    assert.equal(results[0].recognized, false, `unclear movement must be rejected: ${results[0].reason}`);
}

function testDiagnostics() {
    const result = classify('NO', {
        amplitude: 12,
        frequency: 1.25,
        coupling: 0.55,
        activeMs: 2000
    });
    assert.ok(result.diagnostics, 'diagnostics should be present');
    assert.ok(Array.isArray(result.diagnostics.checks), 'checks array should be present');
    assert.ok(result.diagnostics.ranges.yaw > 0, 'yaw range should be reported');
    assert.ok(result.diagnostics.swingThresholds.yaw > 0, 'relative swing threshold should be reported');
    assert.ok(result.diagnostics.circle, 'shared circle diagnostics should be reported');
    assert.ok(result.diagnostics.cycles && typeof result.diagnostics.cycles.food === 'number',
        'FOOD cycle diagnostics should be reported');
    assert.ok(result.diagnostics.confidence &&
        typeof result.diagnostics.confidence.food === 'number',
        'FOOD confidence should be reported in diagnostics');
    assert.ok(result.metrics.food.confidenceFactors &&
        typeof result.metrics.food.confidenceFactors.count === 'number',
        'FOOD confidence factors should be reported');
}

testConfigurableStartThreshold();
testAdaptiveStartThreshold();
testRestNoiseEstimate();
testSmallYesWithCoupling();
testSmallNoWithCoupling();
testOneCompleteCircleIsWashroom();
testMultipleCirclesAreNotWashroom();
testThreeFoodMovementsAccepted();
testTwoFoodMovementsAccepted();
testTwoAndAHalfFoodMovementsAccepted();
testThreeAndAHalfFoodMovementsAccepted();
testFourFoodMovementsAccepted();
testFoodAcceptsVariedSpeedAndAmplitude();
testTwoCycleYesIsNotFood();
testSlowThreeCycleYesIsNotFood();
testOneFoodMovementRejected();
testFiveFastCyclesAreNotFood();
testIrregularThreeCycleFoodRejected();
testTwoGentleTapsIsHelp();
testSingleTapIsNotHelp();
testHelpTapGapRejectedWhenTooWide();
testRandomMovementRejected();
testUnclearRejected();
testDiagnostics();

console.log('THUNA configuration:', JSON.stringify(config.THUNA_CONFIG, null, 2));
console.log('Phase 7 tolerance checks passed.');
