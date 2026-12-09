(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaGestureStorage = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LABELS = [
        'YES', 'NO', 'FOOD', 'WASHROOM', 'HELP', 'UNCLEAR',
        // Experimental comparison labels. These are additive only: production
        // classifier logic continues to use its original gesture identifiers.
        'EXPERIMENTAL_WRIST_CONE',
        'EXPERIMENTAL_HORIZONTAL_CIRCLE',
        'EXPERIMENTAL_VERTICAL_CIRCLE',
        'EXPERIMENTAL_STILL_BASELINE'
    ];

    // User-facing names. The internal identifiers in LABELS are what get
    // written into recording files, so display names can change without
    // invalidating the existing dataset.
    const DISPLAY_NAMES = {
        YES: 'YES',
        NO: 'NO',
        FOOD: 'FOOD',
        WASHROOM: 'I WANT TO GO TO THE WASHROOM',
        HELP: 'HELP',
        UNCLEAR: 'UNCLEAR',
        EXPERIMENTAL_WRIST_CONE: 'EXP: Wrist cone circles',
        EXPERIMENTAL_HORIZONTAL_CIRCLE: 'EXP: Horizontal circles',
        EXPERIMENTAL_VERTICAL_CIRCLE: 'EXP: Vertical-plane circles',
        EXPERIMENTAL_STILL_BASELINE: 'EXP: Still-hand baseline'
    };

    function displayLabel(label) {
        const key = String(label || '').trim().toUpperCase();
        if (DISPLAY_NAMES[key]) return DISPLAY_NAMES[key];
        return key || 'UNCLEAR';
    }

    const META_FIELDS = [
        'label', 'source', 'endpoint', 'startedAt', 'durationMs',
        'foodDirection', 'foodCircleCount', 'experimentalType'
    ];
    const SAMPLE_FIELDS = [
        'timestamp', 'elapsedMs',
        'ax', 'ay', 'az',
        'gx', 'gy', 'gz',
        'roll', 'pitch', 'yaw',
        'motion'
    ];

    function toNumber(value, fallback) {
        if (value === undefined || value === null || value === '') return fallback;
        const n = Number(value);
        return Number.isFinite(n) ? n : fallback;
    }

    function normaliseLabel(label) {
        const value = String(label || '').trim().toUpperCase();
        if (LABELS.indexOf(value) === -1) {
            throw new Error(`Invalid gesture label: ${label}`);
        }
        return value;
    }

    function normaliseSample(sample) {
        const s = sample || {};
        return {
            timestamp: toNumber(s.timestamp, 0),
            elapsedMs: toNumber(s.elapsedMs, 0),
            ax: toNumber(s.ax, 0),
            ay: toNumber(s.ay, 0),
            az: toNumber(s.az, 0),
            gx: toNumber(s.gx, 0),
            gy: toNumber(s.gy, 0),
            gz: toNumber(s.gz, 0),
            roll: toNumber(s.roll, 0),
            pitch: toNumber(s.pitch, 0),
            yaw: toNumber(s.yaw, 0),
            motion: toNumber(s.motion, 0)
        };
    }

    /**
     * Build a portable recording object. The caller supplies processed frames
     * that already contain raw accel/gyro values plus roll/pitch/yaw.
     */
    function buildRecording(label, samples, metadata) {
        const list = (Array.isArray(samples) ? samples : [])
            .map(normaliseSample)
            .filter((sample) => Number.isFinite(sample.timestamp));

        if (list.length === 0) {
            throw new Error('Recording contains no valid samples');
        }

        const meta = metadata || {};
        const measuredDuration = list[list.length - 1].timestamp - list[0].timestamp;
        const durationMs = Math.max(0, toNumber(meta.durationMs, measuredDuration));
        const foodCircleCount = Math.max(0, Math.round(toNumber(meta.foodCircleCount, 0)));
        const rawDirection = String(meta.foodDirection || 'none').toLowerCase();
        const foodDirection = ['clockwise', 'anticlockwise'].indexOf(rawDirection) !== -1
            ? rawDirection
            : 'none';
        const experimentalTypeRaw = String(meta.experimentalType || meta.experimental_type || '').trim().toLowerCase();
        const allowedExpTypes = ['wrist_cone', 'horizontal', 'vertical_plane', 'still_baseline'];
        const experimentalType = allowedExpTypes.indexOf(experimentalTypeRaw) !== -1 ? experimentalTypeRaw : undefined;

        list.forEach((sample, index) => {
            sample.elapsedMs = sample.timestamp - list[0].timestamp;
            if (!Number.isFinite(sample.elapsedMs)) sample.elapsedMs = index * 20;
        });

        const out = {
            label: normaliseLabel(label || meta.label),
            source: String(meta.source || 'unknown'),
            endpoint: String(meta.endpoint || ''),
            startedAt: String(meta.startedAt || new Date().toISOString()),
            durationMs,
            // Optional FOOD trial metadata. Older recordings simply report
            // "none"/0; the fields are additive and do not change the schema
            // of the timestamped sample rows.
            foodDirection,
            foodCircleCount,
            sampleCount: list.length,
            samples: list
        };
        if (experimentalType) out.experimentalType = experimentalType;
        return out;
    }

    function normaliseRecording(recording) {
        if (!recording || !Array.isArray(recording.samples)) {
            throw new Error('Recording must contain a samples array');
        }
        return buildRecording(recording.label, recording.samples, recording);
    }

    function toJson(recording) {
        return JSON.stringify(normaliseRecording(recording), null, 2);
    }

    function csvEscape(value) {
        if (value === undefined || value === null) return '';
        const text = String(value);
        return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
    }

    function toCsv(recording) {
        const rec = normaliseRecording(recording);
        const fields = META_FIELDS.concat(SAMPLE_FIELDS);
        const lines = [fields.join(',')];

        rec.samples.forEach((sample) => {
            const row = fields.map((field) => {
                const value = SAMPLE_FIELDS.indexOf(field) !== -1
                    ? sample[field]
                    : rec[field];
                return csvEscape(value);
            });
            lines.push(row.join(','));
        });

        return lines.join('\r\n') + '\r\n';
    }

    function parseCsvLine(line) {
        const values = [];
        let field = '';
        let quoted = false;

        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (quoted) {
                if (ch === '"' && line[i + 1] === '"') {
                    field += '"';
                    i += 1;
                } else if (ch === '"') {
                    quoted = false;
                } else {
                    field += ch;
                }
            } else if (ch === '"') {
                quoted = true;
            } else if (ch === ',') {
                values.push(field);
                field = '';
            } else {
                field += ch;
            }
        }

        values.push(field);
        return values;
    }

    function parseCsv(text) {
        const lines = String(text || '')
            .replace(/^\uFEFF/, '')
            .split(/\r?\n/)
            .filter((line) => line.trim().length > 0);

        if (lines.length < 2) {
            throw new Error('CSV recording has no sample rows');
        }

        const header = parseCsvLine(lines[0]);
        const rows = lines.slice(1).map((line) => {
            const columns = parseCsvLine(line);
            const row = {};
            header.forEach((name, index) => { row[name] = columns[index]; });
            return row;
        });

        const first = rows[0];
        return normaliseRecording({
            label: first.label,
            source: first.source,
            endpoint: first.endpoint,
            startedAt: first.startedAt,
            durationMs: first.durationMs,
            foodDirection: first.foodDirection,
            foodCircleCount: toNumber(first.foodCircleCount, 0),
            experimentalType: first.experimentalType || first.experimental_type,
            samples: rows.map((row) => {
                const sample = {};
                SAMPLE_FIELDS.forEach((field) => {
                    sample[field] = toNumber(row[field], 0);
                });
                return sample;
            })
        });
    }

    function parse(text, extension) {
        const ext = String(extension || '').replace(/^\./, '').toLowerCase();

        if (ext === 'json') {
            return normaliseRecording(JSON.parse(String(text || '')));
        }
        if (ext === 'csv') {
            return parseCsv(text);
        }
        throw new Error(`Unsupported recording file type: ${extension}`);
    }

    function uniqueFilename(label, format, exists) {
        const ext = String(format || 'json').toLowerCase() === 'csv' ? 'csv' : 'json';
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        const safeLabel = normaliseLabel(label);
        const base = `${safeLabel}_${stamp}`;
        const has = typeof exists === 'function' ? exists : () => false;

        let name = `${base}.${ext}`;
        let counter = 2;
        while (has(name)) {
            name = `${base}_${counter}.${ext}`;
            counter += 1;
        }
        return name;
    }

    function safeFilename(name) {
        const value = String(name || '');
        if (!value || /[\\/]/.test(value) || value.indexOf('..') !== -1) return null;
        if (!/\.(json|csv)$/i.test(value)) return null;
        return value;
    }

    return {
        LABELS,
        DISPLAY_NAMES,
        displayLabel,
        META_FIELDS,
        SAMPLE_FIELDS,
        toNumber,
        normaliseLabel,
        normaliseSample,
        buildRecording,
        normaliseRecording,
        toJson,
        toCsv,
        parse,
        uniqueFilename,
        safeFilename
    };
}));
