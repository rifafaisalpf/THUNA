(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaGestureCharts = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    function esc(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function fmt(value, digits) {
        return (typeof value === 'number' && Number.isFinite(value))
            ? value.toFixed(digits === undefined ? 1 : digits)
            : 'n/a';
    }

    /**
     * Render a compact SVG line chart.
     * options:
     *   series: [{ name, color, values: number[], width, opacity }]
     *   width, height
     *   title
     *   xValues: optional numeric x per sample (e.g. elapsedMs)
     *   xUnit: 'ms' | 'index' | 'pct'
     *   pad: { l, r, t, b }
     */
    function lineChart(options) {
        const o = options || {};
        const series = (o.series || []).filter((s) =>
            s && Array.isArray(s.values) && s.values.length);
        const W = o.width || 520;
        const H = o.height || 150;
        const pad = { l: 44, r: 12, t: 18, b: 26 };
        if (o.pad) {
            Object.keys(o.pad).forEach((k) => { pad[k] = o.pad[k]; });
        }

        if (!series.length) {
            return '<div class="gc-empty">No samples to plot.</div>';
        }

        let lo = Infinity;
        let hi = -Infinity;
        let maxLen = 0;
        series.forEach((s) => {
            if (s.values.length > maxLen) maxLen = s.values.length;
            for (let i = 0; i < s.values.length; i += 1) {
                const v = s.values[i];
                if (typeof v === 'number' && Number.isFinite(v)) {
                    if (v < lo) lo = v;
                    if (v > hi) hi = v;
                }
            }
        });
        if (!Number.isFinite(lo) || !Number.isFinite(hi)) { lo = -1; hi = 1; }
        if (lo === hi) { lo -= 1; hi += 1; }
        const originalSpan = hi - lo;
        lo -= originalSpan * 0.08;
        hi += originalSpan * 0.08;

        // xValues may be a single array (shared x axis) or an array of arrays
        // (one x axis per series, for comparing recordings of different lengths).
        const xValuesIsNested = Array.isArray(o.xValues) &&
            Array.isArray(o.xValues[0]);
        const xValues = (!xValuesIsNested && Array.isArray(o.xValues) && o.xValues.length)
            ? o.xValues
            : null;
        const seriesXValues = xValuesIsNested ? o.xValues : null;

        let x0 = Infinity;
        let x1 = -Infinity;
        if (xValues) {
            x0 = Number(xValues[0]);
            x1 = Number(xValues[xValues.length - 1]);
        } else if (seriesXValues) {
            seriesXValues.forEach((values) => {
                if (!Array.isArray(values) || !values.length) return;
                const first = Number(values[0]);
                const last = Number(values[values.length - 1]);
                if (Number.isFinite(first) && first < x0) x0 = first;
                if (Number.isFinite(last) && last > x1) x1 = last;
            });
        }
        if (!Number.isFinite(x0)) x0 = 0;
        if (!Number.isFinite(x1) || x1 <= x0) {
            x1 = x0 + Math.max(1, maxLen - 1);
        }
        const xUnit = o.xUnit || ((xValues || seriesXValues) ? 'ms' : 'index');

        const mapX = (v) => pad.l + ((v - x0) / (x1 - x0)) * (W - pad.l - pad.r);
        const mapY = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);

        let g = '<svg class="gc-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W +
            '" height="' + H + '" role="img" aria-label="' + esc(o.title || 'sensor chart') + '">';
        g += '<rect width="' + W + '" height="' + H + '" fill="#fbfdff" stroke="#cbd5e1"/>';

        const ticks = 4;
        for (let i = 0; i <= ticks; i += 1) {
            const yy = pad.t + (i / ticks) * (H - pad.t - pad.b);
            const val = hi - ((hi - lo) * i / ticks);
            g += '<line x1="' + pad.l + '" y1="' + yy.toFixed(1) + '" x2="' + (W - pad.r) +
                '" y2="' + yy.toFixed(1) + '" stroke="#eef2f6"/>';
            g += '<text x="' + (pad.l - 6) + '" y="' + (yy + 3).toFixed(1) +
                '" text-anchor="end" font-size="9" fill="#64748b">' +
                fmt(val, Math.abs(val) >= 10 ? 0 : 1) + '</text>';
        }
        for (let i = 0; i <= ticks; i += 1) {
            const xx = pad.l + (i / ticks) * (W - pad.l - pad.r);
            const xv = x0 + (x1 - x0) * i / ticks;
            let label;
            if (xUnit === 'ms') label = (xv / 1000).toFixed(1) + 's';
            else if (xUnit === 'pct') label = Math.round(xv * 100) + '%';
            else label = String(Math.round(xv));
            g += '<line x1="' + xx.toFixed(1) + '" y1="' + pad.t + '" x2="' + xx.toFixed(1) +
                '" y2="' + (H - pad.b) + '" stroke="#f4f7fa"/>';
            g += '<text x="' + xx.toFixed(1) + '" y="' + (H - pad.b + 13) +
                '" text-anchor="middle" font-size="9" fill="#64748b">' + esc(label) + '</text>';
        }

        series.forEach((s, seriesIndex) => {
            let d = '';
            const ownXValues = seriesXValues && Array.isArray(seriesXValues[seriesIndex])
                ? seriesXValues[seriesIndex]
                : null;
            for (let k = 0; k < s.values.length; k += 1) {
                const val = s.values[k];
                if (typeof val !== 'number' || !Number.isFinite(val)) continue;
                let xv = k;
                if (ownXValues && k < ownXValues.length) xv = Number(ownXValues[k]);
                else if (xValues && k < xValues.length) xv = Number(xValues[k]);
                if (!Number.isFinite(xv)) xv = k;
                d += (d ? 'L' : 'M') + mapX(xv).toFixed(1) + ' ' + mapY(val).toFixed(1) + ' ';
            }
            if (d) {
                g += '<path d="' + d.trim() + '" fill="none" stroke="' + (s.color || '#2563eb') +
                    '" stroke-width="' + (s.width || 1.5) + '" opacity="' +
                    (s.opacity === undefined ? 1 : s.opacity) + '"/>';
            }
        });

        if (o.title) {
            g += '<text x="' + pad.l + '" y="' + (pad.t - 5) +
                '" font-size="10" font-weight="700" fill="#0f172a">' + esc(o.title) + '</text>';
        }
        if (o.xAxisLabel) {
            g += '<text x="' + ((pad.l + W - pad.r) / 2).toFixed(1) + '" y="' + (H - 4) +
                '" text-anchor="middle" font-size="9" fill="#64748b">' +
                esc(o.xAxisLabel) + '</text>';
        }
        if (o.yAxisLabel) {
            g += '<text transform="translate(11 ' + ((pad.t + H - pad.b) / 2).toFixed(1) +
                ') rotate(-90)" text-anchor="middle" font-size="9" fill="#64748b">' +
                esc(o.yAxisLabel) + '</text>';
        }

        const lx = W - pad.r - 2;
        let ly = pad.t + 2;
        series.forEach((s) => {
            g += '<line x1="' + (lx - 30) + '" y1="' + ly + '" x2="' + (lx - 18) + '" y2="' + ly +
                '" stroke="' + (s.color || '#2563eb') + '" stroke-width="2.5"/>';
            g += '<text x="' + (lx - 15) + '" y="' + (ly + 3) +
                '" font-size="9" fill="#334155">' + esc(s.name || '') + '</text>';
            ly += 11;
        });

        g += '</svg>';
        return g;
    }

    return { esc: esc, fmt: fmt, lineChart: lineChart };
}));
