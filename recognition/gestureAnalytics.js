(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./gestureCharts'));
    } else {
        root.thunaGestureAnalytics = factory(root.thunaGestureCharts);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (chartsModule) {
    'use strict';

    // Visualisation/analytics helpers only. This module reads stored sensor
    // samples; it never feeds them back into recognition, training or tuning.
    const AXES = [
        { key: 'ax', label: 'Accelerometer X (Ax)', short: 'Ax', unit: 'g', color: '#0284c7' },
        { key: 'ay', label: 'Accelerometer Y (Ay)', short: 'Ay', unit: 'g', color: '#0d9488' },
        { key: 'az', label: 'Accelerometer Z (Az)', short: 'Az', unit: 'g', color: '#4f46e5' },
        { key: 'gx', label: 'Gyroscope X (Gx)', short: 'Gx', unit: '°/s', color: '#d97706' },
        { key: 'gy', label: 'Gyroscope Y (Gy)', short: 'Gy', unit: '°/s', color: '#7c3aed' },
        { key: 'gz', label: 'Gyroscope Z (Gz)', short: 'Gz', unit: '°/s', color: '#db2777' }
    ];

    const SERIES_COLORS = [
        '#14532d', '#0284c7', '#d97706', '#7c3aed', '#db2777',
        '#0d9488', '#4f46e5', '#b45309', '#2563eb', '#c026d3',
        '#0f766e', '#6d28d9'
    ];

    function esc(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function finite(value) {
        const number = Number(value);
        return Number.isFinite(number) ? number : null;
    }

    function formatNumber(value, digits) {
        if (value === null || value === undefined) return 'n/a';
        const number = Number(value);
        if (!Number.isFinite(number)) return 'n/a';
        return number.toFixed(digits === undefined ? 3 : digits);
    }

    function formatDuration(ms) {
        const value = finite(ms);
        if (value === null || value <= 0) return '0 ms';
        if (value < 1000) return `${Math.round(value)} ms`;
        return `${(value / 1000).toFixed(2)} s`;
    }

    function formatDateTime(value) {
        if (!value) return 'Unknown';
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return esc(value);
        return date.toLocaleString();
    }

    function recordingLabel(recording) {
        return String((recording && recording.label) || 'UNCLEAR').trim().toUpperCase();
    }

    function recordingName(recording) {
        if (!recording) return 'recording';
        return String(recording.name || recording.file || recording.filename ||
            (recording.startedAt ? new Date(recording.startedAt).toISOString() : 'recording'));
    }

    function recordingSeriesName(recording, index) {
        const name = recordingName(recording);
        const short = name.length > 14 ? `${name.slice(0, 11)}...` : name;
        return `${recordingLabel(recording)} · ${short || `#${index + 1}`}`;
    }

    function seriesColor(index) {
        if (index < SERIES_COLORS.length) return SERIES_COLORS[index];
        // Distinguishable generated colour for long comparison sessions.
        const hue = (index * 47) % 360;
        return `hsl(${hue} 68% 38%)`;
    }

    function samplesOf(recording) {
        return recording && Array.isArray(recording.samples) ? recording.samples : [];
    }

    /**
     * Compute descriptive statistics from the stored samples only.
     * Returns null when there is no sample data; unsupported/missing axis
     * readings are reported as null rather than invented or zero-filled.
     */
    function computeStats(recording) {
        const samples = samplesOf(recording);
        if (!samples.length) return null;

        const axes = {};
        AXES.forEach((axis) => {
            const values = [];
            samples.forEach((sample) => {
                const value = finite(sample && sample[axis.key]);
                if (value !== null) values.push(value);
            });

            if (!values.length) {
                axes[axis.key] = {
                    min: null, max: null, average: null, peakAbsolute: null, count: 0
                };
                return;
            }

            let min = Infinity;
            let max = -Infinity;
            let sum = 0;
            let peakAbsolute = 0;
            values.forEach((value) => {
                if (value < min) min = value;
                if (value > max) max = value;
                sum += value;
                const absolute = Math.abs(value);
                if (absolute > peakAbsolute) peakAbsolute = absolute;
            });

            axes[axis.key] = {
                min,
                max,
                average: sum / values.length,
                peakAbsolute,
                count: values.length
            };
        });

        let firstTimestamp = null;
        let lastTimestamp = null;
        samples.forEach((sample) => {
            const timestamp = finite(sample && sample.timestamp);
            if (timestamp === null) return;
            if (firstTimestamp === null || timestamp < firstTimestamp) firstTimestamp = timestamp;
            if (lastTimestamp === null || timestamp > lastTimestamp) lastTimestamp = timestamp;
        });
        const measuredDuration = firstTimestamp !== null && lastTimestamp !== null
            ? Math.max(0, lastTimestamp - firstTimestamp)
            : Math.max(0, finite(recording && recording.durationMs) || 0);

        return {
            label: recordingLabel(recording),
            name: recordingName(recording),
            startedAt: (recording && recording.startedAt) || null,
            sampleCount: samples.length,
            durationMs: measuredDuration,
            axes
        };
    }

    function renderStats(recordings, options) {
        const list = Array.isArray(recordings) ? recordings.filter((recording) => computeStats(recording)) : [];
        if (!list.length) {
            return '<div class="gc-empty">No recorded sensor readings are available.</div>';
        }

        const opts = options || {};
        const showHeading = list.length > 1 || opts.showHeading === true;
        const groups = list.map((recording, index) => {
            const stats = computeStats(recording);
            const cells = [
                `<div class="gr-stat"><span>Gesture</span><strong>${esc(stats.label)}</strong></div>`,
                `<div class="gr-stat"><span>Recording</span><strong>${esc(stats.name)}</strong></div>`,
                `<div class="gr-stat"><span>Recorded</span><strong>${formatDateTime(stats.startedAt)}</strong></div>`,
                `<div class="gr-stat"><span>Total samples</span><strong>${stats.sampleCount}</strong></div>`,
                `<div class="gr-stat"><span>Duration</span><strong>${formatDuration(stats.durationMs)}</strong></div>`
            ];

            AXES.forEach((axis) => {
                const stat = stats.axes[axis.key];
                cells.push(
                    `<div class="gr-stat gr-stat-axis">` +
                    `<span>${esc(axis.label)} (${esc(axis.unit)})</span>` +
                    `<strong>min ${formatNumber(stat.min)} · max ${formatNumber(stat.max)}<br>` +
                    `avg ${formatNumber(stat.average)} · peak |v| ${formatNumber(stat.peakAbsolute)}</strong>` +
                    `</div>`
                );
            });

            return `<section class="gc-stats-group">` +
                (showHeading ? `<h4 class="gc-stats-title">${index + 1}. ${esc(stats.label)} · ${esc(stats.name)}</h4>` : '') +
                `<div class="gr-stats">${cells.join('')}</div>` +
                `</section>`;
        });

        return groups.join('');
    }

    function xValuesFor(recording) {
        const samples = samplesOf(recording);
        const elapsed = [];
        let hasElapsed = false;
        let firstTimestamp = null;

        samples.forEach((sample, index) => {
            let value = finite(sample && sample.elapsedMs);
            if (value === null) {
                const timestamp = finite(sample && sample.timestamp);
                if (timestamp !== null) {
                    if (firstTimestamp === null) firstTimestamp = timestamp;
                    value = timestamp - firstTimestamp;
                } else {
                    value = index;
                }
            } else {
                hasElapsed = true;
            }
            elapsed.push(value);
        });

        // If any recording lacks an explicit elapsed time but has timestamps,
        // the generated values are still elapsed milliseconds; otherwise the
        // chart falls back to sample index.
        return { values: elapsed, useTime: hasElapsed || firstTimestamp !== null };
    }

    function renderCharts(recordings, options) {
        const list = Array.isArray(recordings)
            ? recordings.filter((recording) => samplesOf(recording).length)
            : [];
        if (!list.length) {
            return '<div class="gc-empty">No recorded sensor readings are available.</div>';
        }
        if (!chartsModule || typeof chartsModule.lineChart !== 'function') {
            return '<div class="gc-empty">Chart library is unavailable.</div>';
        }

        const opts = options || {};
        const xSeries = list.map(xValuesFor);
        const useTime = xSeries.every((entry) => entry.useTime);
        const mode = opts.mode || (list.length > 1 ? 'compare' : 'single');

        const cards = AXES.map((axis) => {
            const series = list.map((recording, index) => {
                const samples = samplesOf(recording);
                const values = samples.map((sample) => finite(sample && sample[axis.key]));
                const name = mode === 'compare' || list.length > 1
                    ? recordingSeriesName(recording, index)
                    : recordingLabel(recording);
                return {
                    name,
                    color: seriesColor(index),
                    values,
                    width: list.length > 4 ? 1.3 : 1.8
                };
            });

            const chart = chartsModule.lineChart({
                title: `${axis.label} vs ${useTime ? 'time' : 'sample index'}`,
                series,
                xValues: xSeries.map((entry) => entry.values),
                xUnit: useTime ? 'ms' : 'index',
                xAxisLabel: useTime ? 'Elapsed time (s)' : 'Sample index',
                yAxisLabel: `${axis.label} (${axis.unit})`,
                width: 680,
                height: 200,
                pad: { l: 58, r: 116, t: 26, b: 42 }
            });

            const axisNote = useTime
                ? `X: elapsed time (s) · Y: ${esc(axis.label)} (${esc(axis.unit)})`
                : `X: sample index · Y: ${esc(axis.label)} (${esc(axis.unit)})`;

            return `<article class="gc-chart-card">` +
                `<div class="gc-chart-heading">${esc(axis.label)}</div>` +
                chart +
                `<p class="gc-chart-caption">${axisNote}. ` +
                `Legend shows ${mode === 'compare' ? 'each selected recording' : 'the selected recording'}.</p>` +
                `</article>`;
        });

        return `<div class="gc-chart-grid">${cards.join('')}</div>`;
    }

    return {
        AXES,
        computeStats,
        renderStats,
        renderCharts,
        formatDuration,
        formatDateTime,
        recordingLabel
    };
}));
