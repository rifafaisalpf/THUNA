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
                metrics: options.metrics || null,
                diagnostics: { checks: options.checks || [] },
                timestamp: Date.now()
            };
        }

        function accepted(label, metrics, checks, detail) {
            return makeResult({
                recognized: true,
                gesture: label,
                message: MESSAGES[label] || label,
                reason: null,
                debug: detail,
                metrics,
                checks
            });
        }

        function rejected(reason, metrics, checks) {
            return makeResult({
                recognized: false,
                gesture: null,
                message: null,
                reason,
                metrics,
                checks
            });
        }

        function isCircularCandidate(metrics) {
            const c = metrics.circle;
            const candidate = cfg.FOOD.candidate || {};
            return c.roundness >= (candidate.minRoundness || 0.45) &&
                c.absoluteTurns >= (candidate.minAbsoluteTurns || 0.80) &&
                c.quadrantsVisited >= (candidate.minQuadrants || 3) &&
                c.phaseCoverage >= (candidate.minPhaseCoverage || 0.60);
        }

        function isCircularLike(metrics) {
            const c = metrics.circle;
            const candidate = cfg.FOOD.candidate || {};
            return c.roundness >= (candidate.minRoundness || 0.45) &&
                c.absoluteTurns >= (candidate.minAbsoluteTurns || 0.8);
        }

        function classifyFood(metrics, checks) {
            const food = cfg.FOOD;
            const c = metrics.circle;
            const completedTurns = c.completedTurns;
            const combinedRange = Math.max(metrics.ranges.roll, metrics.ranges.pitch);

            function check(name, pass, detail) {
                const entry = { name, pass: Boolean(pass), detail };
                checks.push(entry);
                return Boolean(pass);
            }

            check('food roll/pitch range', combinedRange >= food.minCombinedRangeDeg,
                `max(R,P) ${fmt(combinedRange)}°, need ${fmt(food.minCombinedRangeDeg)}°`);
            check('food roundness', c.roundness >= food.minRoundness,
                `roundness ${fmt(c.roundness, 2)}, need ${fmt(food.minRoundness, 2)}`);
            check('food completed turns', between(completedTurns, food.turns),
                `turns ${fmt(completedTurns, 2)}, allowed ${fmt(food.turns.min, 2)}–${fmt(food.turns.max, 2)}`);
            check('food consistent direction',
                food.requireConsistentDirection === false || c.directionConsistent,
                `directions [${c.turnDirections.join(',') || '-'}], ${c.direction}`);
            check('food no extra arc', c.residualTurns <= (food.maxResidualTurns || 0.25),
                `residual ${fmt(c.residualTurns, 2)} turns, max ${fmt(food.maxResidualTurns || 0.25, 2)}`);
            check('food radius consistency', c.radiusCv <= food.maxRadiusCv,
                `radius CV ${fmt(c.radiusCv, 2)}, max ${fmt(food.maxRadiusCv, 2)}`);
            check('food smooth winding', c.smoothness >= food.minSmoothness,
                `smoothness ${fmt(c.smoothness, 2)}, need ${fmt(food.minSmoothness, 2)}`);
            check('food quadrant coverage', c.quadrantsVisited >= food.minQuadrants,
                `${c.quadrantsVisited} quadrants, need ${food.minQuadrants}`);
            check('food phase coverage', c.phaseCoverage >= food.minPhaseCoverage,
                `phase coverage ${fmt(c.phaseCoverage, 2)}, need ${fmt(food.minPhaseCoverage, 2)}`);

            return checks.every((entry) => entry.pass);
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

            const detail = `${axis}=${fmt(range)}° cycles=${fmt(cycles, 2)} cross=${fmt(cross, 2)}`;
            return checks.every((entry) => entry.pass) ? detail : null;
        }

        function classifyRecording(recording) {
            const metrics = analysisModule.analyseRecording(recording);
            if (!metrics.valid) {
                return rejected(`invalid recording: ${metrics.reason}`, metrics, [
                    { name: 'valid recording', pass: false, detail: metrics.reason }
                ]);
            }

            const checks = [];
            const candidate = isCircularCandidate(metrics);
            const circularLike = isCircularLike(metrics);

            let circularFailure = null;
            if (cfg.FOOD_FIRST && candidate) {
                const foodChecks = [];
                if (classifyFood(metrics, foodChecks)) {
                    const detail = `turns=${fmt(metrics.circle.completedTurns, 2)} ` +
                        `dir=${metrics.circle.direction} ` +
                        `round=${fmt(metrics.circle.roundness, 2)} smooth=${fmt(metrics.circle.smoothness, 2)}`;
                    checks.push.apply(checks, foodChecks);
                    return accepted('FOOD', metrics, checks, detail);
                }
                checks.push.apply(checks, foodChecks);
                circularFailure = `ambiguous circular movement: ${firstFailure(foodChecks)}`;
                if (metrics.circle.completedTurns >= 2 && !metrics.circle.directionConsistent) {
                    return rejected(circularFailure, metrics, checks);
                }
            }

            let linearFailure = null;
            for (let i = 0; i < 2; i++) {
                const label = i === 0 ? 'YES' : 'NO';
                const branchChecks = [];
                const detail = classifyLinear(label, metrics, branchChecks);
                checks.push.apply(checks, branchChecks);
                if (detail) {
                    return accepted(label, metrics, checks, detail);
                }
                if (!linearFailure) linearFailure = firstFailure(branchChecks);
            }

            if (candidate || circularLike) {
                return rejected(circularFailure ||
                    'ambiguous circular movement: no FOOD or linear gesture matched', metrics, checks);
            }

            return rejected(linearFailure || 'movement not clear', metrics, checks);
        }

        return {
            MESSAGES,
            thresholds: cfg,
            classifyRecording,
            isCircularCandidate,
            isCircularLike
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
            lines.push(`${ok ? 'PASS' : 'FAIL'}  ${String(entry.file || '').padEnd(42)} ` +
                `label=${String(entry.label).padEnd(8)} result=${String(actual).padEnd(8)} ` +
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
