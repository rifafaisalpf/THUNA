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
     * Combined FOOD pattern confidence in [0, 1].
     *
     * No single feature decides the result: a movement can be slightly short,
     * slightly long, a little fast or a little weak and still score well if the
     * rest of the pattern is sound. The count band is the strongest factor but
     * only contributes 30% of the score.
     */
    function foodPatternConfidence(metrics, cfg) {
        const weights = cfg.FOOD_CONFIDENCE_WEIGHTS || {};
        const rhythmFloor = 1.6;
        const rhythmCeiling = cfg.FOOD_RHYTHM_RATIO || 4.0;
        const sweetMinMs = cfg.FOOD_DURATION_SWEET_MIN_MS || 1000;
        const sweetMaxMs = cfg.FOOD_DURATION_SWEET_MAX_MS || 3600;
        const amplitudeSweet = cfg.FOOD_AMPLITUDE_SWEET_DEG || 22;
        const dominanceFloor = cfg.FOOD_PITCH_DOMINANCE_RATIO || 1.10;

        const factors = {
            count: bandScore(metrics.cycles,
                cfg.FOOD_CENTRAL_MIN_CYCLES || 2.5,
                cfg.FOOD_CENTRAL_MAX_CYCLES || 3.5,
                1.0),
            frequency: bandScore(metrics.cycleSec,
                cfg.FOOD_CYCLE_SEC_SWEET_MIN || 0.40,
                cfg.FOOD_CYCLE_SEC_SWEET_MAX || 0.80,
                0.35),
            rhythm: metrics.rhythmRatio > 0
                ? clampUnit((rhythmCeiling - metrics.rhythmRatio) /
                    Math.max(rhythmCeiling - rhythmFloor, 1e-6))
                : 1,
            consistency: clampUnit((metrics.consistencyRatio - 0.10) / 0.50),
            dominance: clampUnit(0.35 + (metrics.pitchDominance - dominanceFloor) * 0.65),
            duration: bandScore(metrics.durationMs, sweetMinMs, sweetMaxMs, 1200),
            amplitude: clampUnit((metrics.rangeDeg - (cfg.FOOD_MIN_RANGE_DEG || 8)) /
                Math.max(amplitudeSweet - (cfg.FOOD_MIN_RANGE_DEG || 8), 1e-6))
        };

        let score = 0;
        Object.keys(factors).forEach((key) => {
            score += factors[key] * (Number(weights[key]) || 0);
        });

        return { score: clampUnit(score), factors };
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
        const result = {
            n: 0,
            consistent: true,
            rhythmOk: true,
            cycleSec: 0,
            consistencyRatio: 1,
            rhythmRatio: 0
        };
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
            result.consistencyRatio = mx > 0 ? mn / mx : 0;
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
            result.rhythmRatio = (mnI > 0 && Number.isFinite(mxI)) ? mxI / mnI : 0;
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
            const circleInfo = circleModule.analyseCircleTurns(
                sR.slice(a, b + 1),
                sP.slice(a, b + 1),
                sT.slice(a, b + 1),
                cfg
            );

            const ud = analyseSwings(sP, sT, a, b, pitchSwing, cfg);
            const lr = analyseSwings(sY, sT, a, b, yawSwing, cfg);

            // FOOD gets its own peak detector and its own rhythm/consistency
            // limits. It deliberately does not reuse the YES conditions.
            const foodSwing = swingThreshold(rangeP, cfg.FOOD_MIN_SWING_DEG, {
                RELATIVE_SWING_RATIO: cfg.FOOD_SWING_RATIO
            });
            const foodCfg = Object.assign({}, cfg, {
                SWING_CONSISTENCY: cfg.FOOD_SWING_CONSISTENCY,
                RHYTHM_RATIO: cfg.FOOD_RHYTHM_RATIO
            });
            const foodSwings = analyseSwings(sP, sT, a, b, foodSwing, foodCfg);
            // The swing detector counts the initial movement out of rest as an
            // extra half-swing, so (swings - 1) / 2 is the number of complete
            // up/down cycles for a movement that starts and ends still.
            const foodCycles = foodSwings.n > 0 ? (foodSwings.n - 1) / 2 : 0;
            const foodDurationMs = activeSec * 1000;
            const pitchDominance = rangeP / Math.max(rangeY, rangeR, 0.1);
            const foodPattern = foodPatternConfidence({
                cycles: foodCycles,
                cycleSec: foodSwings.cycleSec,
                rhythmRatio: foodSwings.rhythmRatio,
                consistencyRatio: foodSwings.consistencyRatio,
                pitchDominance,
                durationMs: foodDurationMs,
                rangeDeg: rangeP
            }, cfg);

            const udCycles = ud.n / 2;
            const lrCycles = lr.n / 2;

            const yawDominance = rangeY / Math.max(rangeP, rangeR, 0.1);

            const dbg =
                `completed turns ${circleInfo.completedTurns} [${circleInfo.turnDirections.join(',') || '-'}] ` +
                `net ${circleInfo.netTurns.toFixed(2)} abs ${circleInfo.absoluteTurns.toFixed(2)} ` +
                `residual ${circleInfo.residualTurns.toFixed(2)} | ` +
                `pitch ${ud.n} swings/${udCycles.toFixed(1)} cycles | ` +
                `food ${foodSwings.n} swings/${foodCycles.toFixed(1)} cycles ` +
                `(${foodSwings.cycleSec.toFixed(2)} s/cycle) | ` +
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
            // before YES/NO. WASHROOM requires exactly one completed roll/pitch
            // revolution; direction is reported for diagnostics only.
            const circularCandidate = circleInfo.valid &&
                circleInfo.ranges.roll >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                circleInfo.ranges.pitch >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                circleInfo.roundness >= cfg.CIRCLE_MIN_ROUNDNESS &&
                circleInfo.quadrantsVisited >= cfg.CIRCLE_MIN_QUADRANTS &&
                circleInfo.phaseCoverage >= cfg.CIRCLE_MIN_PHASE_COVERAGE &&
                circleInfo.absoluteTurns >= cfg.CIRCLE_CANDIDATE_MIN_ABS_TURNS;

            function evaluateWashroomCircle() {
                branchChecks = [];
                const durations = circleInfo.turnDurationsSec;
                const speedsOk = durations.length === cfg.WASHROOM_REQUIRED_TURNS &&
                    durations.every((seconds) =>
                        seconds >= cfg.CIRCLE_TURN_SEC_MIN && seconds <= cfg.CIRCLE_TURN_SEC_MAX);

                check('washroom two-axis range',
                    circleInfo.ranges.roll >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                    circleInfo.ranges.pitch >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG,
                    `R${circleInfo.ranges.roll.toFixed(0)}° P${circleInfo.ranges.pitch.toFixed(0)}°, ` +
                    `need ${cfg.CIRCLE_MIN_AXIS_RANGE_DEG}° each`);
                check('washroom round enough', circleInfo.roundness >= cfg.CIRCLE_MIN_ROUNDNESS,
                    `roundness ${circleInfo.roundness.toFixed(2)}, need ${cfg.CIRCLE_MIN_ROUNDNESS}`);
                check('washroom radius even', circleInfo.radiusCv <= cfg.CIRCLE_MAX_RADIUS_CV,
                    `radius CV ${circleInfo.radiusCv.toFixed(2)}, max ${cfg.CIRCLE_MAX_RADIUS_CV}`);
                check('washroom phase coverage', circleInfo.phaseCoverage >= cfg.CIRCLE_MIN_PHASE_COVERAGE,
                    `coverage ${circleInfo.phaseCoverage.toFixed(2)}, need ${cfg.CIRCLE_MIN_PHASE_COVERAGE}`);
                check('washroom quadrant coverage', circleInfo.quadrantsVisited >= cfg.CIRCLE_MIN_QUADRANTS,
                    `${circleInfo.quadrantsVisited} quadrants, need ${cfg.CIRCLE_MIN_QUADRANTS}`);
                check(`washroom exactly ${cfg.WASHROOM_REQUIRED_TURNS} complete circle`,
                    circleInfo.completedTurns === cfg.WASHROOM_REQUIRED_TURNS,
                    `${circleInfo.completedTurns} completed, need ${cfg.WASHROOM_REQUIRED_TURNS}`);
                check('washroom no extra arc',
                    circleInfo.residualTurns <= cfg.CIRCLE_MAX_PARTIAL_TURN,
                    `residual ${circleInfo.residualTurns.toFixed(2)} turns, max ${cfg.CIRCLE_MAX_PARTIAL_TURN}`);
                check('washroom turn speed', speedsOk,
                    `turn times [${durations.map((value) => value.toFixed(2)).join(',') || '-'}]s, ` +
                    `allowed ${cfg.CIRCLE_TURN_SEC_MIN}-${cfg.CIRCLE_TURN_SEC_MAX}s`);

                return branchChecks.every((item) => item.pass);
            }

            if (circularCandidate) {
                if (evaluateWashroomCircle()) {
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
                    circleInfo.completedTurns <= (cfg.HELP_MAX_COMPLETED_TURNS || 0) &&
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
                        circleInfo.completedTurns <= cfg.HELP_MAX_COMPLETED_TURNS,
                        `${circleInfo.completedTurns} complete turns, max ${cfg.HELP_MAX_COMPLETED_TURNS}`);

                    if (branchChecks.every((item) => item.pass)) {
                        gesture = 'HELP';
                        message = MESSAGES.HELP;
                    }
                }
            }

            // FOOD is a repeated up-and-down movement whose cycle count
            // naturally varies between people and attempts. A pitch-dominant,
            // reasonably fast oscillation inside the allowed 2-4 cycle band is
            // scored as a whole pattern rather than judged on an exact count.
            // Slow oscillations fall through to YES; fast but incomplete,
            // irregular or noisy movements are rejected.
            const foodFastEnough = foodSwings.cycleSec >= cfg.FOOD_CYCLE_SEC_MIN &&
                foodSwings.cycleSec <= cfg.FOOD_CYCLE_SEC_MAX;
            const foodCandidate = rangeP >= cfg.FOOD_MIN_RANGE_DEG &&
                pitchDominance >= cfg.FOOD_PITCH_DOMINANCE_RATIO &&
                foodCycles >= cfg.FOOD_MIN_CYCLES &&
                foodCycles <= cfg.FOOD_MAX_CYCLES &&
                foodFastEnough;
            const foodConfidence = foodPattern;

            if (!message && foodCandidate) {
                branchChecks = [];
                check('food 2-4 up/down movements',
                    foodCycles >= cfg.FOOD_MIN_CYCLES && foodCycles <= cfg.FOOD_MAX_CYCLES,
                    `${foodCycles.toFixed(1)} cycles, allowed ${cfg.FOOD_MIN_CYCLES}-${cfg.FOOD_MAX_CYCLES}, ` +
                    `target ${cfg.FOOD_CENTRAL_MIN_CYCLES}-${cfg.FOOD_CENTRAL_MAX_CYCLES}`);
                check('food vertical range', rangeP >= cfg.FOOD_MIN_RANGE_DEG,
                    `pitch range ${rangeP.toFixed(1)}°, need ${cfg.FOOD_MIN_RANGE_DEG}°`);
                check('food vertical dominance', pitchDominance >= cfg.FOOD_PITCH_DOMINANCE_RATIO,
                    `pitch ${pitchDominance.toFixed(2)}x next axis, need ${cfg.FOOD_PITCH_DOMINANCE_RATIO}x`);
                check('food consistent amplitude', foodSwings.consistent,
                    `middle swing ratio ${foodSwings.consistencyRatio.toFixed(2)}, ` +
                    `need ${cfg.FOOD_SWING_CONSISTENCY}`);
                check('food steady rhythm', foodSwings.rhythmOk,
                    `peak gap ratio ${foodSwings.rhythmRatio.toFixed(2)}, max ${cfg.FOOD_RHYTHM_RATIO}`);
                check('food frequency',
                    foodSwings.cycleSec >= cfg.FOOD_CYCLE_SEC_MIN &&
                    foodSwings.cycleSec <= cfg.FOOD_CYCLE_SEC_MAX,
                    `${foodSwings.cycleSec.toFixed(2)} s/cycle, allowed ` +
                    `${cfg.FOOD_CYCLE_SEC_MIN}-${cfg.FOOD_CYCLE_SEC_MAX}`);
                check('food duration',
                    foodDurationMs >= cfg.FOOD_MIN_DURATION_MS &&
                    foodDurationMs <= cfg.FOOD_MAX_DURATION_MS,
                    `${foodDurationMs.toFixed(0)} ms, allowed ` +
                    `${cfg.FOOD_MIN_DURATION_MS}-${cfg.FOOD_MAX_DURATION_MS} ms`);
                check('food pattern confidence',
                    foodConfidence.score >= cfg.FOOD_MIN_CONFIDENCE,
                    `score ${foodConfidence.score.toFixed(2)}, need ${cfg.FOOD_MIN_CONFIDENCE}`);

                if (branchChecks.every((item) => item.pass)) {
                    gesture = 'FOOD';
                    message = MESSAGES.FOOD;
                } else {
                    why = firstFailure();
                }
            }

            if (!message && !foodCandidate) {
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
                    circle: {
                        completedTurns: circleInfo.completedTurns,
                        turnDirections: circleInfo.turnDirections.slice(),
                        direction: circleInfo.direction,
                        directionConsistent: circleInfo.directionConsistent,
                        netTurns: circleInfo.netTurns,
                        absoluteTurns: circleInfo.absoluteTurns,
                        residualTurns: circleInfo.residualTurns,
                        turnDurationsSec: circleInfo.turnDurationsSec.slice()
                    },
                    food: {
                        swings: foodSwings.n,
                        cycles: foodCycles,
                        cycleSec: foodSwings.cycleSec,
                        consistent: foodSwings.consistent,
                        rhythmOk: foodSwings.rhythmOk,
                        pitchDominance,
                        confidence: foodConfidence.score,
                        confidenceFactors: foodConfidence.factors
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
                        food: foodCycles,
                        washroom: circleInfo.completedTurns === 1 ? 1 : 0,
                        help: tapInfo.count
                    },
                    swingThresholds: { pitch: pitchSwing, yaw: yawSwing, food: foodSwing },
                    consistent: { yes: ud.consistent, no: lr.consistent, food: foodSwings.consistent },
                    rhythmOk: { yes: ud.rhythmOk, no: lr.rhythmOk, food: foodSwings.rhythmOk },
                    cycleSec: { yes: ud.cycleSec, no: lr.cycleSec, food: foodSwings.cycleSec },
                    confidence: { food: foodConfidence.score, factors: foodConfidence.factors },
                    circle: circleInfo,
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
