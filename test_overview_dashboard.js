'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const messages = require('./messages');
const history = require('./recognition/communicationHistory');

const ROOT = __dirname;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');

function memoryStorage(initial) {
    const data = Object.assign({}, initial || {});
    return {
        getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
        setItem: (key, value) => { data[key] = String(value); },
        removeItem: (key) => { delete data[key]; },
        dump: () => Object.assign({}, data)
    };
}

// ---- Overview layout order ---------------------------------------------

const overviewStart = html.indexOf('<section class="page-section active" id="overview">');
const overviewEnd = html.indexOf('<!-- END OVERVIEW PAGE -->', overviewStart);
assert.ok(overviewStart !== -1 && overviewEnd > overviewStart, 'Overview section exists');
const overview = html.slice(overviewStart, overviewEnd);

const orderedAnchors = [
    'class="overview-live"',
    'id="systemStatusTitle"',
    'id="recentActivityTitle"',
    'id="gestureReferenceTitle"',
    'id="quickActionsTitle"'
];
let previous = -1;
for (const anchor of orderedAnchors) {
    const position = overview.indexOf(anchor);
    assert.ok(position !== -1, `Overview contains ${anchor}`);
    assert.ok(position > previous, `${anchor} appears after the previous section`);
    previous = position;
}

// The live panel is the first thing after the page heading and keeps the
// existing live-recognition element IDs so the real pipeline can drive it.
for (const id of [
    'liveStatusText', 'liveStatusDot', 'lastGesture', 'communicationText',
    'gestureDetail', 'speakButton', 'copyMessageButton', 'liveEmpty'
]) {
    assert.ok(overview.includes(`id="${id}"`), `Overview live panel contains #${id}`);
}

// All five canonical gestures must be represented in the reference grid.
const referenceGestures = [...overview.matchAll(/data-gesture-label="([A-Z]+)"/g)]
    .map((match) => match[1]);
assert.deepEqual(referenceGestures, ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP'],
    'gesture reference lists all five canonical gestures in order');

for (const gesture of referenceGestures) {
    assert.ok(overview.includes(`data-gesture-message="${gesture}"`),
        `${gesture} reference shows its message`);
    assert.ok(overview.includes(`data-gesture-description="${gesture}"`),
        `${gesture} reference shows its movement description`);
}

// Quick actions must point at the existing pages or open history, not at
// placeholder links.
for (const target of ['#device', '#gestures', '#profile']) {
    assert.ok(overview.includes(`href="${target}"`), `quick action targets ${target}`);
}
assert.ok(overview.includes('id="quickHistoryButton"'), 'history quick action exists');
assert.ok(html.includes('id="historyDialog"'), 'history dialog exists');
assert.ok(html.includes('recognition/communicationHistory.js'),
    'history module is loaded before the dashboard script');

// Decluttering guards: the sidebar keeps only navigation and the live panel
// remains the dominant first section.
assert.ok(!html.includes('class="help-card"'),
    'the decorative sidebar help card is not present');
assert.match(html, /<div class="profile-avatar">T<\/div>/,
    'the topbar avatar starts as the default profile initial');
assert.ok(html.includes('The interface stays in English'),
    'the language setting explains that the interface stays English');
