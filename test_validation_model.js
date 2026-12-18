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
            confidence: result.confidence,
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
        const active = analysis.activeIndices(recording.samples || []);
        const activeSamples = active.end >= active.start ? active.end - active.start + 1 : 0;
        return {
            file: recording.name,
            label: recording.label,
            recognized: result.recognized,
            gesture: result.gesture,
            confidence: result.metrics && result.metrics.food ? result.metrics.food.confidence : null,
            cycles: result.metrics && result.metrics.food ? result.metrics.food.cycles : null,
            samples: (recording.samples || []).length,
            activeSamples,
            ignored: result.ignored,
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

    const foodRows = rows.filter((row) => row.label === 'FOOD' &&
        typeof row.confidence === 'number');
    if (foodRows.length) {
        const accepted = foodRows.filter((row) => row.gesture === 'FOOD');
        const mean = (values) => values.length
            ? values.reduce((sum, value) => sum + value, 0) / values.length
            : 0;
        console.log(`FOOD pattern confidence: mean=${mean(foodRows.map((row) => row.confidence)).toFixed(2)} ` +
            `accepted-FOOD mean=${mean(accepted.map((row) => row.confidence)).toFixed(2)} ` +
            `(n=${foodRows.length}, accepted=${accepted.length})`);
    }
}

function summariseFoodSplit(rows) {
    const food = rows.filter((row) => row.label === 'FOOD')
        .slice()
        .sort((a, b) => a.file.localeCompare(b.file));
    const reference = food.slice(0, 11);
    const validation = food.slice(11);

    function report(name, set) {
        const correct = set.filter((row) => row.gesture === 'FOOD').length;
        const rejected = set.filter((row) => !row.recognized).length;
        const yesConfusion = set.filter((row) => row.gesture === 'YES').length;
        const sparse = set.filter((row) => row.activeSamples < 5).length;
        console.log(`${name}: correct=${correct}/${set.length}, rejected=${rejected}, ` +
            `YES-confusion=${yesConfusion}, insufficient-sampling=${sparse}`);
        set.forEach((row) => {
            const outcome = row.recognized ? row.gesture : 'REJECT';
            const cycles = typeof row.cycles === 'number' ? `${row.cycles.toFixed(1)} cycles` : 'no cycle metrics';
            console.log(`  ${row.file.padEnd(42)} ${outcome.padEnd(9)} ` +
                `${String(row.activeSamples).padStart(3)} active samples, ${cycles}`);
        });
    }

    console.log('FOOD REFERENCE / VALIDATION SPLIT (REAL RECORDINGS ONLY)');
    console.log('======================================================');
    console.log('Reference is the first 11 FOOD files by name; validation is the remaining set.');
    console.log('No synthetic FOOD samples are used. Sparse files are rejected, not guessed.');
    report('Reference', reference);
    report('Validation', validation);
    console.log('');
}

function summariseWashroomSplit(rows) {
    const washroom = rows.filter((row) => row.label === 'WASHROOM')
        .slice()
        .sort((a, b) => a.file.localeCompare(b.file));
    const reference = washroom.slice(0, 7);
    const validation = washroom.slice(7);
    const falsePositives = rows.filter((row) =>
        row.label !== 'WASHROOM' && row.gesture === 'WASHROOM');

    function report(name, set) {
        const correct = set.filter((row) => row.gesture === 'WASHROOM').length;
        const rejected = set.filter((row) => !row.recognized).length;
        const cross = set.filter((row) => row.gesture && row.gesture !== 'WASHROOM').length;
        console.log(`${name}: correct=${correct}/${set.length}, rejected=${rejected}, ` +
            `cross-label=${cross}`);
        set.forEach((row) => {
            const outcome = row.recognized ? row.gesture : 'REJECT';
            console.log(`  ${row.file.padEnd(42)} ${outcome.padEnd(9)} ` +
                `${row.reason || 'recognised'}`);
        });
    }

    console.log('WASHROOM REFERENCE / VALIDATION SPLIT (REAL RECORDINGS ONLY)');
    console.log('==========================================================');
    console.log('Reference is the first 7 WASHROOM files by name; validation is the remaining set.');
    console.log('Ambiguous/incomplete arcs are rejected, not guessed. No synthetic WASHROOM data is used.');
    report('Reference', reference);
    report('Validation', validation);
    console.log(`False WASHROOM detections from other labels: ${falsePositives.length}`);
    falsePositives.forEach((row) => {
        console.log(`  ${row.label} ${row.file} -> ${row.gesture}`);
    });
    console.log('');
}

function main() {
    const { directory, randomDirectory, recordings } = loadRecordings();

    const manifestPath = path.join(__dirname, 'FOOD-RECORDING-REMOVAL.json');
    assert.equal(fs.existsSync(manifestPath), true,
        'the FOOD recording removal manifest should be present');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const stillPresent = manifest.removedFiles.filter((name) =>
        fs.existsSync(path.join(directory, name)));
    assert.equal(stillPresent.length, 0,
        `removed circular FOOD recordings must not return: ${stillPresent.join(', ')}`);

    assert.equal(storage.LABELS.indexOf('FOOD') !== -1, true, 'FOOD must be an active label');
    assert.equal(storage.LABELS.indexOf('SHAKE'), -1, 'SHAKE must not be a user-facing label');
    const staleShake = recordings.filter((recording) => recording.label === 'SHAKE');
    assert.equal(staleShake.length, 0,
        `SHAKE recordings must not be loaded: ${staleShake.map((r) => r.name).join(', ')}`);

    const oldFoodMetadata = fs.readdirSync(directory)
        .filter((name) => /\.json$/i.test(name))
        .filter((name) => /foodDirection|foodCircleCount/.test(
            fs.readFileSync(path.join(directory, name), 'utf8')));
    assert.equal(oldFoodMetadata.length, 0,
        `obsolete circular FOOD metadata must not be present: ${oldFoodMetadata.join(', ')}`);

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

    const sparseAnalysis = entries.filter((entry) => !entry.metrics.valid);
    console.log(`Sparse/incomplete analyses (reported, not discarded): ${sparseAnalysis.length}`);
    sparseAnalysis.forEach((entry) => {
        console.log(`  ${entry.name}: ${entry.metrics.reason}`);
    });
    console.log('');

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
    summariseFoodSplit(productionRows);
    summariseWashroomSplit(productionRows);

    const validationRows = classifyWithValidation(intentional);
    console.log('SEPARATE VALIDATION MODEL RESULTS (INFORMATIONAL ONLY)');
    console.log('=====================================================');
    console.log(validation.formatValidationResults(validationRows));
    console.log('validationModel.js is a candidate model from an earlier dataset;');
    console.log('it is not the production classifier and no accuracy is asserted for it here.');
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
    console.log('Validation report checks passed. FOOD and WASHROOM were rebuilt from the 2026-12-17 real');
    console.log('recordings; results above are dataset results, not a real-world accuracy claim.');
    console.log('HELP/UNCLEAR rejection remains unvalidated because no real recordings exist.');
}

main();
