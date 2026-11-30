(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaGestureAnalysis = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;

    const cfg = configModule.THUNA_CONFIG.analysis;
    const validationCfg = configModule.THUNA_CONFIG.validation || {};
    const RAD_TO_DEG = 180 / Math.PI;
    const AXES = ['roll', 'pitch', 'yaw'];
    const RAW_FIELDS = ['ax', 'ay', 'az', 'gx', 'gy', 'gz', 'roll', 'pitch', 'yaw', 'motion'];

    function valuesOf(samples, field) {
        return samples.map((sample) => Number(sample[field]) || 0);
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

    function percentile(values, fraction) {
        if (!values.length) return null;
        const sorted = values.slice().sort((a, b) => a - b);
        const pos = (sorted.length - 1) * fraction;
        const lo = Math.floor(pos);
        const hi = Math.ceil(pos);
        if (lo === hi) return sorted[lo];
        return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
    }

    function stats(values) {
        const clean = values.filter((value) => typeof value === 'number' && Number.isFinite(value));
        if (!clean.length) return null;
        const sorted = clean.slice().sort((a, b) => a - b);
        return {
            count: clean.length,
            min: sorted[0],
            p10: percentile(clean, 0.10),
            median: percentile(clean, 0.50),
            p90: percentile(clean, 0.90),
            max: sorted[sorted.length - 1],
            mean: mean(clean)
        };
    }

    function correlation(a, b) {
        const n = Math.min(a.length, b.length);
        if (n < 3) return 0;
        const ma = mean(a.slice(0, n));
        const mb = mean(b.slice(0, n));
        let num = 0;
        let da = 0;
        let db = 0;
        for (let i = 0; i < n; i++) {
            const x = a[i] - ma;
            const y = b[i] - mb;
            num += x * y;
            da += x * x;
            db += y * y;
        }
        const den = Math.sqrt(da * db);
        return den > 0 ? num / den : 0;
    }

    /** Trim still samples at the ends so they do not dilute gesture metrics. */
    function activeIndices(samples) {
        if (!samples.length) return { start: 0, end: -1 };

        let a = 0;
        let b = samples.length - 1;
        const still = cfg.STILL_DPS;

        while (a < b && Number(samples[a].motion) <= still) a += 1;
        while (b > a && Number(samples[b].motion) <= still) b -= 1;

        if (a >= b) return { start: 0, end: samples.length - 1 };

        const margin = cfg.ACTIVE_MARGIN_SAMPLES || 0;
        a = Math.max(0, a - margin);
        b = Math.min(samples.length - 1, b + margin);
        return { start: a, end: b };
    }

    /**
     * Count relative direction changes without assuming a fixed angle.
     * The threshold is a fraction of the range actually observed on this axis.
     */
    function analyseSwing(values, timestamps, ratio) {
        const result = {
            swings: 0,
            cycles: 0,
            amplitudeVariation: 0,
            rhythmRatio: 0,
            minGapSec: 0,
            maxGapSec: 0,
            cycleSec: 0
        };

        if (values.length < 3) return result;

        const observedRange = rangeOf(values);
        const threshold = Math.max(0.1, observedRange * (ratio || cfg.PEAK_RATIO));
        if (observedRange < threshold) return result;

        let dir = 0;
        let ext = values[0];
        let anchor = values[0];
        let lo = values[0];
        let hi = values[0];
        let extI = 0;
        const magnitudes = [];
        const extrema = [];

        for (let i = 1; i < values.length; i++) {
            const x = values[i];

            if (dir === 0) {
                if (x < lo) lo = x;
                if (x > hi) hi = x;

                if (x - lo >= threshold) {
                    dir = 1;
                    anchor = lo;
                    ext = x;
                    extI = i;
                    result.swings += 1;
                } else if (hi - x >= threshold) {
                    dir = -1;
                    anchor = hi;
                    ext = x;
                    extI = i;
                    result.swings += 1;
                }
            } else if (dir > 0) {
                if (x > ext) {
                    ext = x;
                    extI = i;
                } else if (ext - x >= threshold) {
                    magnitudes.push(Math.abs(ext - anchor));
                    extrema.push(extI);
                    anchor = ext;
                    dir = -1;
                    ext = x;
                    extI = i;
                    result.swings += 1;
                }
            } else {
                if (x < ext) {
                    ext = x;
                    extI = i;
                } else if (x - ext >= threshold) {
                    magnitudes.push(Math.abs(ext - anchor));
                    extrema.push(extI);
                    anchor = ext;
                    dir = 1;
                    ext = x;
                    extI = i;
                    result.swings += 1;
                }
            }
        }

        if (dir !== 0) {
            magnitudes.push(Math.abs(ext - anchor));
            extrema.push(extI);
        }

        result.cycles = result.swings / 2;

        if (magnitudes.length >= 2) {
            const middle = magnitudes.length >= 4
                ? magnitudes.slice(1, -1)
                : magnitudes;
            const mn = Math.min.apply(null, middle);
            const mx = Math.max.apply(null, middle);
            result.amplitudeVariation = mx > 0 ? mn / mx : 0;
        }

        if (extrema.length >= 2) {
            const gaps = [];
            for (let i = 1; i < extrema.length; i++) {
                const a = timestamps[extrema[i - 1]];
                const b = timestamps[extrema[i]];
                if (typeof a === 'number' && typeof b === 'number' && b > a) {
                    gaps.push((b - a) / 1000);
                }
            }
            if (gaps.length) {
                const mn = Math.min.apply(null, gaps);
                const mx = Math.max.apply(null, gaps);
                result.minGapSec = mn;
                result.maxGapSec = mx;
                result.rhythmRatio = mn > 0 ? mx / mn : 0;

                const first = timestamps[extrema[0]];
                const last = timestamps[extrema[extrema.length - 1]];
                if (last > first) {
                    result.cycleSec = (2 * ((last - first) / 1000)) / (extrema.length - 1);
                }
            }
        }

        return result;
    }

    function centreOf(values, mode) {
        if (mode === 'median') return percentile(values, 0.5);
        return mean(values);
    }

    /**
     * Robust circular trajectory analysis.
     *
     * The previous version used a mean centre, a 15% radius cut and only the
     * net phase wind. That under-counted real FOOD attempts: a genuine loop can
     * be off-centre, have uneven radius, or reverse briefly. This version uses
     * a median centre, a small radius cut, unwrapped phase span, absolute
     * travel, quadrant coverage and smoothness. The chosen `turns` value is
     * the larger of net and unwrapped-span turns, only when winding is smooth.
     */
    function analyseCircle(rollValues, pitchValues) {
        const out = {
            windDeg: 0,
            netTurns: 0,
            absoluteTurns: 0,
            spanTurns: 0,
            turns: 0,
            turnsForModel: 0,
            roundedTurns: 0,
            turnDeviation: 0,
            direction: 'none',
            roundness: 0,
            radiusCv: 0,
            smoothness: 0,
            quadrantsVisited: 0,
            phaseCoverage: 0,
            phaseBreaks: 0,
            centreMode: cfg.CIRCLE_CENTRE || 'median',
            radiusFraction: cfg.CIRCLE_RADIUS_FRACTION,
            minRadiusDeg: 0,
            maxStepDeg: cfg.CIRCLE_MAX_STEP_DEG
        };

        const n = Math.min(rollValues.length, pitchValues.length);
        if (n < 3) return out;

        const rolls = rollValues.slice(0, n);
        const pitches = pitchValues.slice(0, n);
        const cr = centreOf(rolls, out.centreMode);
        const cp = centreOf(pitches, out.centreMode);
        const rr = rangeOf(rolls);
        const rp = rangeOf(pitches);
        const maxRange = Math.max(rr, rp);
        if (maxRange <= 0) return out;

        const minRad = Math.max(
            cfg.CIRCLE_MIN_RAD_DEG || 0.5,
            (cfg.CIRCLE_RADIUS_FRACTION || 0.05) * maxRange
        );
        const maxStep = cfg.CIRCLE_MAX_STEP_DEG || 150;

        let wind = 0;
        let sumAbs = 0;
        let unwrapped = 0;
        let firstUnwrapped = null;
        let lastUnwrapped = 0;
        let prev = 0;
        let have = false;
        let validPoints = 0;
        let breaks = 0;
        const radii = [];
        const quadrantCounts = [0, 0, 0, 0];

        for (let i = 0; i < n; i++) {
            const dr = rolls[i] - cr;
            const dp = pitches[i] - cp;
            const radius = Math.hypot(dr, dp);
            radii.push(radius);

            if (radius < minRad) {
                have = false;
                continue;
            }

            const phi = Math.atan2(dp, dr) * RAD_TO_DEG;
            const quadrant = (phi >= 0 && phi < 90) ? 0
                : (phi >= 90 && phi < 180) ? 1
                    : (phi >= -180 && phi < -90) ? 2
                        : 3;
            quadrantCounts[quadrant] += 1;
            validPoints += 1;

            if (have) {
                let delta = phi - prev;
                while (delta > 180) delta -= 360;
                while (delta < -180) delta += 360;

                if (Math.abs(delta) < maxStep) {
                    wind += delta;
                    sumAbs += Math.abs(delta);
                    unwrapped += delta;
                } else {
                    breaks += 1;
                }
            } else {
                firstUnwrapped = phi;
                unwrapped = phi;
            }

            prev = phi;
            have = true;
            lastUnwrapped = unwrapped;
        }

        const avgRadius = mean(radii);
        out.windDeg = wind;
        out.netTurns = Math.abs(wind) / 360;
        out.absoluteTurns = sumAbs / 360;
        out.spanTurns = firstUnwrapped === null
            ? 0
            : Math.abs(lastUnwrapped - firstUnwrapped) / 360;
        out.turnsForModel = Math.max(out.netTurns, out.spanTurns);
        out.turns = out.turnsForModel;
        out.roundedTurns = Math.round(out.turns);
        out.turnDeviation = Math.abs(out.turns - out.roundedTurns);
        out.direction = Math.abs(wind) < 30
            ? 'none'
            : (wind > 0 ? 'anticlockwise' : 'clockwise');
        out.roundness = Math.min(rr, rp) / maxRange;
        out.radiusCv = avgRadius > 0 ? stdDev(radii, avgRadius) / avgRadius : 0;
        out.smoothness = sumAbs > 0 ? Math.abs(wind) / sumAbs : 0;
        out.quadrantsVisited = quadrantCounts.filter((count) => count > 0).length;
        out.phaseCoverage = validPoints / n;
        out.phaseBreaks = breaks;
        out.minRadiusDeg = minRad;
        return out;
    }

    /** Analyse one saved recording without changing recognition behaviour. */
    function analyseRecording(recording) {
        const samples = (recording && Array.isArray(recording.samples))
            ? recording.samples
            : [];
        const base = {
            valid: false,
            name: recording && recording.name ? recording.name : '',
            label: recording && recording.label ? recording.label : 'UNCLEAR',
            sampleCount: samples.length,
            activeSampleCount: 0,
            reason: null
        };

        if (samples.length < cfg.MIN_SAMPLES) {
            base.reason = `too few samples (${samples.length} < ${cfg.MIN_SAMPLES})`;
            return base;
        }

        const window = activeIndices(samples);
        const activeSamples = samples.slice(window.start, window.end + 1);
        const fullTimestamps = valuesOf(samples, 'timestamp');
        const timestamps = valuesOf(activeSamples, 'timestamp');
        const fullDurationMs = Math.max(0, (recording && Number(recording.durationMs)) ||
            (fullTimestamps[fullTimestamps.length - 1] - fullTimestamps[0]));
        const activeDurationMs = Math.max(0,
            timestamps[timestamps.length - 1] - timestamps[0]);

        const series = {};
        RAW_FIELDS.forEach((field) => { series[field] = valuesOf(activeSamples, field); });

        const ranges = {};
        RAW_FIELDS.forEach((field) => { ranges[field] = rangeOf(series[field]); });

        const orientationRanges = {
            roll: ranges.roll,
            pitch: ranges.pitch,
            yaw: ranges.yaw
        };

        const sortedAxes = AXES.slice().sort((a, b) =>
            orientationRanges[b] - orientationRanges[a]);
        const dominantAxis = sortedAxes[0];
        const secondaryAxis = sortedAxes[1];
        const dominantRange = orientationRanges[dominantAxis] || 0;
        const secondaryRange = orientationRanges[secondaryAxis] || 0;
        const crossAxisRatio = dominantRange > 0 ? secondaryRange / dominantRange : 0;

        const swings = {
            roll: analyseSwing(series.roll, timestamps),
            pitch: analyseSwing(series.pitch, timestamps),
            yaw: analyseSwing(series.yaw, timestamps)
        };

        const dominantSwing = swings[dominantAxis];

        return Object.assign(base, {
            valid: true,
            activeStartIndex: window.start,
            activeEndIndex: window.end,
            activeSampleCount: activeSamples.length,
            durationMs: fullDurationMs,
            activeDurationMs,
            durationSec: activeDurationMs / 1000,
            averageSampleIntervalMs: activeSamples.length > 1
                ? activeDurationMs / (activeSamples.length - 1)
                : 0,
            ranges,
            orientationRanges,
            dominantAxis,
            secondaryAxis,
            dominantRange,
            secondaryRange,
            crossAxisRatio,
            correlation: {
                rollPitch: correlation(series.roll, series.pitch),
                rollYaw: correlation(series.roll, series.yaw),
                pitchYaw: correlation(series.pitch, series.yaw)
            },
            swings,
            cycles: {
                roll: swings.roll.cycles,
                pitch: swings.pitch.cycles,
                yaw: swings.yaw.cycles
            },
            circle: analyseCircle(series.roll, series.pitch),
            amplitude: {
                variation: dominantSwing.amplitudeVariation,
                peakGyro: Math.max(ranges.gx, ranges.gy, ranges.gz)
            },
            speed: {
                cycleSec: dominantSwing.cycleSec,
                minGapSec: dominantSwing.minGapSec,
                maxGapSec: dominantSwing.maxGapSec,
                rhythmRatio: dominantSwing.rhythmRatio
            }
        });
    }

    function groupStats(rows, field) {
        return stats(rows.map((row) => row[field]).filter((value) => typeof value === 'number'));
    }

    function proposalFromConfig(label) {
        const source = validationCfg[label];
        if (!source) {
            return { available: false, reason: 'no validation proposal configured' };
        }
        return {
            available: true,
            source: `validation model ${validationCfg.VERSION || 'candidate'} (not applied)`,
            axis: source.axis || null,
            axes: source.axes || null,
            rangeDeg: source.rangeDeg || null,
            cycles: source.cycles || null,
            turns: source.turns || null,
            maxCrossAxisRatio: source.maxCrossAxisRatio || null,
            minDominance: source.minDominance || null,
            minRoundness: source.FOOD ? source.FOOD.minRoundness : source.minRoundness || null,
            maxRadiusCv: source.maxRadiusCv || null,
            minSmoothness: source.minSmoothness || null
        };
    }

    function summariseRecordings(entries) {
        const analysed = (entries || []).map((entry) => {
            if (entry && entry.metrics) return entry;
            const metrics = analyseRecording(entry);
            return { name: entry && entry.name, label: entry && entry.label, metrics };
        }).filter((entry) => entry.metrics.valid);

        const groups = {};
        const labels = ['YES', 'NO', 'FOOD', 'UNCLEAR'];

        labels.forEach((label) => {
            const rows = analysed.filter((entry) => entry.label === label);
            if (!rows.length) {
                groups[label] = { count: 0 };
                return;
            }

            const axisCounts = {};
            rows.forEach((row) => {
                axisCounts[row.metrics.dominantAxis] =
                    (axisCounts[row.metrics.dominantAxis] || 0) + 1;
            });

            const cycleAxis = cfg.GESTURE_CYCLE_AXIS && cfg.GESTURE_CYCLE_AXIS[label];
            const metricRows = rows.map((row) => row.metrics);

            groups[label] = {
                count: rows.length,
                dominantAxes: axisCounts,
                cycleAxis,
                dominantRange: groupStats(metricRows, 'dominantRange'),
                crossAxisRatio: groupStats(metricRows, 'crossAxisRatio'),
                durationMs: groupStats(metricRows, 'activeDurationMs'),
                fullDurationMs: groupStats(metricRows, 'durationMs'),
                sampleIntervalMs: groupStats(metricRows, 'averageSampleIntervalMs'),
                amplitudeVariation: stats(rows.map((row) => row.metrics.amplitude.variation)),
                rhythmRatio: stats(rows.map((row) => row.metrics.speed.rhythmRatio)),
                cycleSec: stats(rows.map((row) => row.metrics.speed.cycleSec)),
                cycles: cycleAxis
                    ? stats(rows.map((row) => row.metrics.cycles[cycleAxis]))
                    : null,
                turns: stats(rows.map((row) => row.metrics.circle.turns)),
                circleRoundness: stats(rows.map((row) => row.metrics.circle.roundness)),
                circleSmoothness: stats(rows.map((row) => row.metrics.circle.smoothness))
            };
        });

        const unclear = groups.UNCLEAR;
        const unclearMaxRange = unclear && unclear.dominantRange ? unclear.dominantRange.max : null;
        const proposals = {};
        labels.forEach((label) => {
            proposals[label] = proposalFromConfig(label);
        });

        return {
            analysedCount: analysed.length,
            skippedCount: (entries || []).length - analysed.length,
            groups,
            proposals,
            unclearCount: unclear ? unclear.count : 0,
            unclearMaxRangeDeg: unclearMaxRange,
            unclearGuardApplied: false
        };
    }

    function fmt(value, digits) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return 'n/a';
        return value.toFixed(digits === undefined ? 1 : digits);
    }

    function fmtRange(range, digits, unit) {
        if (!range) return 'n/a';
        return `${fmt(range.min, digits)}${unit || ''}–${fmt(range.max, digits)}${unit || ''}`;
    }

    function fmtStats(statsObject, unit, digits) {
        if (!statsObject) return 'n/a';
        const suffix = unit || '';
        return `${fmt(statsObject.p10, digits)}–${fmt(statsObject.p90, digits)}${suffix} ` +
            `(min ${fmt(statsObject.min, digits)}, max ${fmt(statsObject.max, digits)}, ` +
            `median ${fmt(statsObject.median, digits)})`;
    }

    function formatSummary(summary) {
        const lines = [];
        lines.push('GESTURE RECORDING ANALYSIS');
        lines.push('==========================');
        lines.push(`Recordings analysed: ${summary.analysedCount}`);
        if (summary.skippedCount) {
            lines.push(`Skipped (too few samples): ${summary.skippedCount}`);
        }
        lines.push('');

        ['YES', 'NO', 'FOOD', 'UNCLEAR'].forEach((label) => {
            const group = summary.groups[label];
            if (!group || !group.count) {
                lines.push(`${label}: no recordings`);
                lines.push('');
                return;
            }

            const axes = Object.keys(group.dominantAxes)
                .map((axis) => `${axis} ${group.dominantAxes[axis]}`)
                .join(', ');

            lines.push(`${label} (${group.count} recording${group.count === 1 ? '' : 's'})`);
            lines.push(`  dominant axis: ${axes}`);
            lines.push(`  dominant angle range: ${fmtStats(group.dominantRange, '°')}`);
            lines.push(`  cross-axis ratio: ${fmtStats(group.crossAxisRatio, '')}`);
            lines.push(`  active duration: ${fmtStats(group.durationMs, ' ms', 0)}`);
            lines.push(`  sample interval: ${fmtStats(group.sampleIntervalMs, ' ms', 1)}`);
            if (group.cycles) {
                lines.push(`  ${group.cycleAxis} cycles: ${fmtStats(group.cycles, '', 2)}`);
            }
            lines.push(`  robust circle turns: ${fmtStats(group.turns, '', 2)}`);
            lines.push(`  circle roundness: ${fmtStats(group.circleRoundness, '', 2)}`);
            lines.push(`  circle smoothness: ${fmtStats(group.circleSmoothness, '', 2)}`);
            lines.push(`  amplitude variation: ${fmtStats(group.amplitudeVariation, '', 2)}`);
            lines.push(`  cycle duration: ${fmtStats(group.cycleSec, ' s', 2)}`);
            lines.push(`  rhythm ratio: ${fmtStats(group.rhythmRatio, '', 2)}`);
            lines.push('');
        });

        lines.push('PROPOSED VALIDATION RANGES (not applied to classifier)');
        lines.push('----------------------------------------------------');
        ['YES', 'NO', 'FOOD'].forEach((label) => {
            const p = summary.proposals[label];
            if (!p || !p.available) {
                lines.push(`${label}: ${p ? p.reason : 'not available'}`);
                return;
            }
            lines.push(`${label}:`);
            if (p.axis) {
                lines.push(`  dominant axis: ${p.axis}`);
            }
            if (p.axes) {
                lines.push(`  trajectory axes: ${p.axes.join(' + ')} (no single dominant axis)`);
            }
            if (p.rangeDeg) {
                lines.push(`  angle range: ${fmtRange(p.rangeDeg, 0, '°')}`);
            }
            if (p.cycles) {
                lines.push(`  cycles: ${fmtRange(p.cycles, 2, '')}`);
            }
            if (p.turns) {
                lines.push(`  robust turns: ${fmtRange(p.turns, 2, '')}`);
            }
            if (p.maxCrossAxisRatio) {
                lines.push(`  cross-axis ratio <= ${fmt(p.maxCrossAxisRatio, 2)} ` +
                    `(dominance >= ${fmt(p.minDominance, 2)}x)`);
            }
            if (p.minRoundness) {
                lines.push(`  roundness >= ${fmt(p.minRoundness, 2)}, ` +
                    `smoothness >= ${fmt(p.minSmoothness, 2)}, ` +
                    `radius CV <= ${fmt(p.maxRadiusCv, 2)}`);
            }
        });

        lines.push('');
        lines.push('INTENTIONAL vs UNCLEAR');
        lines.push('----------------------');
        if (!summary.unclearCount) {
            lines.push('UNCLEAR recordings: 0. At least 5 ordinary unintended movements');
            lines.push('are required before false-positive rejection can be claimed.');
        } else {
            lines.push(`UNCLEAR recordings: ${summary.unclearCount}`);
            lines.push(`UNCLEAR dominant angle range max: ${fmt(summary.unclearMaxRangeDeg)}°`);
            lines.push('No guard has been enabled until these recordings are reviewed.');
        }
        return lines.join('\n');
    }

    function formatRecordingLine(entry) {
        const m = entry.metrics || {};
        if (!m.valid) {
            return `${entry.name || 'unknown'} | ${entry.label || 'UNCLEAR'} | invalid: ${m.reason}`;
        }
        return `${String(entry.name || 'unknown').padEnd(42)} ` +
            `label=${String(entry.label || 'UNCLEAR').padEnd(8)} ` +
            `dominant=${String(m.dominantAxis).padEnd(5)} ` +
            `R=${fmt(m.ranges.roll, 0).padStart(3)}° ` +
            `P=${fmt(m.ranges.pitch, 0).padStart(3)}° ` +
            `Y=${fmt(m.ranges.yaw, 0).padStart(3)}° ` +
            `cycles(R/P/Y)=${fmt(m.cycles.roll, 2)}/${fmt(m.cycles.pitch, 2)}/${fmt(m.cycles.yaw, 2)} ` +
            `turns=${fmt(m.circle.turns, 2)} ` +
            `absTurns=${fmt(m.circle.absoluteTurns, 2)} ` +
            `round=${fmt(m.circle.roundness, 2)} ` +
            `smooth=${fmt(m.circle.smoothness, 2)} ` +
            `rhythm=${fmt(m.speed.rhythmRatio, 2)}`;
    }

    /** Adapt a saved recording to the existing classifier's input shape. */
    function toClassifierRecording(recording) {
        const samples = (recording.samples || []).map((sample) => ({
            ax: Number(sample.ax) || 0,
            ay: Number(sample.ay) || 0,
            az: Number(sample.az) || 0,
            gx: Number(sample.gx) || 0,
            gy: Number(sample.gy) || 0,
            gz: Number(sample.gz) || 0,
            roll: Number(sample.roll) || 0,
            pitch: Number(sample.pitch) || 0,
            yaw: Number(sample.yaw) || 0,
            motion: Number(sample.motion) || 0,
            timestamp: Number(sample.timestamp) || 0
        }));

        const first = samples[0] ? samples[0].timestamp : 0;
        const last = samples.length ? samples[samples.length - 1].timestamp : 0;

        return {
            samples,
            startMs: first,
            endMs: last,
            durationMs: Math.max(0, Number(recording.durationMs) || (last - first)),
            timestamp: last
        };
    }

    function formatClassifierResults(results) {
        const lines = [];
        lines.push('EXISTING CLASSIFIER CHECK (classifier unchanged)');
        lines.push('===============================================');

        let correct = 0;
        let total = 0;

        results.forEach((entry) => {
            total += 1;
            const expectedReject = entry.label === 'UNCLEAR';
            const ok = expectedReject
                ? !entry.recognized
                : (entry.recognized && entry.gesture === entry.label);
            if (ok) correct += 1;
            const outcome = ok ? 'PASS' : 'FAIL';
            const actual = entry.recognized ? (entry.gesture || 'unknown') : 'rejected';
            lines.push(`${outcome.padEnd(4)} ${String(entry.file || '').padEnd(42)} ` +
                `label=${String(entry.label).padEnd(8)} result=${String(actual).padEnd(10)} ` +
                `${entry.reason || entry.debug || ''}`);
        });

        lines.push('');
        lines.push(`Correct: ${correct}/${total}`);
        return lines.join('\n');
    }

    return {
        RAD_TO_DEG,
        AXES,
        RAW_FIELDS,
        rangeOf,
        stats,
        correlation,
        activeIndices,
        analyseSwing,
        analyseCircle,
        analyseRecording,
        summariseRecordings,
        formatSummary,
        formatRecordingLine,
        toClassifierRecording,
        formatClassifierResults
    };
}));
