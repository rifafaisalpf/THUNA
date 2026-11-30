(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaClassifier = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;

    const circleModule = (typeof module === 'object' && module.exports)
        ? require('./circleAnalysis')
        : root.thunaCircleAnalysis;

    const DEFAULT_THRESHOLDS = Object.assign({}, configModule.THUNA_CONFIG.classifier);

    const MESSAGES = {
        YES: 'YES',
        NO: 'NO',
        FOOD: 'I NEED FOOD'
    };

    /**
     * Swing threshold relative to the movement actually observed on this axis.
     * This replaces fixed-angle peak detection so small but genuine gestures
     * still produce peaks, while noise-sized movements remain invisible.
     */
    function swingThreshold(range, absoluteFloor, cfg) {
        return Math.max(absoluteFloor, (cfg.RELATIVE_SWING_RATIO || 0) * range);
    }

    function rangeOf(values, a, b) {
        let lo = values[a];
        let hi = values[a];
        for (let i = a + 1; i <= b; i++) {
            if (values[i] < lo) lo = values[i];
            if (values[i] > hi) hi = values[i];
        }
        return hi - lo;
    }

    /**
     * Count confirmed direction-change peaks/troughs, check amplitude
     * consistency and rhythm evenness, and estimate cycle duration.
     */
    function analyseSwings(values, timestamps, a, b, S, cfg) {
        const result = { n: 0, consistent: true, rhythmOk: true, cycleSec: 0 };
        const mags = [];
        const extIdx = [];

        let dir = 0;
        let ext = values[a];
        let lo = values[a];
        let hi = values[a];
        let anchor = values[a];
        let extI = a;

        for (let i = a + 1; i <= b; i++) {
            const x = values[i];
            if (dir === 0) {
                if (x < lo) lo = x;
                if (x > hi) hi = x;
                if (x - lo >= S) {
                    dir = 1;
                    anchor = lo;
                    ext = x;
                    extI = i;
                    result.n += 1;
                } else if (hi - x >= S) {
                    dir = -1;
                    anchor = hi;
                    ext = x;
                    extI = i;
                    result.n += 1;
                }
            } else if (dir > 0) {
                if (x > ext) {
                    ext = x;
                    extI = i;
                } else if (ext - x >= S) {
                    if (mags.length < 32) mags.push(ext - anchor);
                    if (extIdx.length < 32) extIdx.push(extI);
                    anchor = ext;
                    dir = -1;
                    ext = x;
                    extI = i;
                    result.n += 1;
                }
            } else {
                if (x < ext) {
                    ext = x;
                    extI = i;
                } else if (x - ext >= S) {
                    if (mags.length < 32) mags.push(anchor - ext);
                    if (extIdx.length < 32) extIdx.push(extI);
                    anchor = ext;
                    dir = 1;
                    ext = x;
                    extI = i;
                    result.n += 1;
                }
            }
        }

        if (dir !== 0 && mags.length < 32) {
            mags.push(Math.abs(ext - anchor));
        }

        // Ignore first and last swings (they start/end at rest), but tolerate
        // much more variation than before via SWING_CONSISTENCY.
        if (mags.length >= 4) {
            let mn = Infinity;
            let mx = 0;
            for (let i = 1; i < mags.length - 1; i++) {
                if (mags[i] < mn) mn = mags[i];
                if (mags[i] > mx) mx = mags[i];
            }
            result.consistent = mn >= (cfg.SWING_CONSISTENCY || 0) * mx;
        }

        if (extIdx.length >= 3) {
            let mnI = Infinity;
            let mxI = 0;
            const hasTimestamps = Array.isArray(timestamps) &&
                typeof timestamps[extIdx[0]] === 'number' &&
                typeof timestamps[extIdx[extIdx.length - 1]] === 'number';

            for (let i = 1; i < extIdx.length; i++) {
                const d = hasTimestamps
                    ? (timestamps[extIdx[i]] - timestamps[extIdx[i - 1]]) / 1000
                    : (extIdx[i] - extIdx[i - 1]) * 0.02;
                if (d < mnI) mnI = d;
                if (d > mxI) mxI = d;
            }
            result.rhythmOk = mnI > 0 && mxI <= (cfg.RHYTHM_RATIO || 0) * mnI;

            const spanSec = hasTimestamps
                ? (timestamps[extIdx[extIdx.length - 1]] - timestamps[extIdx[0]]) / 1000
                : (extIdx[extIdx.length - 1] - extIdx[0]) * 0.02;
            result.cycleSec = (2.0 * spanSec) / (extIdx.length - 1);
        }

        return result;
    }

    function createClassifier(customThresholds) {
        const cfg = Object.assign({}, DEFAULT_THRESHOLDS, customThresholds || {});
        const resultListeners = new Set();

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        function notifyResult(result) {
            resultListeners.forEach((fn) => fn(result));
            emitBrowserEvent('thuna:gesture-result', result);
            if (result.recognized) {
                emitBrowserEvent('thuna:gesture-recognized', result);
            } else if (!result.ignored) {
                emitBrowserEvent('thuna:gesture-rejected', result);
            }
        }

        function emptyResult(reason, timestamp) {
            return {
                recognized: false,
                ignored: true,
                gesture: null,
                message: null,
                reason,
                debug: reason,
                metrics: null,
                diagnostics: { checks: [{ name: 'recording', pass: false, detail: reason }] },
                timestamp
            };
        }

        function classifyRecording(recording) {
            const rawSamples = recording && Array.isArray(recording.samples) ? recording.samples : [];
            const nS = rawSamples.length;
            const nowTs = (recording && typeof recording.timestamp === 'number')
                ? recording.timestamp
                : Date.now();

            if (nS === 0) {
                const result = emptyResult('ignored: empty recording', nowTs);
                notifyResult(result);
                return result;
            }

            const sR = new Array(nS);
            const sP = new Array(nS);
            const sY = new Array(nS);
            const sM = new Array(nS);
            const sT = new Array(nS);

            for (let i = 0; i < nS; i++) {
                sR[i] = rawSamples[i].roll;
                sP[i] = rawSamples[i].pitch;
                sY[i] = rawSamples[i].yaw;
                sM[i] = rawSamples[i].motion;
                sT[i] = rawSamples[i].timestamp;
            }

            // Trim still portions from both ends.
            let a = 0;
            let b = nS - 1;
            while (a < b && sM[a] <= cfg.STILL_DPS) a++;
            while (b > a && sM[b] <= cfg.STILL_DPS) b--;
            a = a >= 2 ? a - 2 : 0;
            b = b + 2 < nS ? b + 2 : nS - 1;

            const n = b - a + 1;
            if (n < cfg.MIN_ACTIVE_SAMPLES) {
                const reason = `ignored: too short (${n} active samples, need ${cfg.MIN_ACTIVE_SAMPLES})`;
                const result = emptyResult(reason, nowTs);
                notifyResult(result);
                return result;
            }

            const hasTs = typeof sT[a] === 'number' && typeof sT[b] === 'number' && sT[b] > sT[a];
            const activeSec = hasTs ? (sT[b] - sT[a]) / 1000 : (n - 1) * 0.02;

            const rangeR = rangeOf(sR, a, b);
            const rangeP = rangeOf(sP, a, b);
            const rangeY = rangeOf(sY, a, b);
            const big = Math.max(rangeR, rangeP, rangeY);

            const checks = [];
            let branchChecks = checks;

            function check(name, pass, detail) {
                const entry = { name, pass: Boolean(pass), detail };
                checks.push(entry);
                if (branchChecks !== checks) branchChecks.push(entry);
                return Boolean(pass);
            }

            check('minimum movement', big >= cfg.MIN_RANGE_DEG,
                `largest axis range ${big.toFixed(1)}°, need ${cfg.MIN_RANGE_DEG}°`);

            // Peak thresholds scale with the movement actually observed.
            const pitchSwing = swingThreshold(rangeP, cfg.PITCH_SWING_DEG, cfg);
            const yawSwing = swingThreshold(rangeY, cfg.YAW_SWING_DEG, cfg);

            // Shared circular analysis: count completed revolutions per
            // direction instead of relying on the overall net winding.
            const foodCircle = circleModule.analyseFoodCircles(
                sR.slice(a, b + 1),
                sP.slice(a, b + 1),
                sT.slice(a, b + 1),
                cfg
            );

            const ud = analyseSwings(sP, sT, a, b, pitchSwing, cfg);
            const lr = analyseSwings(sY, sT, a, b, yawSwing, cfg);

            const udCycles = ud.n / 2;
            const lrCycles = lr.n / 2;

            const pitchDominance = rangeP / Math.max(rangeY, rangeR, 0.1);
            const yawDominance = rangeY / Math.max(rangeP, rangeR, 0.1);

            const dbg =
                `completed turns ${foodCircle.completedTurns} [${foodCircle.turnDirections.join(',') || '-'}] ` +
                `net ${foodCircle.netTurns.toFixed(2)} abs ${foodCircle.absoluteTurns.toFixed(2)} ` +
                `residual ${foodCircle.residualTurns.toFixed(2)} | ` +
                `pitch ${ud.n} swings/${udCycles.toFixed(1)} cycles | ` +
                `yaw ${lr.n} swings/${lrCycles.toFixed(1)} cycles | ` +
                `range R${rangeR.toFixed(0)} P${rangeP.toFixed(0)} Y${rangeY.toFixed(0)} | ` +
                `dominance P${pitchDominance.toFixed(2)} Y${yawDominance.toFixed(2)} | ${activeSec.toFixed(1)}s`;

            let gesture = null;
            let message = null;
            let why = 'movement not clear - move in one direction only';

            function firstFailure() {
                const failed = branchChecks.find((item) => !item.pass);
                return failed ? `${failed.name}: ${failed.detail}` : why;
            }

            // A circular-looking trajectory is routed to FOOD checks before
            // YES/NO, but it is accepted only after every FOOD check passes.
            const circularCandidate = foodCircle.valid &&
                foodCircle.ranges.roll >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                foodCircle.ranges.pitch >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                foodCircle.roundness >= cfg.FOOD_MIN_ROUNDNESS &&
                foodCircle.quadrantsVisited >= cfg.FOOD_MIN_QUADRANTS &&
                foodCircle.phaseCoverage >= cfg.FOOD_MIN_PHASE_COVERAGE &&
                foodCircle.absoluteTurns >= cfg.FOOD_CANDIDATE_MIN_ABS_TURNS;

            if (circularCandidate) {
                branchChecks = [];
                const durations = foodCircle.turnDurationsSec;
                const speedsOk = durations.length === cfg.FOOD_REQUIRED_TURNS &&
                    durations.every((seconds) =>
                        seconds >= cfg.FOOD_TURN_SEC_MIN && seconds <= cfg.FOOD_TURN_SEC_MAX);

                check('food two-axis range',
                    foodCircle.ranges.roll >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                    foodCircle.ranges.pitch >= cfg.FOOD_MIN_AXIS_RANGE_DEG,
                    `R${foodCircle.ranges.roll.toFixed(0)}° P${foodCircle.ranges.pitch.toFixed(0)}°, ` +
                    `need ${cfg.FOOD_MIN_AXIS_RANGE_DEG}° each`);
                check('food round enough', foodCircle.roundness >= cfg.FOOD_MIN_ROUNDNESS,
                    `roundness ${foodCircle.roundness.toFixed(2)}, need ${cfg.FOOD_MIN_ROUNDNESS}`);
                check('food radius even', foodCircle.radiusCv <= cfg.FOOD_MAX_RADIUS_CV,
                    `radius CV ${foodCircle.radiusCv.toFixed(2)}, max ${cfg.FOOD_MAX_RADIUS_CV}`);
                check('food phase coverage', foodCircle.phaseCoverage >= cfg.FOOD_MIN_PHASE_COVERAGE,
                    `coverage ${foodCircle.phaseCoverage.toFixed(2)}, need ${cfg.FOOD_MIN_PHASE_COVERAGE}`);
                check('food quadrant coverage', foodCircle.quadrantsVisited >= cfg.FOOD_MIN_QUADRANTS,
                    `${foodCircle.quadrantsVisited} quadrants, need ${cfg.FOOD_MIN_QUADRANTS}`);
                check('food exactly two complete circles',
                    foodCircle.completedTurns === cfg.FOOD_REQUIRED_TURNS,
                    `${foodCircle.completedTurns} completed, need ${cfg.FOOD_REQUIRED_TURNS}`);
                check('food consistent direction', foodCircle.directionConsistent,
                    `directions [${foodCircle.turnDirections.join(',') || '-'}], ${foodCircle.direction}`);
                check('food no extra arc',
                    foodCircle.residualTurns <= cfg.FOOD_MAX_PARTIAL_TURN,
                    `residual ${foodCircle.residualTurns.toFixed(2)} turns, max ${cfg.FOOD_MAX_PARTIAL_TURN}`);
                check('food turn speed', speedsOk,
                    `turn times [${durations.map((value) => value.toFixed(2)).join(',') || '-'}]s, ` +
                    `allowed ${cfg.FOOD_TURN_SEC_MIN}-${cfg.FOOD_TURN_SEC_MAX}s`);

                if (branchChecks.every((item) => item.pass)) {
                    gesture = 'FOOD';
                    message = MESSAGES.FOOD;
                } else {
                    why = firstFailure();
                }
            }

            if (!message) {
                // YES: predominantly vertical, natural axis coupling allowed.
                if (big >= cfg.MIN_RANGE_DEG) {
                    branchChecks = [];
                    check('yes vertical range', rangeP >= cfg.UD_MIN_RANGE,
                        `pitch range ${rangeP.toFixed(1)}°, need ${cfg.UD_MIN_RANGE}°`);
                    check('yes vertical dominance', pitchDominance >= cfg.DOMINANCE_RATIO,
                        `pitch ${pitchDominance.toFixed(2)}x next axis, need ${cfg.DOMINANCE_RATIO}x`);
                    check('yes consistent amplitude', ud.consistent,
                        `middle swing ratio below ${cfg.SWING_CONSISTENCY}`);
                    check('yes steady rhythm', ud.rhythmOk,
                        `peak gap ratio above ${cfg.RHYTHM_RATIO}`);
                    check('yes 2-3 cycles', udCycles >= cfg.MIN_CYCLES && udCycles <= cfg.MAX_CYCLES,
                        `${udCycles.toFixed(1)} cycles, allowed ${cfg.MIN_CYCLES}-${cfg.MAX_CYCLES}`);
                    check('yes cycle speed', ud.cycleSec === 0 ||
                        (ud.cycleSec >= cfg.CYCLE_SEC_MIN && ud.cycleSec <= cfg.CYCLE_SEC_MAX),
                        `${ud.cycleSec.toFixed(2)} s/cycle, allowed ${cfg.CYCLE_SEC_MIN}-${cfg.CYCLE_SEC_MAX}`);

                    if (branchChecks.every((item) => item.pass)) {
                        gesture = 'YES';
                        message = MESSAGES.YES;
                    }
                }

                // NO: predominantly horizontal, natural axis coupling allowed.
                if (!message && big >= cfg.MIN_RANGE_DEG) {
                    const noChecks = [];
                    branchChecks = noChecks;

                    function noCheck(name, pass, detail) {
                        const entry = { name, pass: Boolean(pass), detail };
                        noChecks.push(entry);
                        checks.push(entry);
                        return Boolean(pass);
                    }

                    noCheck('no horizontal range', rangeY >= cfg.LR_MIN_RANGE,
                        `yaw range ${rangeY.toFixed(1)}°, need ${cfg.LR_MIN_RANGE}°`);
                    noCheck('no horizontal dominance', yawDominance >= cfg.DOMINANCE_RATIO,
                        `yaw ${yawDominance.toFixed(2)}x next axis, need ${cfg.DOMINANCE_RATIO}x`);
                    noCheck('no consistent amplitude', lr.consistent,
                        `middle swing ratio below ${cfg.SWING_CONSISTENCY}`);
                    noCheck('no steady rhythm', lr.rhythmOk,
                        `peak gap ratio above ${cfg.RHYTHM_RATIO}`);
                    noCheck('no 2-3 cycles', lrCycles >= cfg.MIN_CYCLES && lrCycles <= cfg.MAX_CYCLES,
                        `${lrCycles.toFixed(1)} cycles, allowed ${cfg.MIN_CYCLES}-${cfg.MAX_CYCLES}`);
                    noCheck('no cycle speed', lr.cycleSec === 0 ||
                        (lr.cycleSec >= cfg.CYCLE_SEC_MIN && lr.cycleSec <= cfg.CYCLE_SEC_MAX),
                        `${lr.cycleSec.toFixed(2)} s/cycle, allowed ${cfg.CYCLE_SEC_MIN}-${cfg.CYCLE_SEC_MAX}`);

                    if (noChecks.every((item) => item.pass)) {
                        gesture = 'NO';
                        message = MESSAGES.NO;
                    }
                }
            }

            const result = {
                recognized: message !== null,
                ignored: false,
                gesture,
                message,
                reason: message !== null ? null : firstFailure(),
                debug: dbg,
                metrics: {
                    food: {
                        completedTurns: foodCircle.completedTurns,
                        turnDirections: foodCircle.turnDirections.slice(),
                        direction: foodCircle.direction,
                        directionConsistent: foodCircle.directionConsistent,
                        netTurns: foodCircle.netTurns,
                        absoluteTurns: foodCircle.absoluteTurns,
                        residualTurns: foodCircle.residualTurns,
                        turnDurationsSec: foodCircle.turnDurationsSec.slice()
                    },
                    udSwings: ud.n,
                    lrSwings: lr.n,
                    udCycles,
                    lrCycles,
                    rangeR,
                    rangeP,
                    rangeY,
                    activeSec
                },
                diagnostics: {
                    ranges: { roll: rangeR, pitch: rangeP, yaw: rangeY },
                    dominance: { pitch: pitchDominance, yaw: yawDominance },
                    swings: { pitch: ud.n, yaw: lr.n },
                    cycles: { yes: udCycles, no: lrCycles, food: foodCircle.completedTurns },
                    swingThresholds: { pitch: pitchSwing, yaw: yawSwing },
                    consistent: { yes: ud.consistent, no: lr.consistent },
                    rhythmOk: { yes: ud.rhythmOk, no: lr.rhythmOk },
                    cycleSec: { yes: ud.cycleSec, no: lr.cycleSec },
                    food: foodCircle,
                    checks
                },
                timestamp: nowTs
            };

            notifyResult(result);
            return result;
        }

        function onResult(listener) {
            resultListeners.add(listener);
            return () => resultListeners.delete(listener);
        }

        return {
            MESSAGES,
            thresholds: cfg,
            classifyRecording,
            onResult
        };
    }

    const defaultInstance = createClassifier();

    if (typeof window !== 'undefined') {
        window.addEventListener('thuna:gesture-recorded', (event) => {
            defaultInstance.classifyRecording(event.detail);
        });
    }

    return {
        MESSAGES,
        DEFAULT_THRESHOLDS,
        analyseSwings,
        rangeOf,
        swingThreshold,
        createClassifier,
        defaultClassifier: defaultInstance
    };
}));
