'use strict';

/**
 * Code-level checks for the Gesture Analytics page. These verify that graphs
 * and statistics are derived from stored MPU6050 samples only, that six axis
 * charts are rendered for a single recording, and that comparison keeps each
 * recording's series separate. No hardware or fabricated data is involved.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');

const analytics = require('./recognition/gestureAnalytics');
const charts = require('./recognition/gestureCharts');
const storage = require('./recognition/gestureStorage');

const GESTURES = ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP'];

function buildSamples(offset) {
    const samples = [];
    for (let index = 0; index < 5; index += 1) {
        samples.push({
            timestamp: 1000 + offset * 10000 + index * 20,
            elapsedMs: index * 20,
            ax: -1 + index * 0.1,
            ay: 2,
            az: -0.5,
            gx: 10 - index,
            gy: index * 0.5,
            gz: -3
        });
    }
    return samples;
}

function buildRecording(label, offset) {
    const recording = storage.buildRecording(label, buildSamples(offset), {
        source: 'esp32',
        endpoint: 'http://192.168.1.50/sensor',
        startedAt: new Date(Date.UTC(2026, 11, 17, 10, offset, 0)).toISOString()
    });
    recording.name = `${label}_20261217_100${offset}00.json`;
    return recording;
}

function countMatches(text, pattern) {
    return (text.match(pattern) || []).length;
}

function checkStats() {
    const recording = buildRecording('YES', 0);
    const stats = analytics.computeStats(recording);

    assert.equal(stats.label, 'YES');
    assert.equal(stats.sampleCount, 5);
    assert.equal(stats.durationMs, 80);
    assert.equal(stats.axes.ax.min, -1);
    assert.equal(stats.axes.ax.max, -0.6);
    assert.equal(Math.round(stats.axes.ax.average * 10) / 10, -0.8);
    assert.equal(stats.axes.ax.peakAbsolute, 1);
    assert.equal(stats.axes.ay.min, 2);
    assert.equal(stats.axes.ay.peakAbsolute, 2);
    assert.equal(stats.axes.gx.max, 10);
    assert.equal(stats.axes.gy.max, 2);
    assert.equal(stats.axes.gz.min, -3);

    // Values must come from the persisted representation, not the live object.
    const parsed = storage.parse(storage.toJson(recording), 'json');
    const parsedStats = analytics.computeStats(parsed);
    assert.equal(parsedStats.sampleCount, stats.sampleCount);
    assert.equal(parsedStats.axes.ax.min, stats.axes.ax.min);
    assert.equal(parsedStats.axes.gx.peakAbsolute, stats.axes.gx.peakAbsolute);

    const statsHtml = analytics.renderStats([parsed]);
    assert.match(statsHtml, /min -1\.000/);
    assert.match(statsHtml, /avg -0\.800/);
    assert.match(statsHtml, /peak \|v\| 1\.000/);
    assert.match(statsHtml, /Total samples/);
    assert.match(statsHtml, /Duration/);
    assert.match(statsHtml, /Gyroscope Z \(Gz\)/);

    console.log('Gesture Analytics statistics are computed from stored samples.');
}

function checkSingleCharts() {
    const recording = buildRecording('FOOD', 1);
    const html = analytics.renderCharts([recording], { mode: 'single' });

    assert.equal(countMatches(html, /class="gc-chart-card"/g), 6);
    assert.equal(countMatches(html, /<svg/g), 6);
    assert.equal(countMatches(html, /class="gc-svg"/g), 6);

    ['Ax', 'Ay', 'Az', 'Gx', 'Gy', 'Gz'].forEach((name) => {
        assert.ok(html.includes(name), `${name} chart is missing`);
    });
    assert.match(html, /Accelerometer X \(Ax\)/);
    assert.match(html, /Gyroscope Z \(Gz\)/);
    assert.match(html, /\(g\)/);
    assert.match(html, /°\/s/);
    assert.match(html, /Elapsed time \(s\)/);
    assert.match(html, /Selected recording|selected recording/);
    assert.match(html, /FOOD/);

    // A single selected recording produces one series path/legend per chart.
    assert.equal(countMatches(html, /<path /g), 6);
    assert.equal(countMatches(html, /stroke-width="2\.5"/g), 6);
    console.log('Gesture Analytics renders six axis charts for one recording.');
}

function checkComparison() {
    const yes = buildRecording('YES', 0);
    const no = buildRecording('NO', 2);
    const html = analytics.renderCharts([yes, no], { mode: 'compare' });

    assert.equal(countMatches(html, /class="gc-chart-card"/g), 6);
    assert.match(html, /YES · YES_/);
    assert.match(html, /NO · NO_/);
    assert.ok(html.includes('#14532d'), 'first series colour is missing');
    assert.ok(html.includes('#0284c7'), 'second series colour is missing');
    assert.equal(countMatches(html, /<path /g), 12);

    const statsHtml = analytics.renderStats([yes, no], { showHeading: true });
    assert.match(statsHtml, /1\. YES ·/);
    assert.match(statsHtml, /2\. NO ·/);

    // Comparison must not mutate the original readings.
    assert.equal(yes.samples.length, 5);
    assert.equal(no.samples.length, 5);
    assert.equal(yes.samples[0].ax, -1);
    assert.equal(no.samples[0].ax, -1);
    console.log('Gesture Analytics comparison keeps separate, coloured legends.');
}

function checkNestedXValues() {
    const html = charts.lineChart({
        title: 'Different-length recordings',
        series: [
            { name: 'A', color: '#14532d', values: [1, 2, 3] },
            { name: 'B', color: '#0284c7', values: [3, 2, 1] }
        ],
        xValues: [[0, 20, 40], [0, 10]],
        xUnit: 'ms',
        xAxisLabel: 'Elapsed time (s)',
        yAxisLabel: 'Value (g)',
        width: 500,
        height: 160
    });

    assert.ok(!html.includes('NaN'), 'nested x values produced NaN coordinates');
    assert.equal(countMatches(html, /<path /g), 2);
    assert.match(html, /Elapsed time \(s\)/);
    assert.match(html, /Value \(g\)/);
    console.log('Chart helper supports per-recording x axes for comparison.');
}

function checkWiring() {
    const html = fs.readFileSync('index.html', 'utf8');
    const script = fs.readFileSync('script.js', 'utf8');
    const moduleText = fs.readFileSync('recognition/gestureAnalytics.js', 'utf8');

    assert.match(html, /href="#analytics"[^>]*>[\s\S]*?Gesture Analytics/);
    assert.match(html, /<section class="page-section" id="analytics">/);
    assert.match(html, /<script src="recognition\/gestureAnalytics\.js"><\/script>/);

    const gestureSelect = html.match(/<select id="gaGestureSelect">([\s\S]*?)<\/select>/);
    assert.ok(gestureSelect, 'gesture selector is missing');
    GESTURES.forEach((gesture) => {
        assert.ok(
            gestureSelect[1].includes(`value="${gesture}">${gesture}`),
            `${gesture} option is missing from the selector`
        );
    });

    const filterSelect = html.match(/<select id="gaFilterSelect">([\s\S]*?)<\/select>/);
    assert.ok(filterSelect, 'recording filter is missing');
    GESTURES.forEach((gesture) => {
        assert.ok(filterSelect[1].includes(`value="${gesture}">${gesture}`));
    });
    assert.ok(filterSelect[1].includes('value="ALL"'));

    ['gaStartButton', 'gaStopButton', 'gaSaveButton', 'gaCancelButton',
        'gaRecordingList', 'gaViewButton', 'gaCompareButton', 'gaDeleteButton',
        'gaStats', 'gaCharts'].forEach((id) => {
        assert.ok(html.includes(`id="${id}"`), `${id} is missing from analytics page`);
    });

    assert.match(script, /window\.thunaGestureAnalytics/);
    assert.match(script, /window\.addEventListener\("thuna:sensor-processed", collectGaFrame\)/);
    assert.match(script, /labApi\.saveRecording/);
    assert.match(script, /labApi\.deleteRecording/);

    // Visualisation must remain separate from recognition and personalisation.
    assert.ok(!/\bclassifier\b|\bthreshold\b|\btrain\b/i.test(moduleText));
    assert.ok(!/gestureLibrary|communicationPreferences/i.test(moduleText));
    console.log('Gesture Analytics page and live sensor wiring are present.');
}

function main() {
    checkStats();
    checkSingleCharts();
    checkComparison();
    checkNestedXValues();
    checkWiring();
    console.log('Gesture Analytics code-level checks passed.');
}

main();
