'use strict';

/**
 * Unit checks for the data-driven gesture reference profiles.
 *
 * These tests use synthetic recordings with known shapes so they run without
 * the operator's private dataset. When the real recording directory exists,
 * the module is also exercised read-only against it to prove that analysis does
 * not modify or delete any stored recording.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('./recognition/gestureStorage');
const profiles = require('./recognition/gestureProfiles');

const SAMPLE_INTERVAL_MS = 20;

function makeRecording(name, label, kind, count) {
    const n = count || 40;
    const samples = [];

    for (let i = 0; i < n; i += 1) {
        const t = n === 1 ? 0 : i / (n - 1);
        let roll = 0;
        let pitch = 0;
        let yaw = 0;
        let gx = 0;
        let gy = 0;
        let gz = 0;

        if (kind === 'yes') {
            roll = 60 * Math.sin(2 * Math.PI * 2 * t);
            gx = 300 * Math.cos(2 * Math.PI * 2 * t);
        } else if (kind === 'washroom') {
            const angle = 2 * Math.PI * t;
            roll = 40 * Math.cos(angle);
            pitch = 40 * Math.sin(angle);
            gx = 200 * Math.cos(angle + Math.PI / 2);
            gy = 200 * Math.sin(angle + Math.PI / 2);
        } else if (kind === 'no') {
            yaw = 70 * Math.sin(2 * Math.PI * 3 * t);
            gz = 350 * Math.cos(2 * Math.PI * 3 * t);
        }

        samples.push({
            timestamp: 1000 + i * SAMPLE_INTERVAL_MS,
            elapsedMs: i * SAMPLE_INTERVAL_MS,
            ax: 0.1,
            ay: -0.2,
            az: 1,
            gx,
            gy,
            gz,
            roll,
            pitch,
            yaw,
            motion: Math.sqrt(gx * gx + gy * gy + gz * gz)
        });
    }

    return {
        name,
        label,
        samples,
        durationMs: (n - 1) * SAMPLE_INTERVAL_MS
    };
}

// ---------------------------------------------------------------------------
// Basic numeric helpers
// ---------------------------------------------------------------------------

assert.equal(profiles.dtwDistance([1, 2, 3], [1, 2, 3]), 0,
    'DTW distance of identical series must be zero');

assert.ok(profiles.dtwDistance([0, 0, 0], [1, 1, 1]) > 0,
    'DTW distance of different series must be positive');

const normalised = profiles.normalizeSeries([10, 20, 30]);
assert.deepEqual(normalised, [0, 0.5, 1],
    'normalizeSeries must map the observed range to [0, 1]');

assert.deepEqual(profiles.normalizeSeries([5, 5, 5]), [0, 0, 0],
    'normalizeSeries must return zeros for a constant series');

const resampled = profiles.resampleLinear([0, 10], 5);
assert.equal(resampled.length, 5, 'resampleLinear must honour the target length');
assert.equal(resampled[0], 0, 'resampleLinear must keep the first sample');
assert.equal(resampled[resampled.length - 1], 10, 'resampleLinear must keep the last sample');

// ---------------------------------------------------------------------------
// Feature extraction and train/validation separation
// ---------------------------------------------------------------------------

assert.equal(profiles.extractFeatures(makeRecording('tiny', 'YES', 'yes', 3)), null,
    'recordings with too few samples must not produce features');

const yesFeatures = [];
for (let i = 0; i < 4; i += 1) {
    const f = profiles.extractFeatures(makeRecording('YES_' + i, 'YES', 'yes'));
    assert.ok(f, 'valid synthetic YES recording must produce features');
    assert.equal(f.timeSeries.roll.length, profiles.TEMPLATE_LEN,
        'time-series templates must be resampled to the fixed template length');
    yesFeatures.push(f);
}

const split = profiles.splitTrainValidation(yesFeatures, 0.3);
assert.ok(split.train.length >= 1, 'train split must keep at least one recording');
assert.ok(split.validation.length >= 1, 'validation split must hold out at least one recording');
assert.equal(split.train.length + split.validation.length, yesFeatures.length,
    'train and validation must cover every recording exactly once');

const trainNames = split.train.map((f) => f.name).sort();
const validationNames = split.validation.map((f) => f.name).sort();
assert.deepEqual(trainNames.filter((n) => validationNames.indexOf(n) !== -1), [],
    'the same recording must never appear in both train and validation');

// ---------------------------------------------------------------------------
// Reference profiles and scoring
// ---------------------------------------------------------------------------

const profile = profiles.buildReferenceProfile(split.train);
assert.ok(profile, 'a profile must be built from the training split');
assert.equal(profile.count, split.train.length, 'profile count must equal the training size');
assert.deepEqual(profile.featureList.slice().sort(), trainNames,
    'profile must be built only from training recordings');

const sameScore = profiles.similarityToProfile(yesFeatures[0], profile);
assert.ok(sameScore.score > 0.5,
    'a recording must score highly against a profile built from its own class');

// Reject when confidence is below the configured floor. A flat, motionless
// shape cannot resemble the YES profile and must not be forced into a class.
const flat = profiles.extractFeatures(makeRecording('FLAT_0', 'UNCLEAR', 'flat'));
assert.ok(flat, 'a flat synthetic recording must still be analysable');
const rejected = profiles.classifyByProfiles(flat, { YES: profile }, { minScore: 0.85 });
assert.equal(rejected.recognized, false, 'low confidence must be rejected');
assert.match(rejected.reason, /Confidence too low/);

// Ambiguity rejection: two identical profiles leave no margin.
const ambiguous = profiles.classifyByProfiles(
    yesFeatures[0],
    { YES: profile, NO: profile },
    { minScore: 0.1, minMargin: 0.2 }
);
assert.equal(ambiguous.recognized, false, 'equal scores must be treated as ambiguous');
assert.match(ambiguous.reason, /Ambiguous/);

const recognised = profiles.classifyByProfiles(yesFeatures[0], { YES: profile }, { minScore: 0.1 });
assert.equal(recognised.recognized, true, 'a clear match must be recognised');
assert.equal(recognised.label, 'YES');

assert.equal(profiles.pairwiseSimilarity(yesFeatures[0], yesFeatures[0]).toFixed(6), '1.000000',
    'a recording must be 100% similar to itself');

// ---------------------------------------------------------------------------
// Full pipeline: per-label split, profiles and held-out evaluation
// ---------------------------------------------------------------------------

const recordings = [];
['YES', 'WASHROOM', 'NO'].forEach((label) => {
    const kind = label === 'WASHROOM' ? 'washroom' : label.toLowerCase();
    for (let i = 0; i < 4; i += 1) {
        recordings.push(makeRecording(label + '_' + i, label, kind));
    }
});

const snapshot = JSON.stringify(recordings);
const prep = profiles.prepare(recordings, {});

assert.equal(prep.features.length, recordings.length,
    'every valid synthetic recording must be analysed');
assert.equal(prep.invalid.length, 0, 'synthetic recordings must all be valid');

Object.keys(prep.splits).forEach((label) => {
    const s = prep.splits[label];
    const train = s.train.map((f) => f.name).sort();
    const validation = s.validation.map((f) => f.name).sort();
    assert.deepEqual(train.filter((n) => validation.indexOf(n) !== -1), [],
        'per-label train/validation must stay disjoint');
    assert.equal(train.length + validation.length, prep.groups[label].length,
        'per-label split must cover every recording');
    assert.ok(prep.profiles[label], 'each label with training data must get a profile');
});

assert.ok(Object.prototype.hasOwnProperty.call(prep.classProfiles, 'WASHROOM'),
    'WASHROOM must participate as a real class in profile classification');
assert.ok(!Object.prototype.hasOwnProperty.call(prep.classProfiles, 'UNCLEAR'),
    'UNCLEAR must not become a reference class');

assert.equal(prep.evaluation.total, prep.evaluation.rows.length,
    'evaluation totals must match the validated rows');
assert.ok(prep.evaluation.trainRows.length >= prep.evaluation.rows.length,
    'training evaluation is reported separately from validation');

assert.equal(JSON.stringify(recordings), snapshot,
    'analysis must not mutate the input recordings');

// ---------------------------------------------------------------------------
// Rendering: WASHROOM display name, charts and per-recording blocks
// ---------------------------------------------------------------------------

const html = profiles.renderAnalysisHtml(recordings, {});

assert.ok(html.indexOf('I WANT TO GO TO THE WASHROOM') !== -1,
    'the WASHROOM gesture must be shown with its full display name');
assert.ok(html.indexOf('<svg') !== -1, 'individual recording charts must be rendered');
assert.ok(html.indexOf('Reference profile') !== -1, 'reference profile section must be rendered');
assert.ok(html.indexOf('Similarity between individual recordings') !== -1,
    'inter-recording similarity must be rendered');

const report = profiles.formatProfileReport(prep);
assert.ok(report.indexOf('WASHROOM') !== -1,
    'the internal WASHROOM identifier must be preserved in the profile report');

const validationHtml = profiles.renderValidationHtml(recordings, {});
assert.ok(validationHtml.indexOf('Validation accuracy') !== -1,
    'validation report must show held-out accuracy');

// ---------------------------------------------------------------------------
// Read-only check against the operator's real recordings (if present)
// ---------------------------------------------------------------------------

function defaultGestureDir() {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
        'thuna', 'gesture-recordings');
}

const realDir = defaultGestureDir();
if (fs.existsSync(realDir)) {
    const names = fs.readdirSync(realDir).filter((name) => /\.(json|csv)$/i.test(name)).sort();
    const filesBefore = names.map((name) => name + ':' + fs.statSync(path.join(realDir, name)).size);

    const loaded = names.map((name) => {
        const text = fs.readFileSync(path.join(realDir, name), 'utf8');
        const recording = storage.parse(text, path.extname(name).slice(1));
        recording.name = name;
        return recording;
    });

    const realSnapshot = JSON.stringify(loaded);
    const realPrep = profiles.prepare(loaded, {});

    assert.equal(JSON.stringify(loaded), realSnapshot,
        'real recordings must not be mutated by profile analysis');
    assert.ok(realPrep.features.length > 0,
        'the real dataset must produce analysable features');

    const filesAfter = names.map((name) => name + ':' + fs.statSync(path.join(realDir, name)).size);
    assert.deepEqual(filesAfter, filesBefore,
        'every stored recording must still exist unchanged after analysis');

    if (realPrep.groups.WASHROOM && realPrep.groups.WASHROOM.length) {
        assert.ok(profiles.renderAnalysisHtml(loaded, {})
            .indexOf('I WANT TO GO TO THE WASHROOM') !== -1,
            'real WASHROOM recordings must render with the full display name');
    }
}

console.log('Gesture reference-profile checks passed.');
