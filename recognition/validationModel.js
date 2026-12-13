(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaValidationModel = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;
    const analysisModule = (typeof module === 'object' && module.exports)
        ? require('./gestureAnalysis')
        : root.thunaGestureAnalysis;

    const BASE_CONFIG = configModule.THUNA_CONFIG.validation || {};
    const AXES = ['roll', 'pitch', 'yaw'];
    const MESSAGES = {
        YES: 'YES',
        NO: 'NO',
        FOOD: 'I NEED FOOD'
    };

    function mergeConfig(base, custom) {
        const out = {};
        Object.keys(base).forEach((key) => { out[key] = base[key]; });
        Object.keys(custom || {}).forEach((key) => {
            const value = custom[key];
            if (value && typeof value === 'object' && !Array.isArray(value) &&
                base[key] && typeof base[key] === 'object' && !Array.isArray(base[key])) {
                out[key] = Object.assign({}, base[key], value);
            } else {
                out[key] = value;
            }
        });
        return out;
    }

    function between(value, range) {
        return typeof value === 'number' && Number.isFinite(value) &&
            range && value >= range.min && value <= range.max;
    }

    function fmt(value, digits) {
        return typeof value === 'number' && Number.isFinite(value)
            ? value.toFixed(digits === undefined ? 1 : digits)
            : 'n/a';
    }

    function firstFailure(checks) {
        const failed = checks.find((entry) => !entry.pass);
        return failed ? `${failed.name}: ${failed.detail}` : null;
    }

    function crossAxisRatio(metrics, axis) {
        const primary = Number(metrics.ranges[axis]) || 0;
        let secondary = 0;
        AXES.forEach((candidate) => {
            if (candidate !== axis) {
                secondary = Math.max(secondary, Number(metrics.ranges[candidate]) || 0);
            }
        });
        return primary > 0 ? secondary / primary : Infinity;
    }

    function clampUnit(value) {
        if (!Number.isFinite(value)) return 0;
        if (value < 0) return 0;
        if (value > 1) return 1;
        return value;
    }

    /** 1 inside [min, max], falling linearly to 0 across `soft` outside it. */
    function bandScore(value, min, max, soft) {
        if (!Number.isFinite(value)) return 0;
        if (value >= min && value <= max) return 1;
        const span = Math.max(Number(soft) || 0, 1e-6);
        return clampUnit(value < min ? 1 - (min - value) / span : 1 - (value - max) / span);
    }

    /**
     * Pattern confidence in [0, 1] for the validation model. Each feature is
     * scored by how comfortably it sits inside its configured band, then the
     * factors are averaged equally. It is a whole-pattern score, not a single
     * threshold, so a recording near the edge of two bands still scores well.
     */
    function linearConfidence(conf, metrics) {
        const axis = conf.axis;
        const range = Number(metrics.ranges[axis]) || 0;
        const cycles = Number(metrics.cycles[axis]) || 0;
        const cross = crossAxisRatio(metrics, axis);
        const dominance = cross > 0 ? 1 / cross : Infinity;
        const rhythm = Number(metrics.speed.rhythmRatio) || 0;

        const factors = {
            range: bandScore(range, conf.rangeDeg.min, conf.rangeDeg.max,
                Math.max(conf.rangeDeg.max - conf.rangeDeg.min, 1) * 0.5),
            cycles: bandScore(cycles, conf.cycles.min, conf.cycles.max, 1.0),
            coupling: clampUnit((1 - cross) / Math.max(1 - conf.maxCrossAxisRatio, 1e-6)),
            dominance: clampUnit(0.5 + (dominance - conf.minDominance) * 0.5),
            rhythm: clampUnit((conf.maxRhythmRatio - rhythm) / Math.max(conf.maxRhythmRatio, 1e-6))
        };

        if (conf.cycleSec) {
            factors.cycleSec = bandScore(Number(metrics.speed.cycleSec) || 0,
                conf.cycleSec.min, conf.cycleSec.max, 0.25);
        }

        const keys = Object.keys(factors);
        const score = keys.reduce((sum, key) => sum + factors[key], 0) / keys.length;
        return { score: clampUnit(score), factors };
    }

    function createValidationModel(customThresholds) {
        const cfg = mergeConfig(BASE_CONFIG, customThresholds);

        function makeResult(options) {
            return {
                recognized: Boolean(options.recognized),
                ignored: false,
                gesture: options.gesture || null,
                message: options.message || null,
                reason: options.reason || null,
                debug: options.debug || options.reason || '',
                model: cfg.VERSION || 'validation-model',
                confidence: typeof options.confidence === 'number' ? options.confidence : 0,
                metrics: options.metrics || null,
                diagnostics: {
                    checks: options.checks || [],
                    confidence: options.confidenceFactors || null
                },
                timestamp: Date.now()
            };
        }

        function accepted(label, metrics, checks, detail, confidence) {
            return makeResult({
                recognized: true,
                gesture: label,
                message: MESSAGES[label] || label,
                reason: null,
                debug: detail,
                confidence: confidence.score,
                confidenceFactors: confidence.factors,
                metrics,
                checks
            });
        }

        function rejected(reason, metrics, checks, confidence) {
            return makeResult({
                recognized: false,
                gesture: null,
                message: null,
                reason,
                confidence: confidence ? confidence.score : 0,
                confidenceFactors: confidence ? confidence.factors : null,
                metrics,
                checks
            });
        }

        function classifyLinear(label, metrics, checks) {
            const conf = cfg[label];
            const axis = conf.axis;
            const range = Number(metrics.ranges[axis]) || 0;
            const cycles = Number(metrics.cycles[axis]) || 0;
            const cross = crossAxisRatio(metrics, axis);
            const dominance = 1 / cross;
            const rhythm = metrics.speed.rhythmRatio;

            function check(name, pass, detail) {
                const entry = { name, pass: Boolean(pass), detail };
                checks.push(entry);
                return Boolean(pass);
            }

            check(`${label.toLowerCase()} ${axis} range`, between(range, conf.rangeDeg),
                `${axis} range ${fmt(range)}°, allowed ${fmt(conf.rangeDeg.min, 0)}–${fmt(conf.rangeDeg.max, 0)}°`);
            check(`${label.toLowerCase()} ${axis} cycles`, between(cycles, conf.cycles),
                `cycles ${fmt(cycles, 2)}, allowed ${fmt(conf.cycles.min, 2)}–${fmt(conf.cycles.max, 2)}`);
            check(`${label.toLowerCase()} cross-axis coupling`,
                cross <= conf.maxCrossAxisRatio,
                `secondary/primary ${fmt(cross, 2)}, max ${fmt(conf.maxCrossAxisRatio, 2)}`);
            check(`${label.toLowerCase()} dominance`, dominance >= conf.minDominance,
                `${axis} ${fmt(dominance, 2)}x next axis, need ${fmt(conf.minDominance, 2)}x`);
            check(`${label.toLowerCase()} rhythm`, rhythm <= conf.maxRhythmRatio,
                `rhythm ${fmt(rhythm, 2)}, max ${fmt(conf.maxRhythmRatio, 2)}`);

            // FOOD additionally has to be fast enough; YES/NO do not define a
            // cycle-duration band, so this guard only runs when configured.
            if (conf.cycleSec) {
                const cycleSec = Number(metrics.speed.cycleSec) || 0;
                check(`${label.toLowerCase()} cycle duration`, between(cycleSec, conf.cycleSec),
                    `${fmt(cycleSec, 2)} s/cycle, allowed ${fmt(conf.cycleSec.min, 2)}–${fmt(conf.cycleSec.max, 2)}`);
            }

            const detail = `${axis}=${fmt(range)}° cycles=${fmt(cycles, 2)} cross=${fmt(cross, 2)}`;
            if (!checks.every((entry) => entry.pass)) return null;
            return { detail, confidence: linearConfidence(conf, metrics) };
        }

        function classifyRecording(recording) {
            const metrics = analysisModule.analyseRecording(recording);
            if (!metrics.valid) {
                return rejected(`invalid recording: ${metrics.reason}`, metrics, [
                    { name: 'valid recording', pass: false, detail: metrics.reason }
                ]);
            }

            const checks = [];

            // FOOD is evaluated first so a fast 2-4 cycle up/down movement is
            // not silently forced into YES. The FOOD band is faster than YES,
            // so this ordering only decides which explanation is reported.
            let linearFailure = null;
            let best = null;
            const order = ['FOOD', 'YES', 'NO'];
            for (let i = 0; i < order.length; i++) {
                const label = order[i];
                const branchChecks = [];
                const match = classifyLinear(label, metrics, branchChecks);
                checks.push.apply(checks, branchChecks);
                if (match) {
                    if (!best || match.confidence.score > best.confidence.score) {
                        best = { label, match };
                    }
                }
                if (!linearFailure) linearFailure = firstFailure(branchChecks);
            }

            if (best) {
                return accepted(best.label, metrics, checks, best.match.detail, best.match.confidence);
            }

            return rejected(linearFailure || 'ambiguous movement: no gesture matched', metrics, checks);
        }

        return {
            MESSAGES,
            thresholds: cfg,
            classifyRecording
        };
    }

    function confusionMatrix(rows) {
        const labels = ['YES', 'NO', 'FOOD', 'REJECT'];
        const matrix = {};
        labels.forEach((expected) => {
            matrix[expected] = {};
            labels.forEach((actual) => { matrix[expected][actual] = 0; });
        });

        rows.forEach((row) => {
            const expected = row.label === 'UNCLEAR' ? 'REJECT' : row.label;
            const actual = row.recognized ? (row.gesture || 'UNKNOWN') : 'REJECT';
            if (!matrix[expected]) matrix[expected] = {};
            if (typeof matrix[expected][actual] !== 'number') matrix[expected][actual] = 0;
            matrix[expected][actual] += 1;
        });

        return matrix;
    }

    function formatConfusionMatrix(matrix) {
        const labels = ['YES', 'NO', 'FOOD', 'REJECT'];
        const lines = [];
        lines.push('expected \\ actual'.padEnd(20) + labels.map((l) => l.padStart(8)).join(''));
        labels.forEach((expected) => {
            const row = matrix[expected] || {};
            lines.push(expected.padEnd(20) + labels.map((actual) =>
                String(row[actual] || 0).padStart(8)).join(''));
        });
        return lines.join('\n');
    }

    function formatValidationResults(results) {
        const lines = [];
        lines.push('VALIDATION MODEL RESULTS (production classifier unchanged)');
        lines.push('========================================================');

        let correct = 0;
        results.forEach((entry) => {
            const expectedReject = entry.label === 'UNCLEAR';
            const ok = expectedReject
                ? !entry.recognized
                : (entry.recognized && entry.gesture === entry.label);
            if (ok) correct += 1;

            const actual = entry.recognized ? (entry.gesture || 'UNKNOWN') : 'rejected';
            const confidence = entry.result && typeof entry.result.confidence === 'number'
                ? entry.result.confidence
                : (typeof entry.confidence === 'number' ? entry.confidence : null);
            lines.push(`${ok ? 'PASS' : 'FAIL'}  ${String(entry.file || '').padEnd(42)} ` +
                `label=${String(entry.label).padEnd(8)} result=${String(actual).padEnd(8)} ` +
                (confidence === null ? '' : `confidence=${confidence.toFixed(2)} `) +
                `${entry.reason || entry.debug || ''}`);
        });

        lines.push('');
        lines.push(`Correct: ${correct}/${results.length}`);
        lines.push('');
        lines.push('CONFUSION MATRIX');
        lines.push(formatConfusionMatrix(confusionMatrix(results)));
        return lines.join('\n');
    }

    const defaultValidationModel = createValidationModel();

    return {
        MESSAGES,
        BASE_CONFIG,
        createValidationModel,
        defaultValidationModel,
        classifyRecording: (recording) => defaultValidationModel.classifyRecording(recording),
        confusionMatrix,
        formatConfusionMatrix,
        formatValidationResults
    };
}));
