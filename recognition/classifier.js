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

    const DEFAULT_THRESHOLDS = Object.assign({}, configModule.THUNA_CONFIG.classifier);
    const RAD_TO_DEG = 180 / Math.PI;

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

            // Circle geometry around the centre of the movement.
            let cr = 0;
            let cp = 0;
            for (let i = a; i <= b; i++) {
                cr += sR[i];
                cp += sP[i];
            }
            cr /= n;
            cp /= n;

            let wind = 0;
            let sumAbs = 0;
            let prev = 0;
            let radSum = 0;
            let radSq = 0;
            let have = false;

            for (let i = a; i <= b; i++) {
                const dr = sR[i] - cr;
                const dp = sP[i] - cp;
                const rad = Math.hypot(dr, dp);
                radSum += rad;
                radSq += rad * rad;
                if (rad < cfg.CIRCLE_MIN_RAD_DEG) {
                    have = false;
                    continue;
                }
                const phi = Math.atan2(dp, dr) * RAD_TO_DEG;
                if (have) {
                    let d = phi - prev;
                    while (d > 180) d -= 360;
                    while (d < -180) d += 360;
                    if (Math.abs(d) < cfg.CIRCLE_MAX_STEP_DEG) {
                        wind += d;
                        sumAbs += Math.abs(d);
                    }
                }
                prev = phi;
                have = true;
            }

            const meanRad = radSum / n;
            const variance = radSq / n - meanRad * meanRad;
            const radCv = Math.sqrt(variance > 0 ? variance : 0) / (meanRad > 0.1 ? meanRad : 0.1);

            const ud = analyseSwings(sP, sT, a, b, pitchSwing, cfg);
            const lr = analyseSwings(sY, sT, a, b, yawSwing, cfg);

            const udCycles = ud.n / 2;
            const lrCycles = lr.n / 2;
            const circles = wind / 360.0;

            const pitchDominance = rangeP / Math.max(rangeY, rangeR, 0.1);
            const yawDominance = rangeY / Math.max(rangeP, rangeR, 0.1);

            const dbg =
                `circles ${circles.toFixed(2)} | pitch ${ud.n} swings/${udCycles.toFixed(1)} cycles | ` +
                `yaw ${lr.n} swings/${lrCycles.toFixed(1)} cycles | ` +
                `range R${rangeR.toFixed(0)} P${rangeP.toFixed(0)} Y${rangeY.toFixed(0)} | ` +
                `dominance P${pitchDominance.toFixed(2)} Y${yawDominance.toFixed(2)} | ` +
                `peaks >= P${pitchSwing.toFixed(1)}° Y${yawSwing.toFixed(1)}° | ${activeSec.toFixed(1)}s`;

            let gesture = null;
            let message = null;
            let why = 'movement not clear - move in one direction only';

            function firstFailure() {
                const failed = branchChecks.find((item) => !item.pass);
                return failed ? `${failed.name}: ${failed.detail}` : why;
            }

            if (Math.abs(wind) >= cfg.CIRCLE_CAND_DEG) {
                // FOOD: approximately two circles, not geometrically perfect ones.
                branchChecks = [];
                const t = Math.abs(wind) / 360.0;
                const turns = Math.round(t);
                const cw = (wind < 0) !== cfg.INVERT_CIRCLE;
                const perTurnSec = turns > 0 ? activeSec / turns : 0;

                check('circle started', turns >= 1, `${turns} whole turns inferred from ${t.toFixed(2)}`);
                check('circle turn tolerance', Math.abs(t - turns) <= cfg.TURN_TOLERANCE,
                    `${Math.abs(t - turns).toFixed(2)} turns from whole, allowed ${cfg.TURN_TOLERANCE}`);
                check('circle round enough',
                    Math.min(rangeR, rangeP) >= cfg.ROUND_RATIO * Math.max(rangeR, rangeP),
                    `R${rangeR.toFixed(0)}° P${rangeP.toFixed(0)}°, need ${cfg.ROUND_RATIO}`);
                check('circle radius even', radCv <= cfg.RADIUS_CV_MAX,
                    `radius CV ${radCv.toFixed(2)}, max ${cfg.RADIUS_CV_MAX}`);
                check('circle smooth', Math.abs(wind) >= cfg.SMOOTH_RATIO * sumAbs,
                    `net ${Math.abs(wind).toFixed(0)}° vs total ${sumAbs.toFixed(0)}°`);
                check('circle speed', turns > 0 && perTurnSec >= cfg.TURN_SEC_MIN && perTurnSec <= cfg.TURN_SEC_MAX,
                    `${perTurnSec.toFixed(2)} s/turn, allowed ${cfg.TURN_SEC_MIN}-${cfg.TURN_SEC_MAX}`);
                check('exactly two circles', turns === cfg.REQUIRED_CIRCLES,
                    `${turns} circles, need ${cfg.REQUIRED_CIRCLES}`);

                if (cfg.FOOD_DIRECTION === 1) {
                    check('anticlockwise circles', !cw, cw ? 'clockwise' : 'anticlockwise');
                } else if (cfg.FOOD_DIRECTION === -1) {
                    check('clockwise circles', cw, cw ? 'clockwise' : 'anticlockwise');
                }

                if (checks.every((item) => item.pass)) {
                    gesture = 'FOOD';
                    message = MESSAGES.FOOD;
                }
            } else {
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
                    circles,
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
                    cycles: { yes: udCycles, no: lrCycles, food: circles },
                    swingThresholds: { pitch: pitchSwing, yaw: yawSwing },
                    consistent: { yes: ud.consistent, no: lr.consistent },
                    rhythmOk: { yes: ud.rhythmOk, no: lr.rhythmOk },
                    cycleSec: { yes: ud.cycleSec, no: lr.cycleSec },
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
