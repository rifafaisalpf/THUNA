(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaExperimentalPlaneComparison = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const circleModule = (typeof module === 'object' && module.exports)
        ? require('./circleAnalysis')
        : root.thunaCircleAnalysis;

    const MOVEMENT_TYPES = [
        { id: 'wrist_cone', label: 'Wrist cone circles' },
        { id: 'horizontal', label: 'Horizontal circles' },
        { id: 'vertical_plane', label: 'Vertical-plane circles' },
        { id: 'still_baseline', label: 'Still-hand baseline' }
    ];

    const MOVEMENT_TYPE_IDS = MOVEMENT_TYPES.map(function (m) { return m.id; });

    function toNum(v, fb) {
        if (v === undefined || v === null || v === '') return (fb === undefined ? 0 : fb);
        var n = Number(v);
        return Number.isFinite(n) ? n : (fb === undefined ? 0 : fb);
    }

    function mean(vals) {
        if (!vals.length) return 0;
        var s = 0;
        for (var i = 0; i < vals.length; i++) s += vals[i];
        return s / vals.length;
    }

    function median(vals) {
        if (!vals.length) return 0;
        var a = vals.slice().sort(function (x, y) { return x - y; });
        var p = (a.length - 1) / 2;
        var lo = Math.floor(p), hi = Math.ceil(p);
        return lo === hi ? a[lo] : a[lo] + (a[hi] - a[lo]) * (p - lo);
    }

    function percentile(vals, frac) {
        if (!vals.length) return null;
        var a = vals.slice().sort(function (x, y) { return x - y; });
        var pos = (a.length - 1) * frac;
        var lo = Math.floor(pos), hi = Math.ceil(pos);
        if (lo === hi) return a[lo];
        return a[lo] + (a[hi] - a[lo]) * (pos - lo);
    }

    function stdDev(vals, avg) {
        if (vals.length < 2) return 0;
        var m = typeof avg === 'number' ? avg : mean(vals);
        var s = 0;
        for (var i = 0; i < vals.length; i++) { var d = vals[i] - m; s += d * d; }
        return Math.sqrt(s / vals.length);
    }

    function rangeOf(vals) {
        if (!vals.length) return 0;
        var lo = vals[0], hi = vals[0];
        for (var i = 1; i < vals.length; i++) {
            if (vals[i] < lo) lo = vals[i];
            if (vals[i] > hi) hi = vals[i];
        }
        return hi - lo;
    }

    function medianFilter(vals, w) {
        return vals.map(function (_, i) {
            var a = Math.max(0, i - w), b = Math.min(vals.length - 1, i + w);
            var win = vals.slice(a, b + 1).sort(function (x, y) { return x - y; });
            return win[(win.length - 1) >> 1];
        });
    }

    function pca2d(xs, ys) {
        var n = Math.min(xs.length, ys.length);
        if (n < 3) {
            return { elongation: 0, lambda1: 0, lambda2: 0, angleDeg: 0, cx: 0, cy: 0 };
        }
        var cx = mean(xs), cy = mean(ys);
        var sxx = 0, syy = 0, sxy = 0;
        for (var i = 0; i < n; i++) {
            var x = xs[i] - cx, y = ys[i] - cy;
            sxx += x * x; syy += y * y; sxy += x * y;
        }
        sxx /= n; syy /= n; sxy /= n;
        var tr = sxx + syy;
        var det = sxx * syy - sxy * sxy;
        var disc = Math.sqrt(Math.max(0, tr * tr / 4 - det));
        var l1 = tr / 2 + disc, l2 = Math.max(0, tr / 2 - disc);
        var elong = l1 > 0 ? Math.sqrt(l2 / l1) : 0;
        var angleDeg = 0;
        if (Math.abs(sxy) > 1e-12 || Math.abs(l1 - sxx) > 1e-12) {
            angleDeg = Math.atan2(l1 - sxx, sxy) * 180 / Math.PI;
        } else {
            angleDeg = 0;
        }
        return { elongation: elong, lambda1: l1, lambda2: l2, angleDeg: angleDeg, cx: cx, cy: cy };
    }

    function phaseWinding(xs, ys, smoothW) {
        var n = Math.min(xs.length, ys.length);
        var out = {
            netTurns: 0, absTurns: 0, flips: 0, maxRunTurns: 0,
            smoothness: 0, finalCumDeg: 0
        };
        if (n < 3) return out;
        var cx = mean(xs), cy = mean(ys);
        var raw = [];
        for (var i = 0; i < n; i++) raw.push(Math.atan2(ys[i] - cy, xs[i] - cx));
        var sm = medianFilter(raw, (typeof smoothW === 'number' ? smoothW : 2));
        var net = 0, abs = 0, prev = sm[0], flips = 0, lastSign = 0;
        var run = 0, maxRun = 0;
        for (var j = 1; j < sm.length; j++) {
            var d = sm[j] - prev;
            while (d > Math.PI) d -= 2 * Math.PI;
            while (d < -Math.PI) d += 2 * Math.PI;
            net += d; abs += Math.abs(d);
            prev = sm[j];
            var sgn = Math.abs(d) < 0.02 ? 0 : Math.sign(d);
            if (sgn) {
                if (lastSign && sgn !== lastSign) flips++;
                lastSign = sgn;
            }
            if (Math.abs(d) > 0.005) {
                run += d;
            }
            if (Math.abs(run) > Math.abs(maxRun)) maxRun = run;
        }
        out.netTurns = net / (2 * Math.PI);
        out.absTurns = abs / (2 * Math.PI);
        out.flips = flips;
        out.maxRunTurns = maxRun / (2 * Math.PI);
        out.smoothness = abs > 0 ? Math.abs(net) / abs : 0;
        out.finalCumDeg = (net * 180 / Math.PI);
        return out;
    }

    function phaseBins(xs, ys, binsCount) {
        var n = Math.min(xs.length, ys.length);
        var bins = new Array(binsCount || 12).fill(0);
        if (n < 2) return { bins: bins, entropy: 0, occupied: 0 };
        var cx = mean(xs), cy = mean(ys);
        var bCount = bins.length;
        for (var i = 0; i < n; i++) {
            var r = Math.hypot(xs[i] - cx, ys[i] - cy);
            if (r < 1e-9) continue;
            var phi = Math.atan2(ys[i] - cy, xs[i] - cx) + Math.PI; // 0..2pi
            var bi = Math.min(bCount - 1, Math.floor(phi / (2 * Math.PI) * bCount));
            bins[bi]++;
        }
        var total = bins.reduce(function (a, c) { return a + c; }, 0);
        var H = 0, occupied = 0;
        for (var k = 0; k < bins.length; k++) {
            if (bins[k] > 0) {
                occupied++;
                var p = bins[k] / (total || 1);
                H -= p * Math.log(p);
            }
        }
        var entropy = total > 0 && bCount > 1 ? H / Math.log(bCount) : 0;
        return { bins: bins, entropy: entropy, occupied: occupied };
    }

    function qualityReport(samples) {
        var s = Array.isArray(samples) ? samples : [];
        var rep = {
            sampleCount: s.length,
            durationMs: 0,
            dtMedianMs: null,
            dtP95Ms: null,
            dtMaxMs: null,
            gapsGt100ms: 0,
            gapsGt250ms: 0,
            gapsGt500ms: 0,
            largestGapsMs: [],
            motionRange: 0,
            rollRange: 0,
            pitchRange: 0,
            yawRange: 0,
            gyroMagRange: 0,
            notes: []
        };
        if (s.length < 2) {
            if (s.length === 1) rep.notes.push('Only 1 sample; cannot compute timing gaps.');
            else rep.notes.push('No samples.');
            return rep;
        }
        var t = s.map(function (x) { return toNum(x.timestamp, NaN); });
        var dt = [];
        for (var i = 1; i < t.length; i++) {
            var d = t[i] - t[i - 1];
            if (Number.isFinite(d) && d >= 0) dt.push(d);
        }
        if (!dt.length) {
            rep.notes.push('No valid timestamp differences.');
            return rep;
        }
        var sortedDt = dt.slice().sort(function (a, b) { return a - b; });
        rep.dtMedianMs = sortedDt[Math.floor((sortedDt.length - 1) / 2)];
        rep.dtP95Ms = percentile(dt, 0.95);
        rep.dtMaxMs = sortedDt[sortedDt.length - 1];
        var gapList = dt.slice().sort(function (a, b) { return b - a; });
        rep.largestGapsMs = gapList.slice(0, 5);
        for (var g = 0; g < dt.length; g++) {
            if (dt[g] > 100) rep.gapsGt100ms++;
            if (dt[g] > 250) rep.gapsGt250ms++;
            if (dt[g] > 500) rep.gapsGt500ms++;
        }
        rep.durationMs = (t[t.length - 1] - t[0]);
        if (!Number.isFinite(rep.durationMs) || rep.durationMs < 0) rep.durationMs = 0;
        rep.motionRange = rangeOf(s.map(function (x) { return toNum(x.motion, 0); }));
        rep.rollRange = rangeOf(s.map(function (x) { return toNum(x.roll, 0); }));
        rep.pitchRange = rangeOf(s.map(function (x) { return toNum(x.pitch, 0); }));
        rep.yawRange = rangeOf(s.map(function (x) { return toNum(x.yaw, 0); }));
        var gyroMag = s.map(function (x) {
            var gx = toNum(x.gx, 0), gy = toNum(x.gy, 0), gz = toNum(x.gz, 0);
            return Math.sqrt(gx * gx + gy * gy + gz * gz);
        });
        rep.gyroMagRange = rangeOf(gyroMag);
        if (rep.dtMaxMs > 500) rep.notes.push('Large timestamp gap(s) detected (>500 ms); gesture timing may be distorted.');
        else if (rep.dtMaxMs > 250) rep.notes.push('Some gaps >250 ms detected.');
        if (rep.dtMedianMs && rep.dtMedianMs > 70) rep.notes.push('Median sample interval is higher than expected (~50 ms).');
        if (rep.sampleCount < 20) rep.notes.push('Very few samples; results may be unreliable.');
        return rep;
    }

    function analysePlane(xs, ys, xName, yName) {
        var pca = pca2d(xs, ys);
        var wind = phaseWinding(xs, ys, 2);
        var bins = phaseBins(xs, ys, 12);
        return {
            plane: xName + '/' + yName,
            xName: xName,
            yName: yName,
            sampleCountUsed: Math.min(xs.length, ys.length),
            pca: pca,
            winding: wind,
            phase: { entropy: bins.entropy, occupiedBins: bins.occupied, bins: bins.bins },
            ranges: { x: rangeOf(xs), y: rangeOf(ys) }
        };
    }

    function analyseRecording(recording) {
        var rec = recording || {};
        var samples = Array.isArray(rec.samples) ? rec.samples : [];
        var out = {
            name: rec.name || rec.filename || '(unnamed)',
            experimentalType: rec.experimentalType || rec.experimental_type || rec.metaExperimentalType || null,
            label: rec.label || null,
            sampleCount: samples.length,
            startedAt: rec.startedAt || null,
            quality: qualityReport(samples),
            planes: []
        };
        if (samples.length < 5) {
            out.error = 'Too few samples for plane comparison.';
            return out;
        }
        var roll = samples.map(function (x) { return toNum(x.roll, 0); });
        var pitch = samples.map(function (x) { return toNum(x.pitch, 0); });
        var yaw = samples.map(function (x) { return toNum(x.yaw, 0); });
        var gx = samples.map(function (x) { return toNum(x.gx, 0); });
        var gy = samples.map(function (x) { return toNum(x.gy, 0); });
        var gz = samples.map(function (x) { return toNum(x.gz, 0); });

        out.planes.push(analysePlane(roll, pitch, 'roll', 'pitch'));
        out.planes.push(analysePlane(pitch, yaw, 'pitch', 'yaw'));
        out.planes.push(analysePlane(gy, gz, 'gy', 'gz'));
        out.planes.push(analysePlane(gx, gz, 'gx', 'gz'));
        out.planes.push(analysePlane(gx, gy, 'gx', 'gy'));

        // Also include the production-style roll/pitch circle detector result (read-only)
        if (circleModule && typeof circleModule.analyseCircleTurns === 'function') {
            try {
                var times = samples.map(function (x) { return toNum(x.timestamp, 0); });
                out.rollPitchCircle = circleModule.analyseCircleTurns(roll, pitch, times);
            } catch (e) {
                out.rollPitchCircle = { error: String(e && e.message ? e.message : e) };
            }
        } else {
            out.rollPitchCircle = { error: 'circleAnalysis not available' };
        }

        return out;
    }

    function formatNumber(v, digits) {
        if (typeof v !== 'number' || !Number.isFinite(v)) return 'n/a';
        return v.toFixed(digits === undefined ? 2 : digits);
    }

    function summariseAnalyses(analyses) {
        var list = Array.isArray(analyses) ? analyses.filter(function (a) { return a && !a.error; }) : [];
        var byType = {};
        MOVEMENT_TYPE_IDS.forEach(function (id) { byType[id] = []; });
        list.forEach(function (a) {
            var t = a.experimentalType || 'unknown';
            if (!byType[t]) byType[t] = [];
            byType[t].push(a);
        });

        function planeStats(typeId, planeName, fieldPath) {
            var arr = (byType[typeId] || []).map(function (a) {
                var p = a.planes.find(function (pp) { return pp.plane === planeName; });
                if (!p) return null;
                // fieldPath like 'winding.netTurns' or 'pca.elongation' or 'phase.entropy'
                var parts = fieldPath.split('.');
                var cur = p;
                for (var i = 0; i < parts.length; i++) {
                    if (cur == null) return null;
                    cur = cur[parts[i]];
                }
                return typeof cur === 'number' ? cur : null;
            }).filter(function (v) { return v != null; });
            if (!arr.length) return null;
            arr.sort(function (a, b) { return a - b; });
            var mid = Math.floor(arr.length / 2);
            var med = arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
            return { n: arr.length, min: arr[0], median: med, max: arr[arr.length - 1], mean: mean(arr) };
        }

        var planesToCheck = ['roll/pitch', 'pitch/yaw', 'gy/gz', 'gx/gz', 'gx/gy'];
        var metrics = ['winding.netTurns', 'winding.absTurns', 'winding.smoothness', 'winding.flips', 'pca.elongation', 'phase.entropy'];
        var summary = {
            totalAnalysed: list.length,
            byTypeCounts: {},
            planeMetrics: {}
        };
        MOVEMENT_TYPE_IDS.forEach(function (id) {
            summary.byTypeCounts[id] = (byType[id] || []).length;
        });
        MOVEMENT_TYPE_IDS.forEach(function (typeId) {
            summary.planeMetrics[typeId] = {};
            planesToCheck.forEach(function (pn) {
                summary.planeMetrics[typeId][pn] = {};
                metrics.forEach(function (mp) {
                    summary.planeMetrics[typeId][pn][mp] = planeStats(typeId, pn, mp);
                });
            });
        });

        return summary;
    }

    function svgEscape(v) {
        return String(v === undefined || v === null ? '' : v)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function normaliseSeries(values, padFraction) {
        var nums = values.filter(function (v) { return typeof v === 'number' && Number.isFinite(v); });
        if (!nums.length) return { lo: -1, hi: 1, loPlot: -1.2, hiPlot: 1.2 };
        var lo = Math.min.apply(null, nums);
        var hi = Math.max.apply(null, nums);
        var span = hi - lo;
        var pad = (span || Math.max(Math.abs(hi), 1)) * (padFraction || 0.08);
        return { lo: lo, hi: hi, loPlot: lo - pad, hiPlot: hi + pad };
    }

    function linePath(xs, ys, xMap, yMap) {
        var d = [];
        for (var i = 0; i < xs.length; i++) {
            d.push((i ? 'L' : 'M') + xMap(xs[i]).toFixed(1) + ' ' + yMap(ys[i]).toFixed(1));
        }
        return d.join(' ');
    }

    function renderTimeSeriesSvg(recording, width, height) {
        var s = (recording && Array.isArray(recording.samples)) ? recording.samples : [];
        var W = width || 760, H = height || 210;
        var pad = { l: 46, r: 12, t: 12, b: 30 };
        if (s.length < 2) {
            return '<div class="exp-noise">Not enough samples for time-series graph.</div>';
        }
        var t = s.map(function (x) { return toNum(x.timestamp, 0); });
        var t0 = t[0], t1 = t[t.length - 1];
        var tSpan = (t1 - t0) || 1;
        var fields = [
            { key: 'roll', color: '#2563eb' },
            { key: 'pitch', color: '#16a34a' },
            { key: 'yaw', color: '#dc2626' }
        ];
        var yInfo = normaliseSeries(s.reduce(function (arr, x) {
            fields.forEach(function (f) { arr.push(toNum(x[f.key], 0)); });
            return arr;
        }, []), 0.08);
        var xMap = function (v) { return pad.l + (v - t0) / tSpan * (W - pad.l - pad.r); };
        var yMap = function (v) { return pad.t + (1 - (v - yInfo.loPlot) / (yInfo.hiPlot - yInfo.loPlot)) * (H - pad.t - pad.b); };
        var g = '<svg class="exp-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="roll pitch yaw vs time">';
        g += '<rect width="' + W + '" height="' + H + '" fill="#fbfdff" stroke="#cbd5e1"/>';
        for (var i = 0; i <= 4; i++) {
            var yy = pad.t + i / 4 * (H - pad.t - pad.b);
            g += '<line x1="' + pad.l + '" y1="' + yy.toFixed(1) + '" x2="' + (W - pad.r) + '" y2="' + yy.toFixed(1) + '" stroke="#e2e8f0"/>';
            g += '<text x="' + (pad.l - 6) + '" y="' + (yy + 3).toFixed(1) + '" text-anchor="end" font-size="9" fill="#64748b">' + (yInfo.hiPlot - (yInfo.hiPlot - yInfo.loPlot) * i / 4).toFixed(0) + '</text>';
        }
        for (var k = 0; k <= 4; k++) {
            var xx = pad.l + k / 4 * (W - pad.l - pad.r);
            g += '<line x1="' + xx.toFixed(1) + '" y1="' + pad.t + '" x2="' + xx.toFixed(1) + '" y2="' + (H - pad.b) + '" stroke="#f1f5f9"/>';
            g += '<text x="' + xx.toFixed(1) + '" y="' + (H - pad.b + 13) + '" text-anchor="middle" font-size="9" fill="#64748b">' + ((tSpan * k / 4) / 1000).toFixed(1) + 's</text>';
        }
        fields.forEach(function (f) {
            var ys = s.map(function (x) { return toNum(x[f.key], 0); });
            g += '<path d="' + linePath(t, ys, xMap, yMap) + '" fill="none" stroke="' + f.color + '" stroke-width="1.5"/>';
        });
        var lx = W - 132;
        fields.forEach(function (f, idx) {
            g += '<line x1="' + lx + '" y1="' + (12 + idx * 12) + '" x2="' + (lx + 12) + '" y2="' + (12 + idx * 12) + '" stroke="' + f.color + '" stroke-width="2.5"/>';
            g += '<text x="' + (lx + 16) + '" y="' + (15 + idx * 12) + '" font-size="9" fill="#334155">' + f.key + '</text>';
        });
        g += '</svg>';
        return g;
    }

    function renderPhaseSvg(recording, plane, width, height) {
        var s = (recording && Array.isArray(recording.samples)) ? recording.samples : [];
        var p = plane;
        var W = width || 300, H = height || 300, pad = 34;
        if (s.length < 2 || !p) {
            return '<div class="exp-noise">Not enough samples for phase graph.</div>';
        }
        var xs = s.map(function (x) { return toNum(x[p.xName], 0); });
        var ys = s.map(function (x) { return toNum(x[p.yName], 0); });
        var t = s.map(function (x) { return toNum(x.timestamp, 0); });
        var xi = normaliseSeries(xs, 0.1), yi = normaliseSeries(ys, 0.1);
        var xMap = function (v) { return pad + (v - xi.loPlot) / (xi.hiPlot - xi.loPlot) * (W - 2 * pad); };
        var yMap = function (v) { return pad + (1 - (v - yi.loPlot) / (yi.hiPlot - yi.loPlot)) * (H - 2 * pad); };
        var g = '<svg class="exp-svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" role="img" aria-label="' + svgEscape(p.plane) + ' phase portrait">';
        g += '<rect width="' + W + '" height="' + H + '" fill="#fbfdff" stroke="#cbd5e1"/>';
        var tSpan = (t[t.length - 1] - t[0]) || 1;
        for (var i = 1; i < xs.length; i++) {
            var frac = (t[i] - t[0]) / tSpan;
            var hue = Math.max(0, Math.min(240, 240 - 240 * frac));
            g += '<line x1="' + xMap(xs[i - 1]).toFixed(1) + '" y1="' + yMap(ys[i - 1]).toFixed(1) + '" x2="' + xMap(xs[i]).toFixed(1) + '" y2="' + yMap(ys[i]).toFixed(1) + '" stroke="hsl(' + hue.toFixed(0) + ',70%,45%)" stroke-width="1.7" opacity="0.85"/>';
        }
        g += '<circle cx="' + xMap(xs[0]).toFixed(1) + '" cy="' + yMap(ys[0]).toFixed(1) + '" r="3.5" fill="#16a34a"/>';
        g += '<circle cx="' + xMap(xs[xs.length - 1]).toFixed(1) + '" cy="' + yMap(ys[ys.length - 1]).toFixed(1) + '" r="3.5" fill="#dc2626"/>';
        g += '<text x="' + pad + '" y="' + (pad - 10) + '" font-size="10" font-weight="700" fill="#0f172a">' + svgEscape(p.plane) + '</text>';
        g += '<text x="' + (W / 2) + '" y="' + (H - 8) + '" text-anchor="middle" font-size="9" fill="#64748b">' + svgEscape(p.xName) + ' → · blue=start, red=end</text>';
        g += '<text x="10" y="' + (H / 2) + '" transform="rotate(-90 10 ' + (H / 2) + ')" text-anchor="middle" font-size="9" fill="#64748b">' + svgEscape(p.yName) + '</text>';
        g += '</svg>';
        return g;
    }

    function renderAnalysisHtml(analyses, recordings) {
        var byName = {};
        (recordings || []).forEach(function (r, i) {
            byName[r && r.name || ('index-' + i)] = r;
        });
        var html = [];
        html.push('<div class="exp-analysis-cards">');
        (analyses || []).forEach(function (a, idx) {
            var rec = byName[a.name] || byName[a.name + '.json'] || byName[a.name + '.csv'];
            var q = a.quality || {};
            html.push('<div class="exp-card">');
            html.push('<div class="exp-card-head"><strong>' + svgEscape(a.name) + '</strong> <span class="exp-type">' + svgEscape(a.experimentalType || 'unknown') + '</span></div>');
            html.push('<div class="exp-metrics">');
            html.push('<span>n=' + a.sampleCount + '</span>');
            html.push('<span>dt median=' + formatNumber(q.dtMedianMs, 1) + ' ms</span>');
            html.push('<span>dt max=' + formatNumber(q.dtMaxMs, 1) + ' ms</span>');
            html.push('<span>gaps&gt;100ms=' + (q.gapsGt100ms || 0) + '</span>');
            html.push('<span>gaps&gt;250ms=' + (q.gapsGt250ms || 0) + '</span>');
            html.push('</div>');
            if (a.error) { html.push('<div class="exp-noise">' + svgEscape(a.error) + '</div></div>'); return; }
            html.push('<div class="exp-graph-row">');
            html.push('<div class="exp-graph-block"><div class="exp-graph-title">Roll / Pitch / Yaw vs time</div>' + renderTimeSeriesSvg(rec, 720, 190) + '</div>');
            html.push('<div class="exp-graph-grid">');
            (a.planes || []).forEach(function (pl) {
                html.push('<div class="exp-phase-block">' + renderPhaseSvg(rec, pl, 260, 260) +
                    '<div class="exp-phase-metrics">net=' + formatNumber(pl.winding.netTurns, 2) +
                    ' · elong=' + formatNumber(pl.pca.elongation, 2) +
                    ' · entropy=' + formatNumber(pl.phase.entropy, 2) + '</div></div>');
            });
            html.push('</div></div>');
            if (q.notes && q.notes.length) {
                html.push('<div class="exp-noise">' + svgEscape(q.notes.join(' | ')) + '</div>');
            }
            html.push('</div>');
        });
        html.push('</div>');
        return html.join('');
    }

    function formatAnalysisReport(analyses) {
        var lines = [];
        lines.push('EXPERIMENTAL PLANE COMPARISON (read-only)');
        lines.push('=========================================');
        lines.push('Movement types: Wrist cone circles, Horizontal circles, Vertical-plane circles, Still-hand baseline');
        lines.push('Planes analysed: roll/pitch, pitch/yaw, gy/gz, gx/gz, gx/gy');
        lines.push('');

        if (!analyses || !analyses.length) {
            lines.push('No experimental recordings analysed.');
            return lines.join('\n');
        }

        analyses.forEach(function (a, idx) {
            lines.push('--- [' + (idx + 1) + '] ' + (a.name || '(unnamed)') + ' ---');
            lines.push('Type: ' + (a.experimentalType || 'unknown') + (a.label ? (' | label: ' + a.label) : ''));
            if (a.error) {
                lines.push('Error: ' + a.error);
                lines.push('');
                return;
            }
            var q = a.quality || {};
            lines.push('Samples: ' + a.sampleCount + ' | duration: ' + formatNumber((q.durationMs || 0) / 1000, 2) + ' s');
            lines.push('Timing: dt median ' + formatNumber(q.dtMedianMs, 1) + ' ms, p95 ' + formatNumber(q.dtP95Ms, 1) + ' ms, max ' + formatNumber(q.dtMaxMs, 1) + ' ms');
            lines.push('Gaps: >100ms=' + (q.gapsGt100ms || 0) + ', >250ms=' + (q.gapsGt250ms || 0) + ', >500ms=' + (q.gapsGt500ms || 0));
            if (q.largestGapsMs && q.largestGapsMs.length) {
                lines.push('Largest gaps (ms): ' + q.largestGapsMs.map(function (v) { return formatNumber(v, 0); }).join(', '));
            }
            if (q.notes && q.notes.length) {
                lines.push('Quality notes: ' + q.notes.join(' | '));
            }
            lines.push('Ranges: roll ' + formatNumber(q.rollRange, 1) + '°, pitch ' + formatNumber(q.pitchRange, 1) + '°, yaw ' + formatNumber(q.yawRange, 1) + '°, |gyro| span ' + formatNumber(q.gyroMagRange, 1) + ' °/s');
            if (a.rollPitchCircle && !a.rollPitchCircle.error) {
                var rc = a.rollPitchCircle;
                lines.push('Roll/Pitch circle (prod detector): completed=' + rc.completedTurns + ' net=' + formatNumber(rc.netTurns, 2) + ' abs=' + formatNumber(rc.absoluteTurns, 2) + ' smooth=' + formatNumber(rc.smoothness, 2) + ' round=' + formatNumber(rc.roundness, 2));
            } else if (a.rollPitchCircle && a.rollPitchCircle.error) {
                lines.push('Roll/Pitch circle: ' + a.rollPitchCircle.error);
            }
            lines.push('Planes:');
            (a.planes || []).forEach(function (pl) {
                lines.push('  ' + pl.plane + ': PCA elong=' + formatNumber(pl.pca.elongation, 2) + ' (1=circle) | phaseEntropy=' + formatNumber(pl.phase.entropy, 2) + ' | netTurns=' + formatNumber(pl.winding.netTurns, 2) + ' | absTurns=' + formatNumber(pl.winding.absTurns, 2) + ' | flips=' + pl.winding.flips + ' | smooth=' + formatNumber(pl.winding.smoothness, 2));
            });
            lines.push('');
        });

        var summary = summariseAnalyses(analyses);
        lines.push('=== COMPARISON SUMMARY (by movement type) ===');
        MOVEMENT_TYPES.forEach(function (mt) {
            var c = summary.byTypeCounts[mt.id] || 0;
            lines.push('');
            lines.push(mt.label + ' (n=' + c + ')');
            if (c === 0) { lines.push('  (no recordings)'); return; }
            ['roll/pitch', 'gy/gz', 'gx/gz'].forEach(function (pn) {
                var m = summary.planeMetrics[mt.id] && summary.planeMetrics[mt.id][pn];
                if (!m) return;
                var nt = m['winding.netTurns'], el = m['pca.elongation'], sm = m['winding.smoothness'], en = m['phase.entropy'];
                lines.push('  ' + pn + ': netTurns median=' + (nt ? formatNumber(nt.median, 2) : 'n/a') +
                    ' | elong median=' + (el ? formatNumber(el.median, 2) : 'n/a') +
                    ' | smooth median=' + (sm ? formatNumber(sm.median, 2) : 'n/a') +
                    ' | entropy median=' + (en ? formatNumber(en.median, 2) : 'n/a'));
            });
        });

        lines.push('');
        lines.push('Interpretation notes:');
        lines.push('- A good circular plane typically shows |netTurns| near expected revolutions (e.g. 2 for two circles), smoothness close to 1, phase entropy high (evenly distributed around the circle), and PCA elongation not near 0.');
        lines.push('- Roll/Pitch is the current production WASHROOM circle detector plane; compare against gy/gz and others to see which plane is most consistent for your performed movement types.');
        return lines.join('\n');
    }

    return {
        MOVEMENT_TYPES: MOVEMENT_TYPES,
        MOVEMENT_TYPE_IDS: MOVEMENT_TYPE_IDS,
        qualityReport: qualityReport,
        pca2d: pca2d,
        phaseWinding: phaseWinding,
        analysePlane: analysePlane,
        analyseRecording: analyseRecording,
        summariseAnalyses: summariseAnalyses,
        formatAnalysisReport: formatAnalysisReport,
        renderAnalysisHtml: renderAnalysisHtml
    };
}));