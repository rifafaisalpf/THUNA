(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaCircleAnalysis = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;

    const DEFAULT_CONFIG = configModule.THUNA_CONFIG.classifier;
    const RAD_TO_DEG = 180 / Math.PI;

    function median(values) {
        if (!values.length) return 0;
        const sorted = values.slice().sort((a, b) => a - b);
        const pos = (sorted.length - 1) / 2;
        const lo = Math.floor(pos);
        const hi = Math.ceil(pos);
        return lo === hi ? sorted[lo] : sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    function rangeOf(values) {
        if (!values.length) return 0;
        let lo = values[0];
        let hi = values[0];
        for (let i = 1; i < values.length; i++) {
            if (values[i] < lo) lo = values[i];
            if (values[i] > hi) hi = values[i];
        }
        return hi - lo;
    }

    function mean(values) {
        if (!values.length) return 0;
        let total = 0;
        values.forEach((value) => { total += value; });
        return total / values.length;
    }

    function stdDev(values, avg) {
        if (!values.length) return 0;
        const m = typeof avg === 'number' ? avg : mean(values);
        let total = 0;
        values.forEach((value) => { total += (value - m) * (value - m); });
        return Math.sqrt(total / values.length);
    }

    function emptyResult(reason, cfg) {
        return {
            valid: false,
            reason,
            centre: { roll: 0, pitch: 0 },
            ranges: { roll: 0, pitch: 0 },
            maxRange: 0,
            minRadiusDeg: cfg.FOOD_MIN_RADIUS_DEG,
            maxStepDeg: cfg.FOOD_MAX_PHASE_STEP_DEG,
            turnClosureDeg: cfg.FOOD_TURN_CLOSURE_TOLERANCE_DEG,
            netTurns: 0,
            spanTurns: 0,
            absoluteTurns: 0,
            smoothness: 0,
            turns: 0,
            turnsForModel: 0,
            roundedTurns: 0,
            turnDeviation: 0,
            completedTurns: 0,
            turnDirections: [],
            turnDurationsSec: [],
            direction: 'none',
            directionConsistent: false,
            residualTurns: 0,
            maxAbortedTurn: 0,
            roundness: 0,
            radiusCv: 0,
            quadrantsVisited: 0,
            phaseCoverage: 0,
            phaseBreaks: 0
        };
    }

    /**
     * Analyse a roll/pitch trajectory as circular wrist movements.
     *
     * FOOD requires exactly two completed revolutions in the same direction.
     * Direction consistency is checked per completed revolution, not from the
     * overall net winding, so one clockwise plus one anticlockwise circle is
     * rejected even though the net rotation may be near zero.
     *
     * The geometry thresholds below are sampling/geometry rules only. They are
     * not derived from the old FOOD recording set.
     */
    function analyseFoodCircles(rollValues, pitchValues, timestamps, options) {
        const cfg = Object.assign({}, DEFAULT_CONFIG, options || {});
        const rollsInput = Array.isArray(rollValues) ? rollValues : [];
        const pitchesInput = Array.isArray(pitchValues) ? pitchValues : [];
        const n = Math.min(rollsInput.length, pitchesInput.length);
        if (n < 3) return emptyResult('too few samples', cfg);

        const rolls = rollsInput.slice(0, n).map((value) => Number(value) || 0);
        const pitches = pitchesInput.slice(0, n).map((value) => Number(value) || 0);
        const times = Array.isArray(timestamps) ? timestamps : [];

        const cr = median(rolls);
        const cp = median(pitches);
        const rangeR = rangeOf(rolls);
        const rangeP = rangeOf(pitches);
        const maxRange = Math.max(rangeR, rangeP);
        if (maxRange <= 0) return emptyResult('no roll/pitch movement', cfg);

        const minRadius = Math.max(
            cfg.FOOD_MIN_RADIUS_DEG || 2,
            (cfg.FOOD_RADIUS_FRACTION || 0.05) * maxRange
        );
        const maxStep = cfg.FOOD_MAX_PHASE_STEP_DEG || 150;
        const reverseTolerance = cfg.FOOD_REVERSAL_TOLERANCE_DEG || 45;
        const turnClosure = cfg.FOOD_TURN_CLOSURE_TOLERANCE_DEG || 20;
        const maxGapMs = cfg.FOOD_MAX_PHASE_GAP_MS || 250;

        function timeAt(index) {
            const value = times[index];
            return typeof value === 'number' && Number.isFinite(value) ? value : index * 20;
        }

        let wind = 0;
        let sumAbs = 0;
        let unwrapped = 0;
        let firstUnwrapped = null;
        let lastUnwrapped = 0;
        let prevPhi = 0;
        let have = false;
        let validCount = 0;
        let breaks = 0;
        let lastValidMs = null;

        let attemptRef = null;
        let attemptDirection = 0;
        let attemptExtreme = 0;
        let attemptStartIndex = null;

        const radii = [];
        const quadrantCounts = [0, 0, 0, 0];
        const completed = [];
        const aborted = [];

        function closeAttempt() {
            if (attemptRef !== null && attemptExtreme >= 360 * 0.25) {
                aborted.push({ turns: attemptExtreme / 360, direction: attemptDirection });
            }
            attemptRef = null;
            attemptDirection = 0;
            attemptExtreme = 0;
            attemptStartIndex = null;
        }

        for (let i = 0; i < n; i++) {
            const dr = rolls[i] - cr;
            const dp = pitches[i] - cp;
            const radius = Math.hypot(dr, dp);
            radii.push(radius);

            if (radius < minRadius) {
                const now = timeAt(i);
                if (lastValidMs !== null && now - lastValidMs > maxGapMs) {
                    closeAttempt();
                }
                have = false;
                continue;
            }

            const phi = Math.atan2(dp, dr) * RAD_TO_DEG;
            const quadrant = (phi >= 0 && phi < 90) ? 0
                : (phi >= 90 && phi < 180) ? 1
                    : (phi >= -180 && phi < -90) ? 2
                        : 3;
            quadrantCounts[quadrant] += 1;
            validCount += 1;

            if (have) {
                let delta = phi - prevPhi;
                while (delta > 180) delta -= 360;
                while (delta < -180) delta += 360;

                if (Math.abs(delta) >= maxStep) {
                    breaks += 1;
                    closeAttempt();
                    unwrapped = phi;
                } else {
                    wind += delta;
                    sumAbs += Math.abs(delta);
                    unwrapped += delta;
                }
            } else {
                firstUnwrapped = phi;
                unwrapped = phi;
            }

            prevPhi = phi;
            have = true;
            lastUnwrapped = unwrapped;
            lastValidMs = timeAt(i);

            if (attemptRef === null) {
                attemptRef = unwrapped;
                attemptStartIndex = i;
            }

            const progress = unwrapped - attemptRef;
            if (attemptDirection === 0) {
                if (Math.abs(progress) >= reverseTolerance) {
                    attemptDirection = progress > 0 ? 1 : -1;
                    attemptExtreme = Math.abs(progress);
                }
            } else {
                const signedProgress = progress * attemptDirection;
                if (signedProgress > attemptExtreme) {
                    attemptExtreme = signedProgress;
                } else if (attemptExtreme - signedProgress > reverseTolerance) {
                    closeAttempt();
                    attemptRef = unwrapped;
                    attemptStartIndex = i;
                }
            }

            if (attemptDirection !== 0 && attemptExtreme >= 360 - turnClosure) {
                completed.push({
                    direction: attemptDirection,
                    startIndex: attemptStartIndex === null ? i : attemptStartIndex,
                    endIndex: i,
                    startMs: timeAt(attemptStartIndex === null ? i : attemptStartIndex),
                    endMs: timeAt(i)
                });
                attemptRef = unwrapped;
                attemptDirection = 0;
                attemptExtreme = 0;
                attemptStartIndex = i;
            }
        }

        const avgRadius = mean(radii);
        const completedTurns = completed.length;
        const turnDirections = completed.map((turn) => turn.direction);
        const directionConsistent = completedTurns > 0 &&
            turnDirections.every((value) => value === turnDirections[0]);
        const direction = !directionConsistent && completedTurns > 1
            ? 'mixed'
            : (directionConsistent
                ? (turnDirections[0] > 0 ? 'anticlockwise' : 'clockwise')
                : 'none');

        return {
            valid: true,
            reason: null,
            centre: { roll: cr, pitch: cp },
            ranges: { roll: rangeR, pitch: rangeP },
            maxRange,
            minRadiusDeg: minRadius,
            maxStepDeg: maxStep,
            turnClosureDeg: turnClosure,
            netTurns: Math.abs(wind) / 360,
            spanTurns: firstUnwrapped === null
                ? 0
                : Math.abs(lastUnwrapped - firstUnwrapped) / 360,
            absoluteTurns: sumAbs / 360,
            smoothness: sumAbs > 0 ? Math.abs(wind) / sumAbs : 0,
            turns: completedTurns,
            turnsForModel: completedTurns,
            roundedTurns: completedTurns,
            turnDeviation: 0,
            completedTurns,
            turnDirections,
            turnDurationsSec: completed.map((turn) =>
                Math.max(0, (turn.endMs - turn.startMs) / 1000)),
            direction,
            directionConsistent,
            residualTurns: attemptRef === null ? 0 : Math.abs(unwrapped - attemptRef) / 360,
            maxAbortedTurn: aborted.length
                ? Math.max.apply(null, aborted.map((item) => item.turns))
                : 0,
            roundness: Math.min(rangeR, rangeP) / maxRange,
            radiusCv: avgRadius > 0 ? stdDev(radii, avgRadius) / avgRadius : 0,
            quadrantsVisited: quadrantCounts.filter((count) => count > 0).length,
            phaseCoverage: validCount / n,
            phaseBreaks: breaks
        };
    }

    return {
        DEFAULT_CONFIG,
        analyseFoodCircles,
        median
    };
}));