assert.ok(!/Malayalam \(/.test(html) && !/Tamil \(/.test(html),
    'language names are shown in English only');

const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
assert.match(css, /\.live-result \.gesture-message h3\s*\{[^}]*font-size:\s*clamp\(26px/,
    'the communication message is the largest live-panel text');
assert.match(css, /\.system-status-grid\s*\{[^}]*gap:\s*0;/,
    'the system status is presented as one compact surface');
assert.match(css, /@media \(max-width: 1200px\)/,
    'the dashboard adapts to smaller desktop windows');

// ---- Overview interface translations -----------------------------------

const englishUi = messages.packs.en.ui;
const uiKeys = Object.keys(englishUi);
assert.ok(uiKeys.length > 0, 'the English pack has Overview interface strings');

for (const language of ['en', 'ml', 'hi', 'ta']) {
    const pack = messages.packs[language];
    assert.ok(pack.ui, `${language} has an Overview interface dictionary`);
    const keys = Object.keys(pack.ui);
    assert.deepEqual(keys.sort(), uiKeys.slice().sort(),
        `${language} defines exactly the same interface keys as English`);
    for (const key of uiKeys) {
        const value = pack.ui[key];
        assert.equal(typeof value, 'string', `${language}.ui.${key} is a string`);
        assert.ok(value.trim().length > 0, `${language}.ui.${key} is not empty`);
    }
}

for (const language of ['ml', 'hi', 'ta']) {
    const pack = messages.packs[language];
    const untranslated = uiKeys.filter((key) => pack.ui[key] === englishUi[key]);
    assert.deepEqual(untranslated, [],
        `${language} must not silently reuse English interface strings`);
}

assert.equal(messages.getUiText('RECENT_ACTIVITY', 'ml'),
    messages.packs.ml.ui.RECENT_ACTIVITY, 'getUiText resolves a translated label');
assert.equal(messages.getUiText('recent_activity', 'ta'),
    messages.packs.ta.ui.RECENT_ACTIVITY, 'getUiText is case-insensitive');
assert.equal(messages.hasUiText('LIVE_COMMUNICATION'), true);
assert.equal(messages.hasUiText('NOT_A_KEY'), false);

// ---- Communication history model ---------------------------------------

assert.equal(history.STORAGE_KEY, 'thuna:communication-history');
assert.equal(history.EVENT_STATUS.RECOGNISED, 'recognized');

assert.equal(history.statusForResult({ recognized: true }), 'recognized');
assert.equal(history.statusForResult({ ignored: true }), 'ignored');
assert.equal(history.statusForResult({ recognized: false }), 'not_recognised');
assert.equal(history.statusForResult(null), 'not_recognised');

const recognised = history.entryFromResult({
    recognized: true,
    gesture: 'food',
    message: 'I NEED FOOD',
    timestamp: 1000
});
assert.deepEqual(
    { gesture: recognised.gesture, message: recognised.message, status: recognised.status, at: recognised.at },
    { gesture: 'FOOD', message: 'I NEED FOOD', status: 'recognized', at: 1000 }
);
assert.equal(history.entryFromResult(null), null);

// Newest first, with the same event delivered twice only recorded once.
let list = [];
list = history.appendEntry(list, history.entryFromResult({
    recognized: true, gesture: 'FOOD', message: 'I NEED FOOD', timestamp: 1000
}, 1000));
list = history.appendEntry(list, history.entryFromResult({
    recognized: true, gesture: 'FOOD', message: 'I NEED FOOD', timestamp: 1100
}, 1100));
assert.equal(list.length, 1, 'a duplicate event inside the window is ignored');

list = history.appendEntry(list, history.entryFromResult({
    recognized: true, gesture: 'HELP', message: 'I NEED HELP', timestamp: 4000
}, 4000));
list = history.appendEntry(list, history.entryFromResult({
    ignored: true, timestamp: 5000
}, 5000));
assert.equal(list.length, 3, 'distinct events are recorded');
assert.deepEqual(list.map((entry) => entry.gesture), [null, 'HELP', 'FOOD'],
    'history is newest first');

// Capacity is capped without dropping the newest entry.
const capped = history.appendEntry([], history.entryFromResult({
    recognized: true, gesture: 'YES', message: 'YES', timestamp: 9000
}), { maxEntries: 1 });
assert.equal(capped.length, 1);
assert.equal(capped[0].gesture, 'YES');

// ---- Persistence --------------------------------------------------------

const storage = memoryStorage();
const store = history.createHistory(storage);
assert.equal(store.hasStored(), false, 'fresh storage has no history');
assert.deepEqual(store.list(), [], 'history starts empty; no sample events');

store.add({ recognized: true, gesture: 'WASHROOM', message: 'I NEED TO USE THE WASHROOM', timestamp: 2000 });
store.add({ ignored: true, timestamp: 3000 });
assert.equal(store.list().length, 2);

const stored = JSON.parse(storage.dump()[history.STORAGE_KEY]);
assert.equal(stored.length, 2, 'events are persisted');
assert.equal(stored[0].status, 'ignored', 'persisted newest first');
assert.equal(stored[1].gesture, 'WASHROOM');

// A new store (page reload) restores the same history.
const reloaded = history.createHistory(storage);
assert.equal(reloaded.list().length, 2, 'history survives a reload');
assert.equal(reloaded.list()[1].gesture, 'WASHROOM');

// Persisted entries are language-neutral: the message is rendered from the
// canonical gesture ID in the current language.
assert.equal(messages.getMessage(reloaded.list()[1].gesture, 'ml'),
    messages.packs.ml.messages.WASHROOM,
    'history messages follow the current language');
assert.equal(messages.getLabel(reloaded.list()[1].gesture, 'ta'),
    messages.packs.ta.gestureLabels.WASHROOM,
    'history gesture labels follow the current language');

// Clearing removes storage and memory.
reloaded.clear();
assert.equal(reloaded.list().length, 0);
assert.equal(storage.dump()[history.STORAGE_KEY], undefined, 'clear removes the stored key');

// Corrupt or hostile storage must not break communication.
const corrupt = memoryStorage({ [history.STORAGE_KEY]: '{not json' });
assert.deepEqual(history.createHistory(corrupt).list(), [],
    'corrupt history is ignored');
const notArray = memoryStorage({ [history.STORAGE_KEY]: '{"a":1}' });
assert.deepEqual(history.createHistory(notArray).list(), [],
    'non-array history is ignored');
assert.deepEqual(history.normaliseStatus('nonsense'), 'not_recognised');

// ---- Dashboard wiring ---------------------------------------------------

assert.ok(/historyStore\.add\(result\)/.test(script),
    'received recognition results are written to history');
assert.ok(/renderRecentActivity\(\)/.test(script),
    'recent activity is rendered');
assert.ok(/renderHistoryDialog\(\)/.test(script),
    'the full history dialog is rendered');
assert.ok(/speakText\(messageForResult\(lastResult\), \{ force: true \}\)/.test(script),
    'the Speak button can repeat the message explicitly');
assert.ok(/navigator\.clipboard/.test(script) && /copyCurrentMessage/.test(script),
    'the Copy button uses the clipboard');
assert.ok(/getUiText/.test(script) && /applyUiText/.test(script),
    'Overview interface text is populated from the English interface pack');
assert.ok(/preferences\.language/.test(script),
    'recognised output uses the preferred communication language');

console.log('Overview dashboard, translations, history and wiring checks passed.');
