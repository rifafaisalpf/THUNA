(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaGestureProfiles = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const analysisModule = (typeof module === 'object' && module.exports)
        ? require('./gestureAnalysis')
        : root.thunaGestureAnalysis;
    const storageModule = (typeof module === 'object' && module.exports)
        ? require('./gestureStorage')
        : root.thunaGestureStorage;
    const chartsModule = (typeof module === 'object' && module.exports)
        ? require('./gestureCharts')
        : root.thunaGestureCharts;

    const CHANNELS = ['roll', 'pitch', 'yaw', 'ax', 'ay', 'az', 'gx', 'gy', 'gz'];
    const ORIENTATION = ['roll', 'pitch', 'yaw'];
    const GYRO = ['gx', 'gy', 'gz'];
    const TEMPLATE_KEYS = ['roll', 'pitch', 'yaw', 'gyroMag', 'motion'];
    const TEMPLATE_LEN = 64;
    const EXPERIMENTAL_PREFIX = 'EXPERIMENTAL_';
    const COLORS = {
        roll: '#2563eb', pitch: '#16a34a', yaw: '#dc2626',
        ax: '#0ea5e9', ay: '#14b8a6', az: '#6366f1',
        gx: '#f59e0b', gy: '#8b5cf6', gz: '#ec4899',
        gyroMag: '#0f766e', motion: '#64748b'
    };
    const UNITS = {
        roll: '\u00b0', pitch: '\u00b0', yaw: '\u00b0',
        ax: 'g', ay: 'g', az: 'g',
        gx: '\u00b0/s', gy: '\u00b0/s', gz: '\u00b0/s'
    };

    const displayLabel = (storageModule && typeof storageModule.displayLabel === 'function')
        ? storageModule.displayLabel
        : function (label) { return String(label || 'UNCLEAR'); };

    function toNum(value, fallback) {
        const n = Number(value);
        if (Number.isFinite(n)) return n;
        return typeof fallback === 'number' ? fallback : 0;
    }

    function isExperimental(label) {
        return String(label || '').indexOf(EXPERIMENTAL_PREFIX) === 0;
    }

    function mean(values) {
        if (!values || !values.length) return 0;
        let total = 0;
        for (let i = 0; i < values.length; i += 1) total += values[i];
        return total / values.length;
    }

    function median(values) {
        if (!values || !values.length) return 0;
        const sorted = values.slice().sort((a, b) => a - b);
        const pos = (sorted.length - 1) / 2;
        const lo = Math.floor(pos);
        const hi = Math.ceil(pos);
        return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    function stdDev(values, avg) {
        if (!values || values.length < 2) return 0;
        const m = typeof avg === 'number' ? avg : mean(values);
        let total = 0;
        for (let i = 0; i < values.length; i += 1) {
            const d = values[i] - m;
            total += d * d;
        }
        return Math.sqrt(total / values.length);
    }

    function statOf(values) {
        const clean = (values || []).filter((v) => typeof v === 'number' && Number.isFinite(v));
        if (!clean.length) {
            return { count: 0, mean: 0, median: 0, std: 0, min: 0, max: 0 };
        }
        const m = mean(clean);
        const sorted = clean.slice().sort((a, b) => a - b);
        return {
            count: clean.length,
            mean: m,
            median: median(clean),
            std: stdDev(clean, m),
            min: sorted[0],
            max: sorted[sorted.length - 1]
        };
    }

    function channelStats(values) {
        const stats = statOf(values);
        stats.range = stats.max - stats.min;
        return stats;
    }

    function normalizeSeries(values) {
        const n = values.length;
        if (!n) return [];
        let lo = values[0];
        let hi = values[0];
        for (let i = 1; i < n; i += 1) {
            if (values[i] < lo) lo = values[i];
            if (values[i] > hi) hi = values[i];
        }
        const span = hi - lo;
        if (span < 1e-9) return values.map(() => 0);
        return values.map((v) => (v - lo) / span);
    }

    function resampleLinear(values, targetLen) {
        const n = values.length;
        if (!n) return new Array(targetLen).fill(0);
        if (n === 1) return new Array(targetLen).fill(values[0]);
        if (targetLen <= 1) return [values[0]];
        const out = new Array(targetLen);
        for (let i = 0; i < targetLen; i += 1) {
            const t = (i * (n - 1)) / (targetLen - 1);
            const i0 = Math.floor(t);
            const i1 = Math.min(n - 1, i0 + 1);
            const f = t - i0;
            out[i] = values[i0] * (1 - f) + values[i1] * f;
        }
        return out;
    }

    /** Dynamic Time Warping distance normalised by path length. */
    function dtwDistance(a, b) {
        const n = a ? a.length : 0;
        const m = b ? b.length : 0;
        if (!n || !m) return Infinity;
        const dp = new Array(n + 1);
        for (let i = 0; i <= n; i += 1) {
            dp[i] = new Array(m + 1).fill(Infinity);
        }
        dp[0][0] = 0;
        for (let i = 1; i <= n; i += 1) {
            for (let j = 1; j <= m; j += 1) {
                const cost = Math.abs(a[i - 1] - b[j - 1]);
                dp[i][j] = cost + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
            }
        }
        return dp[n][m] / (n + m);
    }

    /**
     * Extract per-recording features from an actual recording. Time-series are
     * normalised and resampled so duration/speed differences do not dominate
     * the comparison.
     */
    function extractFeatures(recording) {
        const rec = recording || {};
        const samples = Array.isArray(rec.samples) ? rec.samples : [];
        if (samples.length < 3) return null;

        const metrics = (analysisModule && typeof analysisModule.analyseRecording === 'function')
            ? analysisModule.analyseRecording(rec)
            : null;
        if (!metrics || !metrics.valid) return null;

        let active = samples;
        if (typeof metrics.activeStartIndex === 'number' &&
            typeof metrics.activeEndIndex === 'number' &&
            metrics.activeEndIndex > metrics.activeStartIndex) {
            active = samples.slice(metrics.activeStartIndex, metrics.activeEndIndex + 1);
        }
        if (active.length < 3) active = samples;

        const channels = {};
        CHANNELS.forEach((name) => {
            channels[name] = channelStats(active.map((s) => toNum(s[name])));
        });

        const timeSeries = {};
        TEMPLATE_KEYS.forEach((key) => {
            let values;
            if (key === 'gyroMag') {
                values = active.map((s) => {
                    const gx = toNum(s.gx);
                    const gy = toNum(s.gy);
                    const gz = toNum(s.gz);
                    return Math.sqrt(gx * gx + gy * gy + gz * gz);
                });
            } else {
                values = active.map((s) => toNum(s[key]));
            }
            timeSeries[key] = resampleLinear(normalizeSeries(values), TEMPLATE_LEN);
        });

        const times = active.map((s) => toNum(s.timestamp));

        return {
            name: rec.name || '(unnamed)',
            label: rec.label || 'UNCLEAR',
            sampleCount: samples.length,
            activeSampleCount: active.length,
            durationMs: Number(metrics.durationMs) ||
                (times.length ? times[times.length - 1] - times[0] : 0),
            activeDurationMs: Number(metrics.activeDurationMs) || 0,
            dominantAxis: metrics.dominantAxis,
            crossAxisRatio: toNum(metrics.crossAxisRatio),
            channels,
            cycles: {
                roll: toNum(metrics.cycles && metrics.cycles.roll),
                pitch: toNum(metrics.cycles && metrics.cycles.pitch),
                yaw: toNum(metrics.cycles && metrics.cycles.yaw)
            },
            circle: {
                turns: toNum(metrics.circle && metrics.circle.turns),
                netTurns: toNum(metrics.circle && metrics.circle.netTurns),
                absoluteTurns: toNum(metrics.circle && metrics.circle.absoluteTurns),
                roundness: toNum(metrics.circle && metrics.circle.roundness),
                smoothness: toNum(metrics.circle && metrics.circle.smoothness)
            },
            rhythmRatio: toNum(metrics.speed && metrics.speed.rhythmRatio),
            cycleSec: toNum(metrics.speed && metrics.speed.cycleSec),
            amplitudeVariation: toNum(metrics.amplitude && metrics.amplitude.variation),
            peakGyro: toNum(metrics.amplitude && metrics.amplitude.peakGyro),
            swings: {
                roll: toNum(metrics.swings && metrics.swings.roll && metrics.swings.roll.swings),
                pitch: toNum(metrics.swings && metrics.swings.pitch && metrics.swings.pitch.swings),
                yaw: toNum(metrics.swings && metrics.swings.yaw && metrics.swings.yaw.swings)
            },
            direction: (function () {
                const net = toNum(metrics.circle && metrics.circle.netTurns);
                if (Math.abs(net) < 0.1) return 'none';
                return net > 0 ? 'positive' : 'negative';
            })(),
            timeSeries
        };
    }

    /**
     * Deterministic train/validation split that guarantees the same recording
     * never appears in both sets. Always keeps at least one training item when
     * possible.
     */
    function splitTrainValidation(features, validationFraction) {
        const items = (features || []).slice()
            .sort((a, b) => String(a.name).localeCompare(String(b.name)));
        const frac = typeof validationFraction === 'number' ? validationFraction : 0.3;
        const n = items.length;
        if (n <= 1) return { train: items.slice(), validation: [] };
        let nVal = Math.round(n * frac);
        nVal = Math.max(1, Math.min(n - 1, nVal));
        return {
            train: items.slice(0, n - nVal),
            validation: items.slice(n - nVal)
        };
    }

    function aggregateReadings(features) {
        const out = {};
        CHANNELS.forEach((ch) => {
            out[ch] = statOf(features.map((f) => f.channels[ch].mean));
        });
        return out;
    }

    function aggregateVariation(features) {
        const out = {};
        CHANNELS.forEach((ch) => {
            out[ch] = statOf(features.map((f) => f.channels[ch].std));
        });
        return out;
    }

    /** Build a reference profile from the training split only. */
    function buildReferenceProfile(trainFeatures) {
        if (!trainFeatures || !trainFeatures.length) return null;

        const template = {};
        TEMPLATE_KEYS.forEach((key) => {
            const acc = new Array(TEMPLATE_LEN).fill(0);
            let count = 0;
            trainFeatures.forEach((f) => {
                const series = f.timeSeries && f.timeSeries[key];
                if (!series) return;
                for (let i = 0; i < TEMPLATE_LEN; i += 1) acc[i] += series[i] || 0;
                count += 1;
            });
            const denom = count || 1;
            for (let i = 0; i < TEMPLATE_LEN; i += 1) acc[i] /= denom;
            template[key] = acc;
        });

        return {
            count: trainFeatures.length,
            readings: aggregateReadings(trainFeatures),
            variation: aggregateVariation(trainFeatures),
            rangeFeatures: (function () {
                const out = {};
                CHANNELS.forEach((ch) => {
                    out[ch] = statOf(trainFeatures.map((f) => f.channels[ch].range));
                });
                return out;
            })(),
            cycles: {
                roll: statOf(trainFeatures.map((f) => f.cycles.roll)),
                pitch: statOf(trainFeatures.map((f) => f.cycles.pitch)),
                yaw: statOf(trainFeatures.map((f) => f.cycles.yaw))
            },
            circle: {
                turns: statOf(trainFeatures.map((f) => f.circle.turns)),
                netTurns: statOf(trainFeatures.map((f) => f.circle.netTurns)),
                roundness: statOf(trainFeatures.map((f) => f.circle.roundness)),
                smoothness: statOf(trainFeatures.map((f) => f.circle.smoothness))
            },
            rhythmRatio: statOf(trainFeatures.map((f) => f.rhythmRatio)),
            cycleSec: statOf(trainFeatures.map((f) => f.cycleSec)),
            amplitudeVariation: statOf(trainFeatures.map((f) => f.amplitudeVariation)),
            peakGyro: statOf(trainFeatures.map((f) => f.peakGyro)),
            swings: {
                roll: statOf(trainFeatures.map((f) => f.swings.roll)),
                pitch: statOf(trainFeatures.map((f) => f.swings.pitch)),
                yaw: statOf(trainFeatures.map((f) => f.swings.yaw))
            },
            durationMs: statOf(trainFeatures.map((f) => f.durationMs)),
            sampleCount: statOf(trainFeatures.map((f) => f.sampleCount)),
            template,
            featureList: trainFeatures.map((f) => f.name)
        };
    }

    function zScore(value, stat) {
        if (!stat) return 0;
        let s = stat.std;
        if (!(s > 1e-6)) s = Math.max(Math.abs(stat.mean), 1) * 0.15;
        return Math.min(3, Math.abs(value - stat.mean) / s);
    }

    function similarityToProfile(features, profile, options) {
        if (!features || !profile) return { score: 0, details: {} };
        const dtw = {};
        ['roll', 'pitch', 'yaw', 'gyroMag'].forEach((key) => {
            const a = features.timeSeries[key];
            const b = profile.template[key];
            dtw[key] = (a && b) ? dtwDistance(a, b) : 1;
        });
        const dtwAvg = (dtw.roll * 1.1 + dtw.pitch * 1.1 + dtw.yaw * 0.9 + dtw.gyroMag * 0.8) / 4;

        const z = [];
        ORIENTATION.forEach((ch) => {
            z.push(zScore(features.channels[ch].range, profile.rangeFeatures[ch]));
            z.push(zScore(features.channels[ch].mean, profile.readings[ch]));
        });
        z.push(zScore(features.cycles.roll, profile.cycles.roll));
        z.push(zScore(features.cycles.pitch, profile.cycles.pitch));
        z.push(zScore(features.cycles.yaw, profile.cycles.yaw));
        z.push(zScore(features.circle.turns, profile.circle.turns));
        const zAvg = mean(z) / 3;

        const combined = 2.5 * dtwAvg + 0.6 * zAvg;
        const score = Math.max(0, Math.min(1, 1 / (1 + combined)));
        return {
            score,
            details: { dtw, dtwAvg, featureZ: zAvg, combined }
        };
    }

    /** Pairwise similarity (0..1) between two recording feature sets. */
    function pairwiseSimilarity(a, b) {
        if (!a || !b) return 0;
        const keys = ['roll', 'pitch', 'yaw', 'gyroMag'];
        let total = 0;
        keys.forEach((key) => {
            total += dtwDistance(a.timeSeries[key], b.timeSeries[key]);
        });
        const dtwAvg = total / keys.length;
        return Math.max(0, Math.min(1, 1 / (1 + 3 * dtwAvg)));
    }

    /**
     * Compare a new gesture feature set against reference profiles. Returns an
     * explicit rejection instead of forcing a classification when confidence or
     * margin is insufficient.
     */
    function classifyByProfiles(features, profilesByLabel, options) {
        const opts = options || {};
        const minScore = typeof opts.minScore === 'number' ? opts.minScore : 0.6;
        const minMargin = typeof opts.minMargin === 'number' ? opts.minMargin : 0.05;
        const labels = Object.keys(profilesByLabel || {});

        if (!features) {
            return { label: null, recognized: false, score: 0, margin: 0, reason: 'No features.', scored: [] };
        }
        if (!labels.length) {
            return { label: null, recognized: false, score: 0, margin: 0, reason: 'No reference profiles available.', scored: [] };
        }

        const scored = labels.map((label) => {
            const sim = similarityToProfile(features, profilesByLabel[label], opts);
            return { label, score: sim.score, details: sim.details };
        }).sort((a, b) => b.score - a.score);

        const best = scored[0];
        const second = scored[1] || { score: 0 };
        const margin = best.score - second.score;

        if (best.score < minScore) {
            return {
                label: null, recognized: false, score: best.score, margin,
                reason: 'Confidence too low (' + best.score.toFixed(2) + ' < ' + minScore + ').',
                scored
            };
        }
        if (scored.length > 1 && margin < minMargin) {
            return {
                label: null, recognized: false, score: best.score, margin,
                reason: 'Ambiguous: too close to ' + second.label + ' (margin ' + margin.toFixed(2) + ').',
                scored
            };
        }
        return { label: best.label, recognized: true, score: best.score, margin, reason: null, scored };
    }

    function buildFeatures(recordings) {
        const features = [];
        const invalid = [];
        (recordings || []).forEach((rec) => {
            const f = extractFeatures(rec);
            if (f) features.push(f);
            else invalid.push({ name: rec && rec.name, label: rec && rec.label });
        });
        return { features, invalid };
    }

    function groupFeatures(features) {
        const groups = {};
        (features || []).forEach((f) => {
            if (!groups[f.label]) groups[f.label] = [];
            groups[f.label].push(f);
        });
        Object.keys(groups).forEach((label) => {
            groups[label].sort((a, b) => String(a.name).localeCompare(String(b.name)));
        });
        return groups;
    }

    function evaluateProfiles(classProfiles, splits, options) {
        const opts = options || {};
        const classLabels = Object.keys(classProfiles || {});

        function run(useTrain) {
            const rows = [];
            Object.keys(splits || {}).forEach((label) => {
                if (isExperimental(label)) return;
                const split = splits[label];
                const set = useTrain ? split.train : split.validation;
                (set || []).forEach((features) => {
                    const result = classifyByProfiles(features, classProfiles, opts);
                    const predicted = result.recognized ? result.label : 'REJECT';
                    const expected = label === 'UNCLEAR' ? 'REJECT' : label;
                    const correct = expected === 'REJECT'
                        ? predicted === 'REJECT'
                        : predicted === expected;
                    rows.push({
                        name: features.name,
                        expected: label,
                        predicted,
                        score: result.score,
                        margin: result.margin,
                        reason: result.reason,
                        correct
                    });
                });
            });
            return rows;
        }

        const validationRows = run(false);
        const trainRows = run(true);

        const expectedLabels = [];
        Object.keys(splits || {}).forEach((label) => {
            if (isExperimental(label)) return;
            const key = label === 'UNCLEAR' ? 'REJECT' : label;
            if (expectedLabels.indexOf(key) === -1) expectedLabels.push(key);
        });
        if (expectedLabels.indexOf('REJECT') === -1) expectedLabels.push('REJECT');

        const predictedLabels = expectedLabels.slice();

        const confusion = {};
        expectedLabels.forEach((e) => {
            confusion[e] = {};
            predictedLabels.forEach((p) => { confusion[e][p] = 0; });
        });
        validationRows.forEach((row) => {
            const e = row.expected === 'UNCLEAR' ? 'REJECT' : row.expected;
            if (!confusion[e]) confusion[e] = {};
            if (typeof confusion[e][row.predicted] !== 'number') confusion[e][row.predicted] = 0;
            confusion[e][row.predicted] += 1;
        });

        const correct = validationRows.filter((r) => r.correct).length;
        const trainCorrect = trainRows.filter((r) => r.correct).length;

        return {
            rows: validationRows,
            trainRows,
            expectedLabels,
            predictedLabels,
            confusion,
            total: validationRows.length,
            correct,
            accuracy: validationRows.length ? correct / validationRows.length : 0,
            trainTotal: trainRows.length,
            trainCorrect,
            trainAccuracy: trainRows.length ? trainCorrect / trainRows.length : 0,
            classLabels,
            rejected: validationRows.filter((r) => r.predicted === 'REJECT').length
        };
    }

    /** Build features, split, reference profiles and evaluation in one pass. */
    function prepare(recordings, options) {
        const opts = options || {};
        const built = buildFeatures(recordings);
        const groups = groupFeatures(built.features);

        const splits = {};
        const profiles = {};
        Object.keys(groups).forEach((label) => {
            const split = splitTrainValidation(groups[label], opts.validationFraction);
            splits[label] = split;
            const profile = buildReferenceProfile(split.train);
            if (profile) profiles[label] = profile;
        });

        const classProfiles = {};
        Object.keys(profiles).forEach((label) => {
            if (label === 'UNCLEAR' || isExperimental(label)) return;
            classProfiles[label] = profiles[label];
        });

        const evaluation = evaluateProfiles(classProfiles, splits, opts);

        return {
            features: built.features,
            invalid: built.invalid,
            groups,
            splits,
            profiles,
            classProfiles,
            evaluation,
            options: opts
        };
    }

    // ---------------------------------------------------------------------
    // Rendering helpers
    // ---------------------------------------------------------------------

    function num(value, digits) {
        return (typeof value === 'number' && Number.isFinite(value))
            ? value.toFixed(digits === undefined ? 1 : digits)
            : 'n/a';
    }

    function readingsTable(readings, variation) {
        const rows = CHANNELS.map((ch) => {
            const r = readings[ch] || {};
            const v = variation && variation[ch];
            return '<tr><td><span class="gp-swatch" style="background:' + (COLORS[ch] || '#94a3b8') +
                '"></span>' + ch + '</td><td>' + esc(UNITS[ch] || '') + '</td>' +
                '<td>' + num(r.mean) + '</td><td>' + num(r.median) + '</td>' +
                '<td>' + num(r.std) + '</td><td>' + num(r.min) + ' \u2013 ' + num(r.max) + '</td>' +
                '<td>' + (v ? num(v.mean) : '\u2014') + '</td></tr>';
        }).join('');
        return '<table class="gp-table"><thead><tr>' +
            '<th>Channel</th><th>Unit</th><th>Avg</th><th>Median</th><th>Std</th>' +
            '<th>Min \u2013 Max</th><th>Within-rec std</th></tr></thead><tbody>' +
            rows + '</tbody></table>';
    }

    function esc(value) {
        return chartsModule && chartsModule.esc
            ? chartsModule.esc(value)
            : String(value === undefined || value === null ? '' : value);
    }

    function templateCharts(profile) {
        if (!profile || !profile.template || !chartsModule) return '';
        const xs = [];
        for (let i = 0; i < TEMPLATE_LEN; i += 1) xs.push(i / (TEMPLATE_LEN - 1));
        const orientation = chartsModule.lineChart({
            title: 'Reference orientation template (normalised)',
            width: 520, height: 130, xValues: xs, xUnit: 'pct',
            series: ORIENTATION.map((key) => ({
                name: key, color: COLORS[key], values: profile.template[key]
            }))
        });
        const gyro = chartsModule.lineChart({
            title: 'Reference gyro-magnitude template (normalised)',
            width: 520, height: 120, xValues: xs, xUnit: 'pct',
            series: [{
                name: 'gyroMag', color: COLORS.gyroMag, values: profile.template.gyroMag
            }]
        });
        return orientation + gyro;
    }

    function recordingCharts(recording) {
        if (!chartsModule) return '';
        const samples = (recording && Array.isArray(recording.samples)) ? recording.samples : [];
        if (samples.length < 2) {
            return '<div class="gp-note">Not enough samples to plot this recording.</div>';
        }
        const base = toNum(samples[0].timestamp);
        const xs = samples.map((s) => {
            const elapsed = Number(s.elapsedMs);
            if (Number.isFinite(elapsed)) return elapsed;
            return toNum(s.timestamp) - base;
        });
        const orientation = chartsModule.lineChart({
            title: 'Orientation (deg)',
            width: 520, height: 130, xValues: xs, xUnit: 'ms',
            series: ORIENTATION.map((key) => ({
                name: key, color: COLORS[key], values: samples.map((s) => toNum(s[key]))
            }))
        });
        const gyro = chartsModule.lineChart({
            title: 'Gyroscope (deg/s)',
            width: 520, height: 120, xValues: xs, xUnit: 'ms',
            series: GYRO.map((key) => ({
                name: key, color: COLORS[key], values: samples.map((s) => toNum(s[key]))
            }))
        });
        return orientation + gyro;
    }

    function similarityMatrixHtml(features, options) {
        const opts = options || {};
        const n = features.length;
        if (n < 2) {
            return '<p class="gp-note">Only one recording for this gesture; pairwise comparison needs at least two.</p>';
        }

        const matrix = [];
        for (let i = 0; i < n; i += 1) {
            matrix[i] = [];
            for (let j = 0; j < n; j += 1) {
                matrix[i][j] = i === j ? 1 : pairwiseSimilarity(features[i], features[j]);
            }
        }

        if (n > (opts.matrixLimit || 16)) {
            const pairScores = [];
            for (let i = 0; i < n; i += 1) {
                for (let j = i + 1; j < n; j += 1) {
                    pairScores.push({ score: matrix[i][j], a: i, b: j });
                }
            }
            pairScores.sort((x, y) => y.score - x.score);
            const avg = mean(pairScores.map((p) => p.score));
            return '<p class="gp-note">' + n + ' recordings: mean pairwise similarity ' +
                Math.round(avg * 100) + '%. Closest pairs: ' +
                pairScores.slice(0, 3).map((p) =>
                    'R' + (p.a + 1) + '\u2013R' + (p.b + 1) + ' (' + Math.round(p.score * 100) + '%)'
                ).join(', ') + '.</p>';
        }

        let head = '<tr><th></th>';
        for (let j = 0; j < n; j += 1) head += '<th>R' + (j + 1) + '</th>';
        head += '</tr>';

        let body = '';
        for (let i = 0; i < n; i += 1) {
            body += '<tr><th>R' + (i + 1) + '</th>';
            for (let j = 0; j < n; j += 1) {
                const pct = Math.round(matrix[i][j] * 100);
                const bg = i === j ? '#e2e8f0'
                    : 'rgba(37, 99, 235, ' + (0.06 + 0.5 * matrix[i][j]).toFixed(2) + ')';
                body += '<td style="background:' + bg + '">' + (i === j ? '\u2014' : pct) + '</td>';
            }
            body += '</tr>';
        }

        const legend = features.map((f, i) =>
            '<li>R' + (i + 1) + ' = ' + esc(f.name) + '</li>').join('');

        return '<table class="gp-matrix"><thead>' + head + '</thead><tbody>' + body +
            '</tbody></table><ul class="gp-legend">' + legend + '</ul>';
    }

    function recordingBlock(features, recording, profile) {
        const sim = profile ? similarityToProfile(features, profile) : null;
        const r = features;
        const ranges = 'R ' + num(r.channels.roll.range, 1) + '\u00b0 / ' +
            'P ' + num(r.channels.pitch.range, 1) + '\u00b0 / ' +
            'Y ' + num(r.channels.yaw.range, 1) + '\u00b0';
        const summary = r.sampleCount + ' samples \u00b7 ' +
            (r.durationMs / 1000).toFixed(2) + ' s \u00b7 ' +
            'dominant ' + esc(r.dominantAxis) + ' \u00b7 ' + ranges +
            ' \u00b7 cycles ' + num(r.cycles.roll, 1) + '/' + num(r.cycles.pitch, 1) +
            '/' + num(r.cycles.yaw, 1) +
            ' \u00b7 turns ' + num(r.circle.turns, 2) +
            ' (net ' + num(r.circle.netTurns, 2) + ', ' + esc(r.direction) + ')' +
            ' \u00b7 peak gyro ' + num(r.peakGyro, 0) + ' \u00b0/s' +
            (sim ? ' \u00b7 similarity ' + Math.round(sim.score * 100) + '%' : '');

        let body = '<table class="gp-table gp-table-compact"><thead><tr>' +
            '<th>Channel</th><th>Avg</th><th>Median</th><th>Std</th><th>Range</th>' +
            '</tr></thead><tbody>';
        CHANNELS.forEach((ch) => {
            const c = r.channels[ch];
            body += '<tr><td>' + ch + '</td><td>' + num(c.mean) + '</td><td>' +
                num(c.median) + '</td><td>' + num(c.std) + '</td><td>' + num(c.range) + '</td></tr>';
        });
        body += '</tbody></table>';
        body += '<div class="gp-charts">' + recordingCharts(recording) + '</div>';

        return '<details class="gp-rec" open><summary><span class="gp-rec-name">' +
            esc(r.name) + '</span><span class="gp-rec-summary">' + summary +
            '</span></summary><div class="gp-rec-body">' + body + '</div></details>';
    }

    function renderGestureCard(label, prep, recByName, options) {
        const group = prep.groups[label] || [];
        const profile = prep.profiles[label];
        const split = prep.splits[label];
        const shown = displayLabel(label);
        const count = group.length;

        const parts = [];
        parts.push('<section class="gp-card">');
        parts.push('<div class="gp-card-head"><h4>' + esc(shown) +
            '</h4><span class="gp-badge">' + count + ' recording' +
            (count === 1 ? '' : 's') + '</span></div>');

        if (split) {
            parts.push('<p class="gp-meta">Reference profile built from ' + split.train.length +
                ' training recording' + (split.train.length === 1 ? '' : 's') + '; ' +
                split.validation.length + ' held-out validation recording' +
                (split.validation.length === 1 ? '' : 's') + '.</p>');
        }

        parts.push('<div class="gp-sub">Average / median / standard deviation of sensor readings (' +
            count + ' recording' + (count === 1 ? '' : 's') + ')</div>');
        parts.push(readingsTable(aggregateReadings(group), aggregateVariation(group)));

        if (profile) {
            parts.push('<div class="gp-sub">Reference profile (training split only, n=' +
                profile.count + ')</div>');
            parts.push(readingsTable(profile.readings, profile.variation));
            parts.push('<div class="gp-charts">' + templateCharts(profile) + '</div>');
            parts.push('<p class="gp-meta">Average cycles: roll ' + num(profile.cycles.roll.mean, 2) +
                ', pitch ' + num(profile.cycles.pitch.mean, 2) +
                ', yaw ' + num(profile.cycles.yaw.mean, 2) +
                ' \u00b7 swings roll/pitch/yaw ' + num(profile.swings.roll.mean, 1) + '/' +
                num(profile.swings.pitch.mean, 1) + '/' + num(profile.swings.yaw.mean, 1) +
                ' \u00b7 circle turns ' + num(profile.circle.turns.mean, 2) +
                ' (net ' + num(profile.circle.netTurns.mean, 2) + ')' +
                ' \u00b7 peak gyro ' + num(profile.peakGyro.mean, 0) + ' \u00b0/s' +
                ' \u00b7 rhythm ratio ' + num(profile.rhythmRatio.mean, 2) +
                ' \u00b7 active duration ' + num(profile.durationMs.mean, 0) + ' ms</p>');
        }

        parts.push('<div class="gp-sub">Similarity between individual recordings (DTW, 100 = identical)</div>');
        parts.push(similarityMatrixHtml(group, options));

        parts.push('<div class="gp-sub">Individual recordings and graphs</div>');
        parts.push('<div class="gp-recordings">');
        group.forEach((features) => {
            const recording = recByName[features.name];
            parts.push(recordingBlock(features, recording, profile));
        });
        parts.push('</div>');

        parts.push('</section>');
        return parts.join('');
    }

    function orderedLabels(groups) {
        const order = [];
        const canonical = (storageModule && Array.isArray(storageModule.LABELS))
            ? storageModule.LABELS
            : ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP', 'UNCLEAR'];
        canonical.forEach((label) => {
            if (groups[label] && groups[label].length) order.push(label);
        });
        Object.keys(groups).forEach((label) => {
            if (order.indexOf(label) === -1 && groups[label].length) order.push(label);
        });
        return order;
    }

    function confusionHtml(evaluation) {
        const expected = evaluation.expectedLabels || [];
        const predicted = evaluation.predictedLabels || [];
        if (!expected.length) return '<p class="gp-note">No validation samples.</p>';
        let head = '<tr><th>expected \\ predicted</th>';
        predicted.forEach((p) => { head += '<th>' + esc(displayLabel(p)) + '</th>'; });
        head += '</tr>';
        let body = '';
        expected.forEach((e) => {
            body += '<tr><th>' + esc(displayLabel(e)) + '</th>';
            predicted.forEach((p) => {
                const value = (evaluation.confusion[e] && evaluation.confusion[e][p]) || 0;
                const strong = e === p && value > 0;
                body += '<td style="' + (strong ? 'font-weight:700;background:#dcfce7;' : '') +
                    '">' + value + '</td>';
            });
            body += '</tr>';
        });
        return '<table class="gp-table gp-confusion"><thead>' + head +
            '</thead><tbody>' + body + '</tbody></table>';
    }

    function renderAnalysisHtml(recordings, options) {
        const prep = prepare(recordings, options || {});
        const recByName = {};
        (recordings || []).forEach((r) => { if (r && r.name) recByName[r.name] = r; });

        const labels = orderedLabels(prep.groups);
        const parts = [];
        parts.push('<div class="gp-report">');

        const counts = labels.map((l) =>
            esc(displayLabel(l)) + ': ' + prep.groups[l].length).join(' \u00b7 ');
        parts.push('<div class="gp-header"><strong>Gesture analysis</strong> \u2014 ' +
            prep.features.length + ' valid recording' + (prep.features.length === 1 ? '' : 's') +
            (prep.invalid.length ? ', ' + prep.invalid.length + ' skipped' : '') +
            '.<br><span class="gp-meta">' + counts + '</span></div>');

        if (!labels.length) {
            parts.push('<p class="gp-note">No valid recordings were available.</p>');
        }

        const ev = prep.evaluation;
        parts.push('<div class="gp-header gp-header-eval"><strong>Data-driven profile check (held out)</strong><br>' +
            'Validation accuracy: <strong>' + ev.correct + '/' + ev.total + '</strong>' +
            (ev.total ? ' (' + Math.round(ev.accuracy * 100) + '%)' : '') +
            ' \u00b7 rejected as unclear: ' + ev.rejected +
            ' \u00b7 training accuracy (reference only): ' +
            (ev.trainTotal ? Math.round(ev.trainAccuracy * 100) + '%' : 'n/a') +
            '<br><span class="gp-meta">Train and validation recordings are kept separate. ' +
            'Production classifier.js and live YES/NO recognition are unchanged.</span></div>');
        parts.push(confusionHtml(ev));
        const wrong = ev.rows.filter((r) => !r.correct);
        if (wrong.length) {
            parts.push('<details class="gp-rec"><summary>Misclassified validation recordings (' +
                wrong.length + ')</summary><ul class="gp-list">' +
                wrong.map((r) => '<li>' + esc(r.name) + ': expected ' +
                    esc(displayLabel(r.expected)) + ', got ' +
                    esc(displayLabel(r.predicted)) + ' (' + Math.round(r.score * 100) + '%)</li>').join('') +
                '</ul></details>');
        }

        labels.forEach((label) => {
            parts.push(renderGestureCard(label, prep, recByName, prep.options));
        });

        parts.push('<p class="gp-note">Read-only report. Existing recordings were not modified and no ' +
            'recognition thresholds were changed.</p>');
        parts.push('</div>');
        return parts.join('');
    }

    function formatProfileReport(prep) {
        const lines = [];
        lines.push('REFERENCE PROFILES (data-driven, training split only)');
        lines.push('====================================================');
        const labels = orderedLabels(prep.groups);
        if (!labels.length) {
            lines.push('No valid recordings.');
            return lines.join('\n');
        }
        labels.forEach((label) => {
            const profile = prep.profiles[label];
            const split = prep.splits[label];
            lines.push('');
            lines.push(displayLabel(label) + ' (train=' + split.train.length +
                ', validation=' + split.validation.length + ')');
            if (!profile) { lines.push('  (no profile)'); return; }
            lines.push('  recordings: ' + prep.groups[label].length);
            lines.push('  avg roll mean=' + num(profile.readings.roll.mean) +
                ' std=' + num(profile.readings.roll.std) +
                ' range=' + num(profile.rangeFeatures.roll.mean));
            lines.push('  avg pitch mean=' + num(profile.readings.pitch.mean) +
                ' std=' + num(profile.readings.pitch.std) +
                ' range=' + num(profile.rangeFeatures.pitch.mean));
            lines.push('  avg yaw mean=' + num(profile.readings.yaw.mean) +
                ' std=' + num(profile.readings.yaw.std) +
                ' range=' + num(profile.rangeFeatures.yaw.mean));
            lines.push('  avg gyro range gx/gy/gz=' +
                num(profile.rangeFeatures.gx.mean) + '/' +
                num(profile.rangeFeatures.gy.mean) + '/' +
                num(profile.rangeFeatures.gz.mean));
            lines.push('  cycles roll/pitch/yaw=' +
                num(profile.cycles.roll.mean, 2) + '/' +
                num(profile.cycles.pitch.mean, 2) + '/' +
                num(profile.cycles.yaw.mean, 2));
            lines.push('  circle turns=' + num(profile.circle.turns.mean, 2) +
                ' net=' + num(profile.circle.netTurns.mean, 2));
            lines.push('  swings roll/pitch/yaw=' +
                num(profile.swings.roll.mean, 1) + '/' +
                num(profile.swings.pitch.mean, 1) + '/' +
                num(profile.swings.yaw.mean, 1) +
                ' peak gyro=' + num(profile.peakGyro.mean, 0) + ' deg/s');
        });
        return lines.join('\n');
    }

    function formatValidationReport(prep) {
        const ev = prep.evaluation;
        const lines = [];
        lines.push('DATA-DRIVEN PROFILE VALIDATION (held-out recordings)');
        lines.push('===================================================');
        lines.push('Training and validation recordings are separate.');
        lines.push('');
        lines.push('Validation accuracy: ' + ev.correct + '/' + ev.total +
            (ev.total ? ' (' + Math.round(ev.accuracy * 100) + '%)' : ''));
        lines.push('Training accuracy (reference only): ' + ev.trainCorrect + '/' + ev.trainTotal);
        lines.push('Rejected as unclear: ' + ev.rejected + '/' + ev.total);
        lines.push('');
        lines.push('CONFUSION MATRIX (expected \\ predicted)');
        const expected = ev.expectedLabels || [];
        const predicted = ev.predictedLabels || [];
        lines.push(['expected\\pred'].concat(predicted).join('\t'));
        expected.forEach((e) => {
            const row = predicted.map((p) => String(
                (ev.confusion[e] && ev.confusion[e][p]) || 0));
            lines.push([e].concat(row).join('\t'));
        });
        const wrong = ev.rows.filter((r) => !r.correct);
        if (wrong.length) {
            lines.push('');
            lines.push('MISCLASSIFIED VALIDATION RECORDINGS');
            wrong.forEach((r) => {
                lines.push('  ' + r.name + ': expected ' + r.expected +
                    ', got ' + r.predicted + ' (' + Math.round(r.score * 100) + '%) ' +
                    (r.reason || ''));
            });
        }
        lines.push('');
        lines.push('Production classifier.js and live recognition are unchanged.');
        return lines.join('\n');
    }

    function renderValidationHtml(recordings, options) {
        const prep = prepare(recordings, options || {});
        const ev = prep.evaluation;
        const parts = [];
        parts.push('<div class="gp-report">');
        parts.push('<div class="gp-header"><strong>Reference-profile validation (held out)</strong><br>' +
            'Validation accuracy: <strong>' + ev.correct + '/' + ev.total + '</strong>' +
            (ev.total ? ' (' + Math.round(ev.accuracy * 100) + '%)' : '') +
            ' \u00b7 rejected ' + ev.rejected +
            '<br><span class="gp-meta">Train/validation recordings separated. ' +
            'Production classifier unchanged.</span></div>');
        parts.push(confusionHtml(ev));
        const labels = orderedLabels(prep.groups);
        const rows = labels.map((label) => {
            const split = prep.splits[label];
            const profile = prep.profiles[label];
            return '<tr><td>' + esc(displayLabel(label)) + '</td><td>' +
                (prep.groups[label] ? prep.groups[label].length : 0) + '</td><td>' +
                split.train.length + '</td><td>' + split.validation.length + '</td><td>' +
                (profile ? num(profile.circle.turns.mean, 2) : '\u2014') + '</td></tr>';
        }).join('');
        parts.push('<table class="gp-table"><thead><tr><th>Gesture</th><th>Recordings</th>' +
            '<th>Train</th><th>Validation</th><th>Avg circle turns</th></tr></thead><tbody>' +
            rows + '</tbody></table>');
        const wrong = ev.rows.filter((r) => !r.correct);
        if (wrong.length) {
            parts.push('<details class="gp-rec" open><summary>Misclassified validation recordings (' +
                wrong.length + ')</summary><ul class="gp-list">' +
                wrong.map((r) => '<li>' + esc(r.name) + ': expected ' +
                    esc(displayLabel(r.expected)) + ', got ' +
                    esc(displayLabel(r.predicted)) + ' (' + Math.round(r.score * 100) + '%) ' +
                    esc(r.reason || '') + '</li>').join('') +
                '</ul></details>');
        }
        parts.push('<p class="gp-note">Profiles are rebuilt from the selected recordings each time; ' +
            'no values are fabricated. Switch to \u201cAnalyse patterns\u201d for individual graphs.</p>');
        parts.push('</div>');
        return parts.join('');
    }

    return {
        CHANNELS,
        TEMPLATE_LEN,
        extractFeatures,
        splitTrainValidation,
        buildReferenceProfile,
        similarityToProfile,
        pairwiseSimilarity,
        classifyByProfiles,
        prepare,
        buildAllProfiles: prepare,
        evaluateProfiles,
        formatProfileReport,
        formatValidationReport,
        renderAnalysisHtml,
        renderValidationHtml,
        dtwDistance,
        normalizeSeries,
        resampleLinear
    };
}));
