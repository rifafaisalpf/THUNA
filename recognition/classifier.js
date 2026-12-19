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
    const RAD_TO_DEG = 180 / Math.PI;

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

    function medianOf(values) {
        const finite = values.filter((value) => Number.isFinite(value) && value >= 0)
            .slice().sort((a, b) => a - b);
        if (!finite.length) return 0;
        const middle = Math.floor(finite.length / 2);
        return finite.length % 2
            ? finite[middle]
            : (finite[middle - 1] + finite[middle]) / 2;
    }

    /**
     * Combined FOOD pattern confidence in [0, 1].
     *
     * The hard gates decide whether the raw-sensor rhythm is plausible at all.
     * This score then describes how close it is to the three-cycle reference
     * pattern measured from the real FOOD recordings. No single soft factor
     * rejects a movement by itself.
     */
    function foodPatternConfidence(food, cfg) {
        const weights = cfg.FOOD_CONFIDENCE_WEIGHTS || {};
        const strongDominance = cfg.FOOD_STRONG_TILT_DOMINANCE || 2.5;
        const dominanceFloor = cfg.FOOD_MIN_TILT_DOMINANCE || 1.0;
        const denseSampleMs = cfg.FOOD_DENSE_SAMPLE_MS || 100;
        const maxRhythm = cfg.FOOD_MAX_RHYTHM_RATIO || 4.0;

        const factors = {
            count: bandScore(food.cycles,
                cfg.FOOD_CENTRAL_MIN_CYCLES || 2.5,
                cfg.FOOD_CENTRAL_MAX_CYCLES || 3.5,
                1.5),
            frequency: bandScore(food.cycleSec,
                cfg.FOOD_CYCLE_SEC_SWEET_MIN || 0.40,
                cfg.FOOD_CYCLE_SEC_SWEET_MAX || 1.60,
                0.80),
            // Sparse saved recordings have irregular gaps. Only judge rhythm
            // when samples are dense enough for gaps to reflect the movement.
            rhythm: food.sampleIntervalMs >= denseSampleMs
                ? 1
                : (food.rhythmRatio > 0
                    ? clampUnit((maxRhythm - food.rhythmRatio) /
                        Math.max(maxRhythm - 1.6, 1e-6))
                    : 1),
            consistency: clampUnit((Math.max(food.tiltTurns, food.gyroRuns) - 2) / 6),
            dominance: clampUnit((food.tiltDominance - dominanceFloor * 0.75) /
                Math.max(strongDominance - dominanceFloor * 0.75, 1e-6)),
            duration: bandScore(food.durationMs,
                cfg.FOOD_MIN_DURATION_MS || 500,
                cfg.FOOD_MAX_DURATION_MS || 5000,
                1500),
            amplitude: clampUnit((food.tiltRange - (cfg.FOOD_MIN_TILT_DEG || 12)) / 40)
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

    /** Trim still samples at both ends while keeping a small active margin. */
    function activeBounds(samples, stillDps) {
        let a = 0;
        let b = samples.length - 1;
        while (a < b && Number(samples[a] && samples[a].motion) <= stillDps) a += 1;
        while (b > a && Number(samples[b] && samples[b].motion) <= stillDps) b -= 1;
        return {
            a: a >= 2 ? a - 2 : 0,
            b: b + 2 < samples.length ? b + 2 : samples.length - 1
        };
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

    /**
     * Count confirmed turns of raw accelerometer-derived pitch. Timestamps are
     * used for gap checks so irregular sample spacing cannot masquerade as a
     * faster or slower rhythm.
     */
    function analyseFoodTurns(values, times, ratio, floor, minHalfMs) {
        const result = { count: 0, gapsMs: [], swings: [] };
        if (values.length < 3) return result;

        const hysteresis = Math.max(floor, ratio * rangeOf(values, 0, values.length - 1));
        let direction = 0;
        let extreme = values[0];
        let extremeIndex = 0;
        let anchor = values[0];
        const turns = [];

        for (let i = 1; i < values.length; i += 1) {
            const value = values[i];
            if (direction === 0) {
                if (value - extreme >= hysteresis) {
                    direction = 1;
                    anchor = extreme;
                    extreme = value;
                    extremeIndex = i;
                } else if (extreme - value >= hysteresis) {
                    direction = -1;
                    anchor = extreme;
                    extreme = value;
                    extremeIndex = i;
                }
            } else if (direction > 0) {
                if (value > extreme) {
                    extreme = value;
                    extremeIndex = i;
                } else if (extreme - value >= hysteresis) {
                    turns.push({ t: times[extremeIndex], swing: extreme - anchor });
                    anchor = extreme;
                    direction = -1;
                    extreme = value;
                    extremeIndex = i;
                }
            } else {
                if (value < extreme) {
                    extreme = value;
                    extremeIndex = i;
                } else if (value - extreme >= hysteresis) {
                    turns.push({ t: times[extremeIndex], swing: anchor - extreme });
                    anchor = extreme;
                    direction = 1;
                    extreme = value;
                    extremeIndex = i;
                }
            }
        }

        const confirmed = [];
        turns.forEach((turn) => {
            if (!confirmed.length || turn.t - confirmed[confirmed.length - 1].t >= minHalfMs) {
                confirmed.push(turn);
            }
        });
        result.count = confirmed.length;
        result.gapsMs = confirmed.slice(1).map((turn, i) => turn.t - confirmed[i].t);
        result.swings = confirmed.map((turn) => turn.swing);
        return result;
    }

    /** Count sustained alternating sign runs on one gyroscope axis. */
    function analyseGyroRuns(values, times, ratio, floor, minDwellMs) {
        let peak = 0;
        values.forEach((value) => { peak = Math.max(peak, Math.abs(value)); });
        const threshold = Math.max(floor, ratio * peak);
        let sign = 0;
        let start = 0;
        const runs = [];

        for (let i = 0; i < values.length; i += 1) {
            const next = values[i] > threshold ? 1 : (values[i] < -threshold ? -1 : 0);
            if (!next) continue;
            if (!sign) {
                sign = next;
                start = i;
            } else if (next !== sign) {
                if (times[i - 1] - times[start] >= minDwellMs) {
                    runs.push({ sign, startMs: times[start] });
                }
                sign = next;
                start = i;
            }
        }
        if (sign && times[times.length - 1] - times[start] >= minDwellMs) {
            runs.push({ sign, startMs: times[start] });
        }

        return {
            count: runs.length,
            runs,
            threshold,
            gapsMs: runs.slice(1).map((run, i) => run.startMs - runs[i].startMs)
        };
    }

    /**
     * Real-recording FOOD analysis. Uses the raw six MPU6050 channels instead
     * of the filtered orientation stream, because long gaps in the saved FOOD
     * logs re-anchor the complementary filter and destroy its pitch history.
     */
    function analyseFoodPattern(rawSamples, a, b, timestamps, cfg) {
        const tilt = [];
        const tiltRoll = [];
        const gx = [];
        const gy = [];
        const gz = [];
        const times = [];

        for (let i = a; i <= b; i += 1) {
            const sample = rawSamples[i] || {};
            const ax = Number(sample.ax) || 0;
            const ay = Number(sample.ay) || 0;
            const az = Number(sample.az) || 0;
            tilt.push(Math.atan2(-ax, Math.hypot(ay, az)) * RAD_TO_DEG);
            tiltRoll.push(Math.atan2(ay, az) * RAD_TO_DEG);
            gx.push(Number(sample.gx) || 0);
            gy.push(Number(sample.gy) || 0);
            gz.push(Number(sample.gz) || 0);
            times.push(timestamps && Number.isFinite(timestamps[i]) ? timestamps[i] : i * 20);
        }

        const tiltTurns = analyseFoodTurns(tilt, times,
            cfg.FOOD_TILT_SWING_RATIO,
            cfg.FOOD_TILT_SWING_MIN_DEG,
            cfg.FOOD_MIN_HALF_MS);
        const gyroRuns = analyseGyroRuns(gy, times,
            cfg.FOOD_GYRO_RUN_RATIO,
            cfg.FOOD_GYRO_RUN_MIN_DPS,
            cfg.FOOD_MIN_HALF_MS);
        const yawRateRuns = analyseGyroRuns(gz, times,
            cfg.FOOD_GYRO_RUN_RATIO,
            cfg.FOOD_GYRO_RUN_MIN_DPS,
            cfg.FOOD_MIN_HALF_MS);

        const tiltRange = rangeOf(tilt, 0, tilt.length - 1);
        const tiltRollRange = rangeOf(tiltRoll, 0, tiltRoll.length - 1);
        const gxRange = rangeOf(gx, 0, gx.length - 1);
        const gyRange = rangeOf(gy, 0, gy.length - 1);
        const gzRange = rangeOf(gz, 0, gz.length - 1);
        const gapsMs = tiltTurns.gapsMs.concat(gyroRuns.gapsMs)
            .filter((gap) => Number.isFinite(gap) && gap >= 0);
        const positiveGaps = gapsMs.filter((gap) => gap > 0);
        const rhythmRatio = positiveGaps.length
            ? Math.max.apply(null, positiveGaps) / Math.min.apply(null, positiveGaps)
            : 0;
        const sampleGaps = times.slice(1)
            .map((time, i) => time - times[i])
            .filter((gap) => Number.isFinite(gap) && gap > 0);

        const info = {
            samples: tilt.length,
            durationMs: times.length > 1 ? times[times.length - 1] - times[0] : 0,
            tiltRange,
            tiltRollRange,
            tiltDominance: tiltRange / Math.max(tiltRollRange, 1),
            gxRange,
            gyRange,
            gzRange,
            gyroDominance: gyRange / Math.max(gxRange, gzRange, 1),
            gyPeak: gyroRuns.threshold > 0
                ? Math.max.apply(null, gy.map(Math.abs))
                : 0,
            gyroRunThreshold: gyroRuns.threshold,
            tiltTurns: tiltTurns.count,
            tiltSwings: tiltTurns.swings.slice(),
            gyroRuns: gyroRuns.count,
            yawRateRuns: yawRateRuns.count,
            // Gyro-Y direction runs are the cleaner count on real recordings;
            // accelerometer tilt can add extra turns during one physical
            // movement. Fall back to tilt only when gyro runs are inconclusive.
            // Gyro-Y runs give the clean count when a movement contains enough
            // sweeps. With only 2-4 runs, raw tilt still helps recover a full
            // cycle that sparse gyro samples undercount.
            cycles: gyroRuns.count >= 5
                ? Math.max(0, (gyroRuns.count - 1) / 2)
                : Math.min(tiltTurns.count / 2, cfg.FOOD_MAX_CYCLES || 4.5),
            cycleSec: medianOf(gapsMs) / 1000,
            gapsMs,
            rhythmRatio,
            sampleIntervalMs: medianOf(sampleGaps),
            longGaps: gapsMs.filter((gap) => gap > (cfg.FOOD_MAX_PAUSE_MS || 1600)).length
        };
        info.confidence = foodPatternConfidence(info, cfg);
        return info;
    }

    /** Hard gates for the whole-pattern FOOD decision. */
    function evaluateFoodPattern(info, cfg) {
        const checks = [];

        function add(name, pass, detail) {
            checks.push({ name, pass: Boolean(pass), detail });
        }

        const repeatOk = info.tiltTurns >= (cfg.FOOD_MIN_TURNS || 3) ||
            info.gyroRuns >= (cfg.FOOD_MIN_GYRO_RUNS || 3);
        const gyroDominanceOk = info.gyroDominance >= (cfg.FOOD_PREFERRED_GYRO_DOMINANCE || 1.2) ||
            (info.gyroDominance >= (cfg.FOOD_MIN_GYRO_DOMINANCE || 1.0) &&
                info.tiltDominance >= (cfg.FOOD_STRONG_TILT_DOMINANCE || 2.5));
        const pausesOk = info.longGaps <= (cfg.FOOD_MAX_LONG_PAUSES || 0);
        const denseSamples = info.sampleIntervalMs > 0 &&
            info.sampleIntervalMs < (cfg.FOOD_DENSE_SAMPLE_MS || 100);
        const rhythmOk = !denseSamples ||
            info.rhythmRatio <= (cfg.FOOD_MAX_RHYTHM_RATIO || 4.0);

        add('food samples', info.samples >= (cfg.FOOD_MIN_SAMPLES || 5),
            `${info.samples} samples, need ${cfg.FOOD_MIN_SAMPLES || 5}`);
        add('food duration', info.durationMs >= (cfg.FOOD_MIN_DURATION_MS || 500) &&
            info.durationMs <= (cfg.FOOD_MAX_DURATION_MS || 5000),
            `${info.durationMs.toFixed(0)} ms, allowed ` +
            `${cfg.FOOD_MIN_DURATION_MS || 500}-${cfg.FOOD_MAX_DURATION_MS || 5000} ms`);
        add('food tilt range', info.tiltRange >= (cfg.FOOD_MIN_TILT_DEG || 12),
            `raw tilt range ${info.tiltRange.toFixed(1)}°, need ${cfg.FOOD_MIN_TILT_DEG || 12}°`);
        add('food gyro strength', info.gyPeak >= (cfg.FOOD_MIN_GYRO_PEAK_DPS || 240),
            `gyro-Y peak ${info.gyPeak.toFixed(0)} dps, need ${cfg.FOOD_MIN_GYRO_PEAK_DPS || 240}`);
        add('food vertical dominance', info.tiltDominance >= (cfg.FOOD_MIN_TILT_DOMINANCE || 1.0),
            `tilt ${info.tiltDominance.toFixed(2)}x raw roll, need ` +
            `${cfg.FOOD_MIN_TILT_DOMINANCE || 1.0}x`);
        add('food gyro-Y dominance', gyroDominanceOk,
            `gyro-Y ${info.gyroDominance.toFixed(2)}x X/Z, tilt ` +
            `${info.tiltDominance.toFixed(2)}x roll`);
        add('food 2-4 up/down cycles', info.cycles >= (cfg.FOOD_MIN_CYCLES || 1.5) &&
            info.cycles <= (cfg.FOOD_MAX_CYCLES || 4.5),
            `${info.cycles.toFixed(1)} cycles, target ` +
            `${cfg.FOOD_TARGET_CYCLES || 3}`);
        add('food repeated turns', repeatOk,
            `${info.tiltTurns} tilt turns, ${info.gyroRuns} gyro-Y runs`);
        add('food pauses', pausesOk,
            `${info.longGaps} gap(s) over ${cfg.FOOD_MAX_PAUSE_MS || 1600} ms, max ` +
            `${cfg.FOOD_MAX_LONG_PAUSES || 0}`);
        add('food steady dense rhythm', rhythmOk,
            `sample interval ${info.sampleIntervalMs.toFixed(0)} ms, ` +
            `peak-gap ratio ${info.rhythmRatio.toFixed(2)}`);
        add('food pattern confidence', info.confidence.score >= (cfg.FOOD_MIN_CONFIDENCE || 0.55),
            `score ${info.confidence.score.toFixed(2)}, need ${cfg.FOOD_MIN_CONFIDENCE || 0.55}`);

        return {
            candidate: checks.every((entry) => entry.pass),
            checks,
            repeatOk,
            gyroDominanceOk,
            pausesOk,
            rhythmOk,
            failure: checks.find((entry) => !entry.pass) || null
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

        function foodMetrics(info, evaluation) {
            return {
                swings: Math.max(info.tiltTurns, info.gyroRuns),
                cycles: info.cycles,
                cycleSec: info.cycleSec,
                consistent: evaluation.repeatOk,
                rhythmOk: evaluation.pausesOk && evaluation.rhythmOk,
                pitchDominance: info.tiltDominance,
                confidence: info.confidence.score,
                confidenceFactors: info.confidence.factors,
                tiltTurns: info.tiltTurns,
                tiltSwings: info.tiltSwings.slice(),
                gyroRuns: info.gyroRuns,
                yawRateRuns: info.yawRateRuns,
                gyroDominance: info.gyroDominance,
                gyroPeak: info.gyPeak,
                tiltRange: info.tiltRange,
                sampleIntervalMs: info.sampleIntervalMs,
                rhythmRatio: info.rhythmRatio,
                longGaps: info.longGaps
            };
        }

        function sparseFoodResult(info, evaluation, timestamp) {
            const accepted = evaluation.candidate;
            const reason = accepted ? null :
                (evaluation.failure
                    ? `${evaluation.failure.name}: ${evaluation.failure.detail}`
                    : 'food rhythm not clear');
            return {
                recognized: accepted,
                ignored: !accepted,
                gesture: accepted ? 'FOOD' : null,
                message: accepted ? MESSAGES.FOOD : null,
                reason,
                debug: `food ${info.tiltTurns} tilt turns, ${info.gyroRuns} gyro-Y runs, ` +
                    `${info.cycles.toFixed(1)} cycles, ` +
                    `tilt ${info.tiltDominance.toFixed(2)}x roll, ` +
                    `gyro-Y ${info.gyroDominance.toFixed(2)}x X/Z, ` +
                    `confidence ${info.confidence.score.toFixed(2)}`,
                metrics: { food: foodMetrics(info, evaluation) },
                diagnostics: {
                    checks: evaluation.checks.slice(),
                    cycles: { food: info.cycles },
                    confidence: {
                        food: info.confidence.score,
                        factors: info.confidence.factors
                    }
                },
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

            // Trim still portions from both ends. FOOD is evaluated from raw
            // samples before the generic sample-count guard because real sparse
            // FOOD recordings can contain fewer than twelve frames.
            const bounds = activeBounds(rawSamples, cfg.STILL_DPS);
            const a = bounds.a;
            const b = bounds.b;
            const foodInfo = analyseFoodPattern(rawSamples, a, b, sT, cfg);
            const foodEvaluation = evaluateFoodPattern(foodInfo, cfg);

            // Shared circular analysis: count completed revolutions per
            // direction instead of relying on the overall net winding.
            const circleInfo = circleModule.analyseCircleTurns(
                sR.slice(a, b + 1),
                sP.slice(a, b + 1),
                sT.slice(a, b + 1),
                cfg
            );
            const yawRangeForCircle = rangeOf(sY, a, b);
            const rollPitchMax = Math.max(circleInfo.ranges.roll, circleInfo.ranges.pitch, 0.1);
            const yawDominantForCircle =
                yawRangeForCircle / rollPitchMax >= (cfg.FOOD_CIRCULAR_MAX_YAW_DOMINANCE || 2.0);

            const circularLooking = circleInfo.valid &&
                !yawDominantForCircle &&
                circleInfo.roundness >= (cfg.FOOD_CIRCULAR_MIN_ROUNDNESS || 0.60) &&
                circleInfo.quadrantsVisited >= (cfg.FOOD_CIRCULAR_MIN_QUADRANTS || 4) &&
                circleInfo.absoluteTurns >= (cfg.FOOD_CIRCULAR_MIN_ABS_TURNS || 1.0);
            const circularFailure = circularLooking ? {
                name: 'food not circular',
                pass: false,
                detail: `roundness ${circleInfo.roundness.toFixed(2)}, ` +
                    `${circleInfo.quadrantsVisited} quadrants, ` +
                    `${circleInfo.absoluteTurns.toFixed(2)} turns of roll/pitch`
            } : null;
            if (foodEvaluation.candidate && circularFailure) {
                foodEvaluation.candidate = false;
                foodEvaluation.failure = circularFailure;
                foodEvaluation.checks.push(circularFailure);
            }

            const n = b - a + 1;
            if (n < cfg.MIN_ACTIVE_SAMPLES) {
                // Sparse recordings are never guessed. Report why the raw FOOD
                // rhythm was not clear so these can be reviewed as ambiguous
                // instead of silently disappearing as "too short".
                const result = sparseFoodResult(foodInfo, foodEvaluation, nowTs);
                result.reason = `ignored: ${n} active samples, need ${cfg.MIN_ACTIVE_SAMPLES}; ` +
                    `${result.reason}`;
                result.debug = `sparse recording | ${result.debug}`;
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

            const ud = analyseSwings(sP, sT, a, b, pitchSwing, cfg);
            const lr = analyseSwings(sY, sT, a, b, yawSwing, cfg);

            const pitchDominance = rangeP / Math.max(rangeY, rangeR, 0.1);
            const foodCandidate = foodEvaluation.candidate;
            const foodConfidence = foodInfo.confidence;

            const udCycles = ud.n / 2;
            const lrCycles = lr.n / 2;

            const yawDominance = rangeY / Math.max(rangeP, rangeR, 0.1);

            const dbg =
                `completed turns ${circleInfo.completedTurns} [${circleInfo.turnDirections.join(',') || '-'}] ` +
                `net ${circleInfo.netTurns.toFixed(2)} abs ${circleInfo.absoluteTurns.toFixed(2)} ` +
                `residual ${circleInfo.residualTurns.toFixed(2)} | ` +
                `pitch ${ud.n} swings/${udCycles.toFixed(1)} cycles | ` +
                `food ${foodInfo.tiltTurns}/${foodInfo.gyroRuns} raw turns ` +
                `(${foodInfo.cycles.toFixed(1)} cycles, ` +
                `${foodInfo.cycleSec.toFixed(2)} s/half-turn) | ` +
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
            // before YES/NO. WASHROOM is a real-recorded hand wash/rub arc:
            // one meaningful roll+pitch arc/loop (not always a strictly closed
            // synthetic circle), with comparable two-axis movement and no yaw
            // dominance. Incomplete/ambiguous arcs remain unrecognised.
            const arcTurns = Math.max(
                circleInfo.maxAbortedTurn || 0,
                (circleInfo.completedTurns || 0) + (circleInfo.residualTurns || 0)
            );
            const circularCandidate = circleInfo.valid &&
                circleInfo.ranges.roll >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                circleInfo.ranges.pitch >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                circleInfo.roundness >= cfg.CIRCLE_MIN_ROUNDNESS &&
                circleInfo.quadrantsVisited >= cfg.CIRCLE_MIN_QUADRANTS &&
                circleInfo.phaseCoverage >= cfg.CIRCLE_MIN_PHASE_COVERAGE &&
                circleInfo.absoluteTurns >= cfg.CIRCLE_CANDIDATE_MIN_ABS_TURNS &&
                arcTurns >= (cfg.WASHROOM_MIN_ARC_TURNS || 0.40);

            function evaluateWashroomCircle() {
                branchChecks = [];
                const minAxis = Math.min(circleInfo.ranges.roll, circleInfo.ranges.pitch);
                const maxAxis = Math.max(circleInfo.ranges.roll, circleInfo.ranges.pitch);
                const axisRatio = minAxis / Math.max(maxAxis, 0.1);
                const yawDom = rangeY / Math.max(rangeR, rangeP, 0.1);
                const axisDom = Math.max(rangeR, rangeP) / Math.max(Math.min(rangeR, rangeP), rangeY, 0.1);
                const durationMs = activeSec * 1000;
                const durations = circleInfo.turnDurationsSec;
                const speedsOk = durations.length === 0 || durations.every((seconds) =>
                    seconds >= cfg.CIRCLE_TURN_SEC_MIN && seconds <= cfg.CIRCLE_TURN_SEC_MAX);

                check('washroom sample count', n >= (cfg.WASHROOM_MIN_SAMPLES || 10),
                    `${n} active samples, need ${cfg.WASHROOM_MIN_SAMPLES || 10}`);
                check('washroom duration',
                    durationMs >= (cfg.WASHROOM_MIN_DURATION_MS || 1200) &&
                    durationMs <= (cfg.WASHROOM_MAX_DURATION_MS || 7000),
                    `${durationMs.toFixed(0)} ms, allowed ${cfg.WASHROOM_MIN_DURATION_MS || 1200}-${cfg.WASHROOM_MAX_DURATION_MS || 4000} ms`);
                check('washroom two-axis range',
                    circleInfo.ranges.roll >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG &&
                    circleInfo.ranges.pitch >= cfg.CIRCLE_MIN_AXIS_RANGE_DEG,
                    `R${circleInfo.ranges.roll.toFixed(0)}° P${circleInfo.ranges.pitch.toFixed(0)}°, ` +
                    `need ${cfg.CIRCLE_MIN_AXIS_RANGE_DEG}° each`);
                check('washroom axis balance', axisRatio >= (cfg.WASHROOM_MIN_AXIS_RATIO || 0.25),
                    `minor/major axis ratio ${axisRatio.toFixed(2)}, need ${cfg.WASHROOM_MIN_AXIS_RATIO || 0.25}`);
                check('washroom round enough', circleInfo.roundness >= cfg.CIRCLE_MIN_ROUNDNESS,
                    `roundness ${circleInfo.roundness.toFixed(2)}, need ${cfg.CIRCLE_MIN_ROUNDNESS}`);
                check('washroom radius even', circleInfo.radiusCv <= cfg.CIRCLE_MAX_RADIUS_CV,
                    `radius CV ${circleInfo.radiusCv.toFixed(2)}, max ${cfg.CIRCLE_MAX_RADIUS_CV}`);
                check('washroom phase coverage', circleInfo.phaseCoverage >= cfg.CIRCLE_MIN_PHASE_COVERAGE,
                    `coverage ${circleInfo.phaseCoverage.toFixed(2)}, need ${cfg.CIRCLE_MIN_PHASE_COVERAGE}`);
                check('washroom quadrant coverage', circleInfo.quadrantsVisited >= cfg.CIRCLE_MIN_QUADRANTS,
                    `${circleInfo.quadrantsVisited} quadrants, need ${cfg.CIRCLE_MIN_QUADRANTS}`);
                check('washroom one meaningful arc',
                    arcTurns >= (cfg.WASHROOM_MIN_ARC_TURNS || 0.40) &&
                    arcTurns <= (cfg.WASHROOM_MAX_ARC_TURNS || 1.30),
                    `arc ${arcTurns.toFixed(2)} turns (completed ${circleInfo.completedTurns}, aborted ${circleInfo.maxAbortedTurn.toFixed(2)}), ` +
                    `need ${cfg.WASHROOM_MIN_ARC_TURNS || 0.40}-${cfg.WASHROOM_MAX_ARC_TURNS || 1.30}`);
                check('washroom not repeated circles',
                    circleInfo.completedTurns <= (cfg.WASHROOM_MAX_COMPLETED_TURNS || 1) &&
                    circleInfo.absoluteTurns <= (cfg.WASHROOM_MAX_ABS_TURNS || 1.80),
                    `completed ${circleInfo.completedTurns}, absolute ${circleInfo.absoluteTurns.toFixed(2)}, ` +
                    `max completed ${cfg.WASHROOM_MAX_COMPLETED_TURNS || 1} / abs ${cfg.WASHROOM_MAX_ABS_TURNS || 1.80}`);
                check('washroom not yaw-dominant',
                    yawDom <= (cfg.WASHROOM_MAX_YAW_DOMINANCE || 1.25),
                    `yaw dominance ${yawDom.toFixed(2)}x, max ${cfg.WASHROOM_MAX_YAW_DOMINANCE || 1.25}`);
                check('washroom not one-axis shake',
                    axisDom <= (cfg.WASHROOM_MAX_AXIS_DOMINANCE || 2.20),
                    `axis dominance ${axisDom.toFixed(2)}x, max ${cfg.WASHROOM_MAX_AXIS_DOMINANCE || 2.20}`);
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

            // FOOD is now decided by its raw-sensor rhythm, not by the filtered
            // pitch swing counter. The checks were evaluated once from the
            // trimmed raw samples above; circular and tap gestures still take
            // precedence so their motion is never relabelled as FOOD.
            if (!message && foodCandidate) {
                branchChecks = foodEvaluation.checks.slice();
                checks.push.apply(checks, branchChecks);
                gesture = 'FOOD';
                message = MESSAGES.FOOD;
            }

            // A failed FOOD attempt with the same raw signature stays unclear.
            // It must not be relabelled YES just because the filtered pitch
            // stream happens to contain a couple of swings.
            const foodIntent = foodInfo.gyroDominance >=
                (cfg.FOOD_PREFERRED_GYRO_DOMINANCE || 1.2) &&
                foodInfo.tiltDominance >= (cfg.FOOD_MIN_TILT_DOMINANCE || 1.0) &&
                foodInfo.gyPeak >= (cfg.FOOD_MIN_GYRO_PEAK_DPS || 240) &&
                foodInfo.cycles >= (cfg.FOOD_MIN_CYCLES || 1.5) * 0.5;

            if (!message && !foodCandidate && (foodIntent || circularFailure)) {
                if (circularFailure && !foodIntent) {
                    branchChecks = [circularFailure];
                    checks.push(circularFailure);
                    why = `${circularFailure.name}: ${circularFailure.detail}`;
                } else {
                    branchChecks = foodEvaluation.checks.slice();
                    checks.push.apply(checks, branchChecks);
                    why = firstFailure();
                }
            }

            if (!message && !foodCandidate && !foodIntent && !circularFailure) {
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
                    food: foodMetrics(foodInfo, foodEvaluation),
                    filteredPitch: {
                        swings: ud.n,
                        cycles: udCycles,
                        cycleSec: ud.cycleSec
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
                    swings: {
                        pitch: ud.n,
                        yaw: lr.n,
                        foodTiltTurns: foodInfo.tiltTurns,
                        foodGyroRuns: foodInfo.gyroRuns
                    },
                    cycles: {
                        yes: udCycles,
                        no: lrCycles,
                        food: foodInfo.cycles,
                        washroom: circleInfo.completedTurns === 1 ? 1 : 0,
                        help: tapInfo.count
                    },
                    swingThresholds: {
                        pitch: pitchSwing,
                        yaw: yawSwing,
                        foodTilt: Math.max(cfg.FOOD_TILT_SWING_MIN_DEG,
                            cfg.FOOD_TILT_SWING_RATIO * foodInfo.tiltRange),
                        foodGyroY: foodInfo.gyroRunThreshold
                    },
                    consistent: { yes: ud.consistent, no: lr.consistent, food: foodEvaluation.repeatOk },
                    rhythmOk: {
                        yes: ud.rhythmOk,
                        no: lr.rhythmOk,
                        food: foodEvaluation.pausesOk && foodEvaluation.rhythmOk
                    },
                    cycleSec: { yes: ud.cycleSec, no: lr.cycleSec, food: foodInfo.cycleSec },
                    confidence: {
                        food: foodConfidence.score,
                        factors: foodConfidence.factors
                    },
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
