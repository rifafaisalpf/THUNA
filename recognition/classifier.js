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
        FOOD: 'I NEED FOOD',
        WASHROOM: 'I WANT TO GO TO THE WASHROOM',
        HELP: 'I NEED HELP'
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

    /**
     * Detect two distinct, short gyro bursts (taps).
     *
     * Raw gyro magnitude is used instead of the smoothed motion metric so a
     * tap stays a short impulse rather than a long decay tail. Bursts that are
     * closer together than HELP_TAP_GAP_MIN_MS are treated as one tap because
     * a physical tap often rebounds or produces a second small spike.
     *
     * The caller still has to reject large wrist swings and circular motion;
     * this helper only answers "how many short taps were present?".
     */
    function analyseTaps(rawSamples, a, b, timestamps, cfg) {
        const threshold = cfg.HELP_TAP_DPS || 70;
        const release = cfg.HELP_TAP_RELEASE_DPS || threshold * 0.5;
        const minDuration = cfg.HELP_TAP_MIN_MS || 20;
        const maxDuration = cfg.HELP_TAP_MAX_MS || 300;
        const minGap = cfg.HELP_TAP_GAP_MIN_MS || 120;
        const maxGap = cfg.HELP_TAP_GAP_MAX_MS || 650;

        function magnitudeAt(index) {
            const sample = rawSamples[index] || {};
            const gx = Number(sample.gx) || 0;
            const gy = Number(sample.gy) || 0;
            const gz = Number(sample.gz) || 0;
            return Math.hypot(gx, gy, gz);
        }

        function timeAt(index) {
            const value = timestamps[index];
            return typeof value === 'number' && Number.isFinite(value) ? value : index * 20;
        }

        const bursts = [];
        let i = a;

        while (i <= b) {
            if (magnitudeAt(i) < threshold) {
                i += 1;
                continue;
            }

            const start = i;
            let peak = magnitudeAt(i);
            let j = i;

            while (j + 1 <= b) {
                const nextMagnitude = magnitudeAt(j + 1);
                if (nextMagnitude < release) break;
                j += 1;
                if (nextMagnitude > peak) peak = nextMagnitude;
            }

            const startMs = timeAt(start);
            const endMs = timeAt(j);
            bursts.push({
                startIndex: start,
                endIndex: j,
                startMs,
                endMs,
                durationMs: Math.max(0, endMs - startMs),
                peak
            });
            i = j + 1;
        }

        // Merge rebound spikes that belong to the same physical tap.
        const merged = [];
        bursts.forEach((burst) => {
            const previous = merged[merged.length - 1];
            if (previous && (burst.startMs - previous.endMs) < minGap) {
                previous.endIndex = burst.endIndex;
                previous.endMs = burst.endMs;
                previous.durationMs = Math.max(0, previous.endMs - previous.startMs);
                previous.peak = Math.max(previous.peak, burst.peak);
            } else {
                merged.push(Object.assign({}, burst));
            }
        });

        const taps = merged.filter((burst) =>
            burst.durationMs >= minDuration && burst.durationMs <= maxDuration);

        const gapsMs = [];
        for (let k = 1; k < taps.length; k += 1) {
            gapsMs.push(Math.max(0, taps[k].startMs - taps[k - 1].endMs));
        }

        const peaks = taps.map((burst) => burst.peak);
        const strongest = peaks.length ? Math.max.apply(null, peaks) : 0;
        const weakest = peaks.length ? Math.min.apply(null, peaks) : 0;
        const balance = strongest > 0 ? weakest / strongest : 0;
        const gapsOk = taps.length === 2 && gapsMs.length === 1 &&
            gapsMs[0] >= minGap && gapsMs[0] <= maxGap;
        const balanceOk = taps.length === 2 &&
            balance >= (cfg.HELP_TAP_BALANCE_MIN || 0);

        return {
            count: taps.length,
            totalBursts: merged.length,
            taps,
            peaks,
            durationsMs: taps.map((burst) => burst.durationMs),
            gapsMs,
            balance,
            gapsOk,
            balanceOk,
            valid: taps.length === 2 && gapsOk && balanceOk
        };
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

            // A circular-looking trajectory is evaluated as a wrist circle
            // before YES/NO. FOOD and WASHROOM share the same roll/pitch
            // geometry and turn-speed guards; only the required number of
            // completed revolutions differs (FOOD = 2, WASHROOM = 1). FOOD is
            // checked first so its exactly-two rule is never weakened.
            const circularCandidate = foodCircle.valid &&
                foodCircle.ranges.roll >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                foodCircle.ranges.pitch >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                foodCircle.roundness >= cfg.FOOD_MIN_ROUNDNESS &&
                foodCircle.quadrantsVisited >= cfg.FOOD_MIN_QUADRANTS &&
                foodCircle.phaseCoverage >= cfg.FOOD_MIN_PHASE_COVERAGE &&
                foodCircle.absoluteTurns >= cfg.FOOD_CANDIDATE_MIN_ABS_TURNS;

            function evaluateCircleGesture(requiredTurns, name) {
                branchChecks = [];
                const durations = foodCircle.turnDurationsSec;
                const speedsOk = durations.length === requiredTurns &&
                    durations.every((seconds) =>
                        seconds >= cfg.FOOD_TURN_SEC_MIN && seconds <= cfg.FOOD_TURN_SEC_MAX);

                check(`${name} two-axis range`,
                    foodCircle.ranges.roll >= cfg.FOOD_MIN_AXIS_RANGE_DEG &&
                    foodCircle.ranges.pitch >= cfg.FOOD_MIN_AXIS_RANGE_DEG,
                    `R${foodCircle.ranges.roll.toFixed(0)}° P${foodCircle.ranges.pitch.toFixed(0)}°, ` +
                    `need ${cfg.FOOD_MIN_AXIS_RANGE_DEG}° each`);
                check(`${name} round enough`, foodCircle.roundness >= cfg.FOOD_MIN_ROUNDNESS,
                    `roundness ${foodCircle.roundness.toFixed(2)}, need ${cfg.FOOD_MIN_ROUNDNESS}`);
                check(`${name} radius even`, foodCircle.radiusCv <= cfg.FOOD_MAX_RADIUS_CV,
                    `radius CV ${foodCircle.radiusCv.toFixed(2)}, max ${cfg.FOOD_MAX_RADIUS_CV}`);
                check(`${name} phase coverage`, foodCircle.phaseCoverage >= cfg.FOOD_MIN_PHASE_COVERAGE,
                    `coverage ${foodCircle.phaseCoverage.toFixed(2)}, need ${cfg.FOOD_MIN_PHASE_COVERAGE}`);
                check(`${name} quadrant coverage`, foodCircle.quadrantsVisited >= cfg.FOOD_MIN_QUADRANTS,
                    `${foodCircle.quadrantsVisited} quadrants, need ${cfg.FOOD_MIN_QUADRANTS}`);
                check(`${name} exactly ${requiredTurns} complete circle${requiredTurns === 1 ? '' : 's'}`,
                    foodCircle.completedTurns === requiredTurns,
                    `${foodCircle.completedTurns} completed, need ${requiredTurns}`);
                check(`${name} consistent direction`, foodCircle.directionConsistent,
                    `directions [${foodCircle.turnDirections.join(',') || '-'}], ${foodCircle.direction}`);
                check(`${name} no extra arc`,
                    foodCircle.residualTurns <= cfg.FOOD_MAX_PARTIAL_TURN,
                    `residual ${foodCircle.residualTurns.toFixed(2)} turns, max ${cfg.FOOD_MAX_PARTIAL_TURN}`);
                check(`${name} turn speed`, speedsOk,
                    `turn times [${durations.map((value) => value.toFixed(2)).join(',') || '-'}]s, ` +
                    `allowed ${cfg.FOOD_TURN_SEC_MIN}-${cfg.FOOD_TURN_SEC_MAX}s`);

                return branchChecks.every((item) => item.pass);
            }

            if (circularCandidate) {
                if (evaluateCircleGesture(cfg.FOOD_REQUIRED_TURNS, 'food')) {
                    gesture = 'FOOD';
                    message = MESSAGES.FOOD;
                } else if (foodCircle.completedTurns === cfg.WASHROOM_REQUIRED_TURNS &&
                    foodCircle.directionConsistent &&
                    evaluateCircleGesture(cfg.WASHROOM_REQUIRED_TURNS, 'washroom')) {
                    gesture = 'WASHROOM';
                    message = MESSAGES.WASHROOM;
                } else {
                    why = firstFailure();
                }
            }

            // HELP is two short gyro taps rather than a sustained swing. It is
            // only considered when the tap pattern is already valid and the
            // wrist orientation barely changes, so circular or YES/NO-sized
            // movements cannot be relabelled as taps.
            const tapInfo = analyseTaps(rawSamples, a, b, sT, cfg);

            if (!message) {
                const tapCandidate = tapInfo.valid &&
                    foodCircle.completedTurns <= (cfg.HELP_MAX_COMPLETED_TURNS || 0) &&
                    big <= (cfg.HELP_MAX_ORIENTATION_RANGE_DEG || 35);

                if (tapCandidate) {
                    branchChecks = [];
                    check('help exactly two taps', tapInfo.count === 2,
                        `${tapInfo.count} short bursts detected, need 2`);
                    check('help tap separation', tapInfo.gapsOk,
                        `gap ${tapInfo.gapsMs.length ? tapInfo.gapsMs[0].toFixed(0) : '-'} ms, ` +
                        `allowed ${cfg.HELP_TAP_GAP_MIN_MS}-${cfg.HELP_TAP_GAP_MAX_MS} ms`);
                    check('help tap balance', tapInfo.balanceOk,
                        `weaker/stronger ratio ${tapInfo.balance.toFixed(2)}, ` +
                        `need ${cfg.HELP_TAP_BALANCE_MIN}`);
                    check('help small wrist swing',
                        big <= cfg.HELP_MAX_ORIENTATION_RANGE_DEG,
                        `orientation range ${big.toFixed(1)}°, max ${cfg.HELP_MAX_ORIENTATION_RANGE_DEG}°`);
                    check('help not a circle',
                        foodCircle.completedTurns <= cfg.HELP_MAX_COMPLETED_TURNS,
                        `${foodCircle.completedTurns} complete turns, max ${cfg.HELP_MAX_COMPLETED_TURNS}`);

                    if (branchChecks.every((item) => item.pass)) {
                        gesture = 'HELP';
                        message = MESSAGES.HELP;
                    }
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
                    activeSec,
                    help: {
                        tapCount: tapInfo.count,
                        totalBursts: tapInfo.totalBursts,
                        peaks: tapInfo.peaks.slice(),
                        durationsMs: tapInfo.durationsMs.slice(),
                        gapsMs: tapInfo.gapsMs.slice(),
                        balance: tapInfo.balance,
                        gapsOk: tapInfo.gapsOk,
                        balanceOk: tapInfo.balanceOk
                    }
                },
                diagnostics: {
                    ranges: { roll: rangeR, pitch: rangeP, yaw: rangeY },
                    dominance: { pitch: pitchDominance, yaw: yawDominance },
                    swings: { pitch: ud.n, yaw: lr.n },
                    cycles: {
                        yes: udCycles,
                        no: lrCycles,
                        food: foodCircle.completedTurns,
                        washroom: foodCircle.completedTurns === 1 ? 1 : 0,
                        help: tapInfo.count
                    },
                    swingThresholds: { pitch: pitchSwing, yaw: yawSwing },
                    consistent: { yes: ud.consistent, no: lr.consistent },
                    rhythmOk: { yes: ud.rhythmOk, no: lr.rhythmOk },
                    cycleSec: { yes: ud.cycleSec, no: lr.cycleSec },
                    food: foodCircle,
                    help: tapInfo,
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
