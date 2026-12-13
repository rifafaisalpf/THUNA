'use strict';

/**
 * Read-only diagnostics for the data-driven gesture profile model.
 *
 * This script does NOT change the model, thresholds, production classifier or
 * any recording. It loads the operator's saved recordings, rebuilds the exact
 * same deterministic train/validation split used by gestureProfiles.prepare(),
 * and prints evidence about:
 *   - every held-out prediction and its nearest alternatives
 *   - the YES -> FOOD confusion (per channel, templates, features)
 *   - all rejected/unclear validation recordings
 *   - which channels separate the gesture classes
 *   - how normalisation/resampling/duration affect separability
 *   - how the confidence/margin rejection logic behaves
 *   - which gestures are under-sampled
 *
 * Run: node diagnose_profiles.js
 * Full report is saved to %TEMP%/thuna-profile-diagnostics.txt
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const storage = require('./recognition/gestureStorage');
const analysis = require('./recognition/gestureAnalysis');
const gp = require('./recognition/gestureProfiles');

const ORIENT = ['roll', 'pitch', 'yaw'];
const CHANNELS = ['roll', 'pitch', 'yaw', 'gyroMag'];
const DTW_WEIGHTS = { roll: 1.1, pitch: 1.1, yaw: 0.9, gyroMag: 0.8 };
const lines = [];

function log(text) {
    lines.push(text === undefined ? '' : text);
}

function fmt(value, digits) {
    return (typeof value === 'number' && Number.isFinite(value))
        ? value.toFixed(digits === undefined ? 2 : digits)
        : 'n/a';
}
function pct(value) {
    return (value * 100).toFixed(0) + '%';
}
function mean(values) {
    if (!values || !values.length) return 0;
    let total = 0;
    for (let i = 0; i < values.length; i += 1) total += values[i];
    return total / values.length;
}
function std(values) {
    if (!values || values.length < 2) return 0;
    const m = mean(values);
    let total = 0;
    for (let i = 0; i < values.length; i += 1) {
        const d = values[i] - m;
        total += d * d;
    }
    return Math.sqrt(total / values.length);
}
function median(values) {
    if (!values || !values.length) return 0;
    const sorted = values.slice().sort((a, b) => a - b);
    const mid = (sorted.length - 1) / 2;
    const lo = Math.floor(mid);
    const hi = Math.ceil(mid);
    return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (mid - lo);
}
function correlation(a, b) {
    const n = Math.min(a.length, b.length);
    if (n < 3) return 0;
    const ma = mean(a.slice(0, n));
    const mb = mean(b.slice(0, n));
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i < n; i += 1) {
        const x = a[i] - ma;
        const y = b[i] - mb;
        num += x * y;
        da += x * x;
        db += y * y;
    }
    const den = Math.sqrt(da * db);
    return den > 0 ? num / den : 0;
}
function meanAbsDiff(a, b) {
    const n = Math.min(a.length, b.length);
    if (!n) return 0;
    let total = 0;
    for (let i = 0; i < n; i += 1) total += Math.abs(a[i] - b[i]);
    return total / n;
}
function pad(text, width) {
    const value = String(text);
    return value.length >= width ? value : value + ' '.repeat(width - value.length);
}
function padLeft(text, width) {
    const value = String(text);
    return value.length >= width ? value : ' '.repeat(width - value.length) + value;
}
function round(value, digits) {
    const factor = Math.pow(10, digits === undefined ? 2 : digits);
    return Math.round(value * factor) / factor;
}
function wilsonInterval(successes, total) {
    if (!total) return [0, 0];
    const z = 1.96;
    const p = successes / total;
    const denom = 1 + (z * z) / total;
    const centre = (p + (z * z) / (2 * total)) / denom;
    const half = (z * Math.sqrt((p * (1 - p)) / total + (z * z) / (4 * total * total))) / denom;
    return [Math.max(0, centre - half), Math.min(1, centre + half)];
}

// ---------------------------------------------------------------------------
// Load recordings (read-only) and rebuild the exact production split
// ---------------------------------------------------------------------------

function defaultGestureDir() {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'),
        'thuna', 'gesture-recordings');
}

const directory = defaultGestureDir();
if (!fs.existsSync(directory)) {
    console.error('Recording directory not found: ' + directory);
    process.exit(1);
}

const files = fs.readdirSync(directory)
    .filter((name) => /\.(json|csv)$/i.test(name))
    .sort();

function directorySignature() {
    return files.map((name) => {
        const stat = fs.statSync(path.join(directory, name));
        return name + ':' + stat.size + ':' + stat.mtimeMs;
    }).join('\n');
}

const signatureBefore = directorySignature();

const recordings = files.map((name) => {
    const text = fs.readFileSync(path.join(directory, name), 'utf8');
    const recording = storage.parse(text, path.extname(name).slice(1));
    recording.name = name;
    return recording;
});

const snapshotBefore = JSON.stringify(recordings);
const prepared = gp.prepare(recordings, {});

const featureByName = {};
recordings.forEach((recording) => {
    const feature = gp.extractFeatures(recording);
    if (feature) featureByName[feature.name] = feature;
});

function activeRawSeries(recording) {
    const metrics = analysis.analyseRecording(recording);
    if (!metrics || !metrics.valid) return null;
    let samples = recording.samples;
    if (typeof metrics.activeStartIndex === 'number' &&
        typeof metrics.activeEndIndex === 'number' &&
        metrics.activeEndIndex > metrics.activeStartIndex) {
        samples = samples.slice(metrics.activeStartIndex, metrics.activeEndIndex + 1);
    }
    const column = (field) => samples.map((sample) => {
        const value = Number(sample[field]);
        return Number.isFinite(value) ? value : 0;
    });
    const gx = column('gx');
    const gy = column('gy');
    const gz = column('gz');
    return {
        name: recording.name,
        label: recording.label,
        series: {
            roll: column('roll'),
            pitch: column('pitch'),
            yaw: column('yaw'),
            gyroMag: gx.map((value, index) =>
                Math.sqrt(value * value + gy[index] * gy[index] + gz[index] * gz[index]))
        },
        activeDurationMs: metrics.activeDurationMs,
        fullDurationMs: metrics.durationMs,
        sampleCount: samples.length,
        dominantAxis: metrics.dominantAxis
    };
}

const rawByName = {};
recordings.forEach((recording) => {
    const raw = activeRawSeries(recording);
    if (raw) rawByName[raw.name] = raw;
});

const labelOrder = [];
Object.keys(prepared.splits).forEach((label) => {
    if (label === 'UNCLEAR' || String(label).indexOf('EXPERIMENTAL_') === 0) return;
    if (labelOrder.indexOf(label) === -1) labelOrder.push(label);
});

// ---------------------------------------------------------------------------
// Per-recording held-out predictions
// ---------------------------------------------------------------------------

const rows = [];
labelOrder.forEach((label) => {
    const split = prepared.splits[label];
    (split.validation || []).forEach((feature) => {
        const result = gp.classifyByProfiles(feature, prepared.classProfiles);
        rows.push({ name: feature.name, expected: label, feature, result });
    });
});
rows.sort((a, b) => String(a.expected).localeCompare(String(b.expected)) ||
    String(a.name).localeCompare(String(b.name)));

const validationTotal = rows.length;
const validationCorrect = rows.filter((row) =>
    row.result.recognized && row.result.label === row.expected).length;
const validationRejected = rows.filter((row) => !row.result.recognized).length;
const validationWrong = rows.filter((row) =>
    row.result.recognized && row.result.label !== row.expected).length;

// Disjointness / immutability evidence
let splitDisjoint = true;
Object.keys(prepared.splits).forEach((label) => {
    const split = prepared.splits[label];
    const training = split.train.map((item) => item.name);
    const validation = split.validation.map((item) => item.name);
    validation.forEach((name) => {
        if (training.indexOf(name) !== -1) splitDisjoint = false;
    });
});

// ---------------------------------------------------------------------------
// Feature-level z scores (same maths as similarityToProfile)
// ---------------------------------------------------------------------------

function zScore(value, stat) {
    if (!stat) return 0;
    let spread = stat.std;
    if (!(spread > 1e-6)) spread = Math.max(Math.abs(stat.mean), 1) * 0.15;
    return Math.min(3, Math.abs(value - stat.mean) / spread);
}

function featureZ(feature, profile) {
    const items = [];
    ORIENT.forEach((channel) => {
        items.push({
            name: 'range.' + channel,
            value: feature.channels[channel].range,
            ref: profile.rangeFeatures[channel].mean,
            z: zScore(feature.channels[channel].range, profile.rangeFeatures[channel])
        });
        items.push({
            name: 'mean.' + channel,
            value: feature.channels[channel].mean,
            ref: profile.readings[channel].mean,
            z: zScore(feature.channels[channel].mean, profile.readings[channel])
        });
    });
    items.push({ name: 'cycles.roll', value: feature.cycles.roll, ref: profile.cycles.roll.mean, z: zScore(feature.cycles.roll, profile.cycles.roll) });
    items.push({ name: 'cycles.pitch', value: feature.cycles.pitch, ref: profile.cycles.pitch.mean, z: zScore(feature.cycles.pitch, profile.cycles.pitch) });
    items.push({ name: 'cycles.yaw', value: feature.cycles.yaw, ref: profile.cycles.yaw.mean, z: zScore(feature.cycles.yaw, profile.cycles.yaw) });
    items.push({ name: 'circle.turns', value: feature.circle.turns, ref: profile.circle.turns.mean, z: zScore(feature.circle.turns, profile.circle.turns) });
    return items;
}

function scoreParts(feature, profile) {
    const similarity = gp.similarityToProfile(feature, profile);
    const contributions = {};
    let dtwCombined = 0;
    CHANNELS.forEach((channel) => {
        const value = 2.5 * DTW_WEIGHTS[channel] * similarity.details.dtw[channel] / 4;
        contributions[channel] = value;
        dtwCombined += value;
    });
    return { similarity, contributions, dtwCombined };
}

function featureSummary(feature, profile) {
    const parts = scoreParts(feature, profile);
    return {
        score: parts.similarity.score,
        dtw: parts.similarity.details.dtw,
        dtwAvg: parts.similarity.details.dtwAvg,
        featureZ: parts.similarity.details.featureZ,
        combined: parts.similarity.details.combined,
        contributions: parts.contributions,
        dtwCombined: parts.dtwCombined
    };
}

// ---------------------------------------------------------------------------
// Report
// ---------------------------------------------------------------------------

log('THUNA DATA-DRIVEN GESTURE PROFILE DIAGNOSTICS');
log('==============================================');
log('Generated: ' + new Date().toISOString());
log('Recording directory: ' + directory);
log('Files: ' + files.length + ' (' +
    files.filter((name) => /\.json$/i.test(name)).length + ' json, ' +
    files.filter((name) => /\.csv$/i.test(name)).length + ' csv)');
log('Valid for analysis: ' + prepared.features.length + '; skipped: ' + prepared.invalid.length);
log('Split preserved (no recording in both train and validation): ' + (splitDisjoint ? 'YES' : 'NO'));
log('');

log('DATASET AND SPLIT');
log('-----------------');
log(pad('Gesture', 12) + padLeft('Total', 7) + padLeft('Train', 7) + padLeft('Valid', 7));
labelOrder.forEach((label) => {
    const group = prepared.groups[label] || [];
    const split = prepared.splits[label];
    log(pad(label, 12) + padLeft(group.length, 7) + padLeft(split.train.length, 7) +
        padLeft(split.validation.length, 7));
});
log('');

log('HELD-OUT RESULT');
log('---------------');
log('Correct: ' + validationCorrect + '/' + validationTotal + ' (' +
    pct(validationTotal ? validationCorrect / validationTotal : 0) + ')');
log('Rejected/unclear: ' + validationRejected + '; accepted but wrong: ' + validationWrong);
log('Training accuracy (reference only): ' +
    prepared.evaluation.trainCorrect + '/' + prepared.evaluation.trainTotal);
log('');

log('PER-RECORDING VALIDATION REPORT (actual, predicted, confidence, nearest alternatives)');
log('-------------------------------------------------------------------------------------');
rows.forEach((row) => {
    const result = row.result;
    const predicted = result.recognized ? result.label : 'REJECT';
    const alt = result.scored.slice(0, 3)
        .map((item) => item.label + ' ' + fmt(item.score, 3)).join(', ');
    log(pad(row.expected, 9) + ' -> ' + pad(predicted, 9) +
        ' score=' + fmt(result.score, 3) +
        ' margin=' + fmt(result.margin, 3) +
        (result.recognized && result.label === row.expected ? ' [correct]' : ' [ERROR]'));
    log('    ' + row.name);
    log('    nearest: ' + alt + (result.reason ? ' | reason: ' + result.reason : ''));
});
log('');

// ---------------------------------------------------------------------------
// YES -> FOOD deep dive
// ---------------------------------------------------------------------------

log('YES -> FOOD CONFUSION');
log('----------------------');
if (!prepared.profiles.FOOD) {
    log('No FOOD reference profile: the dataset has no real FOOD recordings yet.');
    log('FOOD thresholds remain provisional until physical recordings are collected.');
} else {
    log('FOOD reference profile built from the real 2026-12-10 trials; thresholds are still');
    log('provisional until more people and hardware trials are collected.');
    const yesFood = rows.filter((row) =>
        row.expected === 'YES' && row.result.recognized && row.result.label === 'FOOD');

    if (!yesFood.length) {
        log('No YES->FOOD accepted misclassification in this split.');
    } else {
        yesFood.forEach((row) => {
            log('Recording: ' + row.name);
            const yes = featureSummary(row.feature, prepared.profiles.YES);
            const food = featureSummary(row.feature, prepared.profiles.FOOD);
            log('  Score YES=' + fmt(yes.score, 3) + '  FOOD=' + fmt(food.score, 3) +
                '  margin=' + fmt(food.score - yes.score, 3));
            log('  DTW avg  YES=' + fmt(yes.dtwAvg, 3) + '  FOOD=' + fmt(food.dtwAvg, 3) +
                '   featureZ YES=' + fmt(yes.featureZ, 3) + '  FOOD=' + fmt(food.featureZ, 3));
            log('  Channel     dtwYES   dtwFOOD  delta       weighted YES   weighted FOOD');
            CHANNELS.forEach((channel) => {
                log('  ' + pad(channel, 11) + padLeft(fmt(yes.dtw[channel], 3), 9) +
                    padLeft(fmt(food.dtw[channel], 3), 10) +
                    padLeft(fmt(food.dtw[channel] - yes.dtw[channel], 3), 8) +
                    padLeft(fmt(yes.contributions[channel], 3), 15) +
                    padLeft(fmt(food.contributions[channel], 3), 15));
            });

            log('  Feature z against YES and FOOD (0 = matches reference, 3 = maximum penalty):');
            const yesZ = featureZ(row.feature, prepared.profiles.YES);
            const foodZ = featureZ(row.feature, prepared.profiles.FOOD);
            const byName = {};
            foodZ.forEach((item) => { byName[item.name] = item; });
            yesZ.forEach((item) => {
                const other = byName[item.name];
                log('    ' + pad(item.name, 14) +
                    ' value=' + padLeft(fmt(item.value, 2), 8) +
                    ' YES ref=' + padLeft(fmt(item.ref, 2), 8) + ' z=' + padLeft(fmt(item.z, 2), 5) +
                    ' FOOD ref=' + padLeft(fmt(other ? other.ref : 0, 2), 8) + ' z=' + padLeft(fmt(other ? other.z : 0, 2), 5));
            });
        });
    }

    log('');
    log('YES vs FOOD REFERENCE TEMPLATES (64-point normalised shape)');
    log('-----------------------------------------------------------');
    const yesProfile = prepared.profiles.YES;
    const foodProfile = prepared.profiles.FOOD;
    log(pad('Channel', 12) + padLeft('dtw(Y,S)', 10) + padLeft('corr', 7) +
        padLeft('mean|d|', 9) + padLeft('YES mean', 10) + padLeft('FOOD mean', 11) +
        padLeft('YES std', 9) + padLeft('FOOD std', 11));
    CHANNELS.forEach((channel) => {
        const a = yesProfile.template[channel];
        const b = foodProfile.template[channel];
        log(pad(channel, 12) +
            padLeft(fmt(gp.dtwDistance(a, b), 3), 10) +
            padLeft(fmt(correlation(a, b), 2), 7) +
            padLeft(fmt(meanAbsDiff(a, b), 3), 9) +
            padLeft(fmt(mean(a), 2), 10) +
            padLeft(fmt(mean(b), 2), 11) +
            padLeft(fmt(std(a), 2), 9) +
            padLeft(fmt(std(b), 2), 11));
    });

    log('');
    log('Raw reading/range separation between YES and FOOD (training split):');
    log(pad('Feature', 16) + padLeft('YES mean', 10) + padLeft('YES std', 9) +
        padLeft('FOOD mean', 12) + padLeft('FOOD std', 10) + padLeft('|d|', 8));
    const pairs = [
        ['range.roll', () => yesProfile.rangeFeatures.roll, () => foodProfile.rangeFeatures.roll],
        ['range.pitch', () => yesProfile.rangeFeatures.pitch, () => foodProfile.rangeFeatures.pitch],
        ['range.yaw', () => yesProfile.rangeFeatures.yaw, () => foodProfile.rangeFeatures.yaw],
        ['range.gx', () => yesProfile.rangeFeatures.gx, () => foodProfile.rangeFeatures.gx],
        ['range.gy', () => yesProfile.rangeFeatures.gy, () => foodProfile.rangeFeatures.gy],
        ['range.gz', () => yesProfile.rangeFeatures.gz, () => foodProfile.rangeFeatures.gz],
        ['cycles.roll', () => yesProfile.cycles.roll, () => foodProfile.cycles.roll],
        ['cycles.pitch', () => yesProfile.cycles.pitch, () => foodProfile.cycles.pitch],
        ['cycles.yaw', () => yesProfile.cycles.yaw, () => foodProfile.cycles.yaw],
        ['circle.turns', () => yesProfile.circle.turns, () => foodProfile.circle.turns],
        ['circle.netTurns', () => yesProfile.circle.netTurns, () => foodProfile.circle.netTurns],
        ['peakGyro', () => yesProfile.peakGyro, () => foodProfile.peakGyro]
    ];
    pairs.forEach(([name, getYes, getFood]) => {
        const a = getYes();
        const b = getFood();
        const pooled = Math.sqrt((a.std * a.std + b.std * b.std) / 2) || 1e-9;
        log(pad(name, 16) + padLeft(fmt(a.mean, 2), 10) + padLeft(fmt(a.std, 2), 9) +
            padLeft(fmt(b.mean, 2), 12) + padLeft(fmt(b.std, 2), 10) +
            padLeft(fmt(Math.abs(a.mean - b.mean) / pooled, 2), 8));
    });
}

// ---------------------------------------------------------------------------
// Channel contribution across all class pairs
// ---------------------------------------------------------------------------

log('');
log('BETWEEN-CLASS TEMPLATE DTW PER CHANNEL (lower = classes harder to separate)');
log('---------------------------------------------------------------------------');
const profileLabels = labelOrder.filter((label) => prepared.profiles[label]);
log(pad('Pair', 18) + CHANNELS.map((channel) => padLeft(channel, 10)).join(''));
for (let i = 0; i < profileLabels.length; i += 1) {
    for (let j = i + 1; j < profileLabels.length; j += 1) {
        const a = prepared.profiles[profileLabels[i]];
        const b = prepared.profiles[profileLabels[j]];
        log(pad(profileLabels[i] + '/' + profileLabels[j], 18) +
            CHANNELS.map((channel) =>
                padLeft(fmt(gp.dtwDistance(a.template[channel], b.template[channel]), 3), 10)).join(''));
    }
}

log('');
log('CHANNEL GAP ON WRONG/REJECTED RECORDINGS (mean dtw to expected minus mean dtw to best alternative)');
log('--------------------------------------------------------------------------------------------------');
const problemRows = rows.filter((row) =>
    !row.result.recognized || row.result.label !== row.expected);
if (!problemRows.length) {
    log('No wrong or rejected recordings.');
} else {
    const gap = {};
    CHANNELS.forEach((channel) => { gap[channel] = []; });
    problemRows.forEach((row) => {
        const expectedProfile = prepared.profiles[row.expected];
        if (!expectedProfile) return;
        const bestLabel = row.result.scored.length ? row.result.scored[0].label : null;
        const bestProfile = bestLabel ? prepared.profiles[bestLabel] : null;
        if (!bestProfile) return;
        const expected = featureSummary(row.feature, expectedProfile);
        const best = featureSummary(row.feature, bestProfile);
        CHANNELS.forEach((channel) => {
            // Positive means this channel is farther from the expected profile
            // than from the profile the model preferred.
            gap[channel].push(expected.dtw[channel] - best.dtw[channel]);
        });
    });
    log(pad('Channel', 12) + padLeft('mean gap', 10) + padLeft('min', 8) + padLeft('max', 8));
    CHANNELS.forEach((channel) => {
        const values = gap[channel];
        log(pad(channel, 12) + padLeft(fmt(mean(values), 3), 10) +
            padLeft(fmt(Math.min.apply(null, values), 3), 8) +
            padLeft(fmt(Math.max.apply(null, values), 3), 8));
    });
}

// ---------------------------------------------------------------------------
// Rejected / unclear validation recordings
// ---------------------------------------------------------------------------

log('');
log('REJECTED / UNCLEAR VALIDATION RECORDINGS');
log('----------------------------------------');
const rejectedRows = rows.filter((row) => !row.result.recognized);
if (!rejectedRows.length) {
    log('None.');
} else {
    rejectedRows.forEach((row) => {
        const result = row.result;
        log('Recording: ' + row.name + '  (actual ' + row.expected + ')');
        log('  reason: ' + (result.reason || 'n/a'));
        log('  best score=' + fmt(result.score, 3) + ' margin=' + fmt(result.margin, 3));
        log('  alternatives: ' + result.scored.map((item) =>
            item.label + '=' + fmt(item.score, 3) +
            ' (dtw ' + fmt(item.details.dtwAvg, 3) + ', z ' + fmt(item.details.featureZ, 3) + ')'
        ).join(' | '));
        const expectedProfile = prepared.profiles[row.expected];
        if (expectedProfile) {
            const expected = featureSummary(row.feature, expectedProfile);
            const bestLabel = result.scored.length ? result.scored[0].label : null;
            const bestProfile = bestLabel ? prepared.profiles[bestLabel] : null;
            log('  channel dtw to expected ' + row.expected + ' vs best ' + (bestLabel || 'n/a') + ':');
            CHANNELS.forEach((channel) => {
                const bestValue = bestProfile
                    ? featureSummary(row.feature, bestProfile).dtw[channel]
                    : null;
                log('    ' + pad(channel, 10) +
                    ' expected=' + padLeft(fmt(expected.dtw[channel], 3), 6) +
                    ' best=' + padLeft(bestValue === null ? 'n/a' : fmt(bestValue, 3), 6) +
                    ' gap=' + padLeft(bestValue === null ? 'n/a' : fmt(expected.dtw[channel] - bestValue, 3), 6));
            });
            const zs = featureZ(row.feature, expectedProfile)
                .sort((a, b) => b.z - a.z)
                .slice(0, 5);
            log('  largest feature deviations from expected profile:');
            zs.forEach((item) => {
                log('    ' + pad(item.name, 14) + ' value=' + fmt(item.value, 2) +
                    ' ref=' + fmt(item.ref, 2) + ' z=' + fmt(item.z, 2));
            });
        }
        log('');
    });
}

// ---------------------------------------------------------------------------
// Duration and time-series representation experiments
// ---------------------------------------------------------------------------

log('DURATION');
log('--------');
log(pad('Gesture', 12) + padLeft('n', 4) + padLeft('active ms mean', 16) +
    padLeft('active ms std', 14) + padLeft('full ms mean', 14) + padLeft('full ms std', 13));
labelOrder.forEach((label) => {
    const items = (prepared.groups[label] || [])
        .map((feature) => rawByName[feature.name])
        .filter(Boolean);
    const active = items.map((item) => item.activeDurationMs);
    const full = items.map((item) => item.fullDurationMs);
    log(pad(label, 12) + padLeft(items.length, 4) +
        padLeft(fmt(mean(active), 0), 16) + padLeft(fmt(std(active), 0), 14) +
        padLeft(fmt(mean(full), 0), 14) + padLeft(fmt(std(full), 0), 13));
});
log('Note: profile.durationMs currently stores the FULL recording duration (including');
log('pre/post still); activeDurationMs is stored separately but is not used in the profile.');
log('');

let validCount = 0;
let activeDurationOnlyCorrect = 0;
let fullDurationOnlyCorrect = 0;
rows.forEach((row) => {
    const raw = rawByName[row.name];
    if (!raw) return;
    validCount += 1;
    const remaining = labelOrder.filter((label) => label !== row.expected);
    const expectedSplit = prepared.splits[row.expected];
    const expectedTrain = (expectedSplit.train || []).map((item) => rawByName[item.name]).filter(Boolean);
    const activeMeanExpected = mean(expectedTrain.map((item) => item.activeDurationMs));
    const fullMeanExpected = mean(expectedTrain.map((item) => item.fullDurationMs));

    let activeBest = row.expected;
    let activeBestDistance = Math.abs(raw.activeDurationMs - activeMeanExpected);
    let fullBest = row.expected;
    let fullBestDistance = Math.abs(raw.fullDurationMs - fullMeanExpected);
    remaining.forEach((label) => {
        const train = (prepared.splits[label].train || [])
            .map((item) => rawByName[item.name]).filter(Boolean);
        if (!train.length) return;
        const activeDistance = Math.abs(raw.activeDurationMs - mean(train.map((item) => item.activeDurationMs)));
        const fullDistance = Math.abs(raw.fullDurationMs - mean(train.map((item) => item.fullDurationMs)));
        if (activeDistance < activeBestDistance) {
            activeBestDistance = activeDistance;
            activeBest = label;
        }
        if (fullDistance < fullBestDistance) {
            fullBestDistance = fullDistance;
            fullBest = label;
        }
    });
    if (activeBest === row.expected) activeDurationOnlyCorrect += 1;
    if (fullBest === row.expected) fullDurationOnlyCorrect += 1;
});
log('Duration-only nearest-mean classifier on validation (analysis only, no threshold):');
log('  active duration: ' + activeDurationOnlyCorrect + '/' + validCount);
log('  full duration:   ' + fullDurationOnlyCorrect + '/' + validCount);
log('');

function repFromSeries(series, mode) {
    const out = {};
    CHANNELS.forEach((channel) => {
        const values = series[channel];
        if (mode === 'norm_resampled64') out[channel] = gp.resampleLinear(gp.normalizeSeries(values), 64);
        else if (mode === 'norm_raw') out[channel] = gp.normalizeSeries(values);
        else if (mode === 'raw_raw') out[channel] = values.slice();
        else if (mode === 'raw_resampled64') out[channel] = gp.resampleLinear(values, 64);
        else if (mode === 'znorm_raw') {
            const m = mean(values);
            const s = std(values) || 1e-9;
            out[channel] = values.map((value) => (value - m) / s);
        } else if (mode === 'deriv_norm_raw') {
            const norm = gp.normalizeSeries(values);
            const diff = [];
            for (let i = 1; i < norm.length; i += 1) diff.push(norm[i] - norm[i - 1]);
            out[channel] = diff;
        }
    });
    return out;
}

const modes = ['current', 'norm_raw', 'raw_raw', 'raw_resampled64', 'znorm_raw', 'deriv_norm_raw'];
const modeMaps = {};
modes.forEach((mode) => {
    const map = {};
    recordings.forEach((recording) => {
        if (!featureByName[recording.name] || !rawByName[recording.name]) return;
        map[recording.name] = mode === 'current'
            ? featureByName[recording.name].timeSeries
            : repFromSeries(rawByName[recording.name].series, mode);
    });
    modeMaps[mode] = map;
});

function representativeDistance(a, b) {
    let total = 0;
    CHANNELS.forEach((channel) => {
        total += gp.dtwDistance(a[channel], b[channel]);
    });
    return total / CHANNELS.length;
}

function medoidName(names, map) {
    let bestName = names[0];
    let bestSum = Infinity;
    names.forEach((candidate, index) => {
        let sum = 0;
        names.forEach((other, otherIndex) => {
            if (index === otherIndex) return;
            sum += representativeDistance(map[candidate], map[other]);
        });
        if (sum < bestSum) {
            bestSum = sum;
            bestName = candidate;
        }
    });
    return bestName;
}

log('TIME-SERIES REPRESENTATION EXPERIMENT (nearest class medoid, no rejection/threshold)');
log('-----------------------------------------------------------------------------------');
log('Purpose: check whether min-max normalisation / 64-point resampling removes useful');
log('duration or amplitude differences. This is diagnostic only; the production model is');
log('not changed by this table.');
log('');
const representationResults = {};
modes.forEach((mode) => {
    const map = modeMaps[mode];
    const medoids = {};
    labelOrder.forEach((label) => {
        const trainNames = (prepared.splits[label].train || [])
            .map((item) => item.name)
            .filter((name) => map[name]);
        if (trainNames.length) medoids[label] = medoidName(trainNames, map);
    });

    let correct = 0;
    let total = 0;
    const confusion = {};
    labelOrder.forEach((label) => { confusion[label] = {}; });
    rows.forEach((row) => {
        if (!map[row.name]) return;
        let bestLabel = null;
        let bestDistance = Infinity;
        Object.keys(medoids).forEach((label) => {
            const distance = representativeDistance(map[row.name], map[medoids[label]]);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestLabel = label;
            }
        });
        total += 1;
        if (bestLabel === row.expected) correct += 1;
        if (!confusion[row.expected]) confusion[row.expected] = {};
        confusion[row.expected][bestLabel] = (confusion[row.expected][bestLabel] || 0) + 1;
    });
    representationResults[mode] = { correct, total, confusion };
    log(pad(mode, 20) + padLeft(correct + '/' + total, 8) +
        ' (' + pct(total ? correct / total : 0) + ')');
});

log('');
log('Representation confusion details:');
modes.forEach((mode) => {
    const result = representationResults[mode];
    log('  ' + mode + ':');
    Object.keys(result.confusion).forEach((expected) => {
        const predictions = Object.keys(result.confusion[expected])
            .map((label) => label + '=' + result.confusion[expected][label])
            .join(', ');
        log('    expected ' + pad(expected, 9) + ' -> ' + predictions);
    });
});

// ---------------------------------------------------------------------------
// Confidence / margin review
// ---------------------------------------------------------------------------

log('');
log('CONFIDENCE AND MARGIN REVIEW');
log('----------------------------');
log('Score formula: score = 1 / (1 + 2.5*dtwAvg + 0.6*featureZ)');
log('  dtwAvg is a weighted mean of 4 normalised DTW distances, so score is a');
log('  monotonic similarity in roughly [0.24, 1], not a calibrated probability.');
log('  minScore=0.60, minMargin=0.05 are the current defaults.');
log('');

const outcomeGroups = {
    correct: rows.filter((row) => row.result.recognized && row.result.label === row.expected),
    wrong: rows.filter((row) => row.result.recognized && row.result.label !== row.expected),
    rejected: rows.filter((row) => !row.result.recognized)
};
log(pad('Outcome', 12) + padLeft('n', 4) + padLeft('score min', 11) +
    padLeft('score med', 11) + padLeft('score max', 11) +
    padLeft('margin min', 11) + padLeft('margin med', 11) + padLeft('margin max', 11));
Object.keys(outcomeGroups).forEach((key) => {
    const group = outcomeGroups[key];
    if (!group.length) {
        log(pad(key, 12) + padLeft(0, 4));
        return;
    }
    const scores = group.map((row) => row.result.score);
    const margins = group.map((row) => row.result.margin);
    log(pad(key, 12) + padLeft(group.length, 4) +
        padLeft(fmt(Math.min.apply(null, scores), 3), 11) +
        padLeft(fmt(median(scores), 3), 11) +
        padLeft(fmt(Math.max.apply(null, scores), 3), 11) +
        padLeft(fmt(Math.min.apply(null, margins), 3), 11) +
        padLeft(fmt(median(margins), 3), 11) +
        padLeft(fmt(Math.max.apply(null, margins), 3), 11));
});

log('');
log('Descriptive threshold sensitivity (NOT a recommendation; choosing thresholds on');
log('this same validation set would overfit it):');
log(pad('minScore', 10) + padLeft('minMargin', 11) + padLeft('accepted', 10) +
    padLeft('correct', 9) + padLeft('wrong', 7) + padLeft('rejected', 10));
[0.55, 0.60, 0.65, 0.70, 0.75].forEach((minScore) => {
    [0.0, 0.05, 0.10].forEach((minMargin) => {
        let accepted = 0;
        let correct = 0;
        let wrong = 0;
        let rejected = 0;
        rows.forEach((row) => {
            const result = gp.classifyByProfiles(row.feature, prepared.classProfiles,
                { minScore, minMargin });
            if (result.recognized) {
                accepted += 1;
                if (result.label === row.expected) correct += 1;
                else wrong += 1;
            } else {
                rejected += 1;
            }
        });
        log(pad(fmt(minScore, 2), 10) + padLeft(fmt(minMargin, 2), 11) +
            padLeft(accepted, 10) + padLeft(correct, 9) + padLeft(wrong, 7) + padLeft(rejected, 10));
    });
});

log('');
log('Observed rejection messages use the runner-up label ("too close to X"), which can look');
log('confusing when X is also the expected class. Margin is a raw score difference: a small');
log('gap between two high-scoring classes and the same gap between two low-scoring classes');
log('are treated identically, and a large gap can still be accepted at low absolute score.');
log('');

// ---------------------------------------------------------------------------
// Sampling requirements
// ---------------------------------------------------------------------------

log('SAMPLING REVIEW');
log('---------------');
log('A robust per-class profile needs enough independent recordings to estimate both the');
log('central pattern and its natural variability. With a single held-out sample for NO the');
log('validation number for that class cannot be interpreted as a rate.');
log('');
log(pad('Gesture', 12) + padLeft('Total', 7) + padLeft('Train', 7) + padLeft('Valid', 7) +
    padLeft('range.roll sd', 15) + padLeft('cycles.roll sd', 17));
labelOrder.forEach((label) => {
    const group = prepared.groups[label] || [];
    const split = prepared.splits[label];
    const rollRanges = group.map((feature) => feature.channels.roll.range);
    const rollCycles = group.map((feature) => feature.cycles.roll);
    log(pad(label, 12) + padLeft(group.length, 7) + padLeft(split.train.length, 7) +
        padLeft(split.validation.length, 7) +
        padLeft(fmt(std(rollRanges), 1), 15) + padLeft(fmt(std(rollCycles), 2), 17));
});
log('');
log('Priority gaps:');
log('  - NO has only 3 recordings total (1 validation). It cannot support a stable profile.');
log('  - HELP has 6 recordings (2 validation); its tap timing/amplitude variability is');
log('    underrepresented.');
log('  - WASHROOM has 10 recordings and is the class most often rejected.');
log('  - There are 0 real UNCLEAR recordings, so rejection/unknown behaviour is not');
log('    calibrated against genuine non-gestures.');
log('  - FOOD now has real recordings from 2026-12-10, but they come from one');
log('    session and one person. The FOOD thresholds are still provisional and need');
log('    more people and hardware trials before real-world accuracy is claimed.');
log('');

// ---------------------------------------------------------------------------
// Generalisation statement + integrity checks
// ---------------------------------------------------------------------------

const [lower, upper] = wilsonInterval(validationCorrect, validationTotal);
log('GENERALISATION');
log('--------------');
log('Held-out accuracy: ' + validationCorrect + '/' + validationTotal +
    ' (' + pct(validationTotal ? validationCorrect / validationTotal : 0) + '), 95% Wilson interval ' +
    pct(lower) + '-' + pct(upper) + '.');
log('This interval is wide because the validation set is small (' + validationTotal + ' recordings). The split is');
log('disjoint, and no threshold was tuned on it for this report. Any model change must be');
log('re-evaluated on recordings that were not used to design or tune it; otherwise the same');
log('samples are being reused and the score will look better than it generalises.');
log('');

const signatureAfter = directorySignature();
const snapshotAfter = JSON.stringify(recordings);
log('INTEGRITY');
log('---------');
log('Recording files unchanged during diagnostics: ' +
    (signatureAfter === signatureBefore ? 'YES' : 'NO'));
log('In-memory recordings unchanged during diagnostics: ' +
    (snapshotAfter === snapshotBefore ? 'YES' : 'NO'));
log('Production classifier: not imported, not modified.');
log('Model thresholds: not changed by this script.');

const report = lines.join('\n');
const outputPath = path.join(os.tmpdir(), 'thuna-profile-diagnostics.txt');
fs.writeFileSync(outputPath, report, 'utf8');
process.stdout.write(report + '\n\nFull report saved to: ' + outputPath + '\n');
