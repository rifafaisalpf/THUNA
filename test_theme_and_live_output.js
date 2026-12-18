'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const messages = require('./messages');
const preferencesModule = require('./recognition/communicationPreferences');
const liveOutput = require('./recognition/liveOutput');

const ROOT = __dirname;

const GESTURES = ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP'];
const LANGUAGES = ['en', 'ml', 'hi', 'ta'];

function memoryStorage(initial) {
    const data = Object.assign({}, initial || {});
    return {
        getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
        setItem: (key, value) => { data[key] = String(value); },
        removeItem: (key) => { delete data[key]; }
    };
}

// ---- Theme preference model --------------------------------------------

assert.equal(preferencesModule.DEFAULTS.theme, 'light',
    'the application starts in the light theme');
assert.deepEqual(preferencesModule.THEMES, ['light', 'dark'],
    'exactly two themes are supported');

assert.equal(preferencesModule.normaliseTheme('light'), 'light');
assert.equal(preferencesModule.normaliseTheme('dark'), 'dark');
assert.equal(preferencesModule.normaliseTheme(' dark '), 'dark');
assert.equal(preferencesModule.normaliseTheme('DARK'), 'dark');
assert.equal(preferencesModule.normaliseTheme('sepia'), 'light',
    'unsupported themes fall back to light');
assert.equal(preferencesModule.normaliseTheme(null), 'light');
assert.equal(preferencesModule.normaliseTheme(''), 'light');

const storage = memoryStorage();
const store = preferencesModule.createStore(storage);

assert.equal(store.get().theme, 'light', 'fresh preferences use the light theme');
assert.equal(store.hasStored(), false);

store.set({
    language: 'Malayalam',
    theme: 'dark',
    speechEnabled: false,
    textEnabled: false,
    rate: 1.35,
    voiceName: 'Microsoft Lekha'
});

const afterRestart = preferencesModule.createStore(storage).get();
assert.deepEqual(afterRestart, {
    language: 'ml',
    theme: 'dark',
    speechEnabled: false,
    textEnabled: false,
    rate: 1.35,
    voiceName: 'Microsoft Lekha'
}, 'the selected theme persists across a restart with the other settings');

afterRestart.theme = 'light';
store.replace(afterRestart);
assert.equal(store.get().theme, 'light');
assert.equal(store.get().language, 'ml', 'switching theme keeps the language');
assert.equal(store.get().speechEnabled, false, 'switching theme keeps speech settings');
assert.equal(store.get().voiceName, 'Microsoft Lekha',
    'switching theme keeps the installed voice choice');

// Corrupt storage must not break theme loading.
const corrupt = memoryStorage({
    [preferencesModule.STORAGE_KEY]: 'not-json'
});
assert.equal(preferencesModule.loadPreferences(corrupt).theme, 'light');

// ---- Theme selector markup ---------------------------------------------

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');

const themeSelectMatch = html.match(/<select\s+id="themeSelect"[\s\S]*?<\/select>/);
assert.ok(themeSelectMatch, 'the profile contains a theme selector');

const themeOptions = Array.from(
    themeSelectMatch[0].matchAll(/<option\s+value="([^"]+)"/g),
    (match) => match[1]
);
assert.deepEqual(themeOptions, ['light', 'dark'],
    'the theme selector offers only Light and Dark');

assert.match(html, /<html[^>]*data-theme="light"/,
    'the document declares the light theme as its initial state');
assert.match(html, /thuna:communication-preferences/,
    'the saved theme is read before the page paints');

const css = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');
assert.match(css, /:root\[data-theme="dark"\]/,
    'dark theme tokens are defined');
assert.match(css, /--color-background:\s*#000000/i,
    'the dark theme uses a black canvas');
assert.match(css, /--color-card:\s*#121212/i,
    'the dark theme uses charcoal cards');
assert.match(css, /--color-accent:\s*#22D3EE/i,
    'the dark theme uses aqua accents');
assert.match(css, /:root\[data-theme="dark"\]\s+\.lab-report\s+svg\s+rect\[fill="#fbfdff"\]/,
    'generated report charts adapt to the dark theme');

// ---- Live output: language switching with an existing result ------------

const result = {
    gesture: 'FOOD',
    recognized: true,
    message: 'I NEED FOOD',
    confidence: 0.91
};

const expectedMessages = {
    en: 'I NEED FOOD',
    ml: 'എനിക്ക് ഭക്ഷണം വേണം',
    hi: 'मुझे खाना चाहिए',
    ta: 'எனக்கு உணவு வேண்டும்'
};

// The same displayed result is re-rendered for each language, exactly as the
// UI does when Preferred language changes without a new gesture.
for (const language of LANGUAGES) {
    const view = liveOutput.buildLiveOutput({ result, language });
    assert.equal(view.communicationText, expectedMessages[language],
        `an already displayed FOOD result updates to ${language}`);
    assert.equal(view.message, expectedMessages[language]);
    assert.equal(view.language, language);
    assert.equal(view.recognized, true);
}

// Switching back and forth must not leave a stale cached string.
const firstView = liveOutput.buildLiveOutput({ result, language: 'ml' });
const secondView = liveOutput.buildLiveOutput({ result, language: 'ta' });
const thirdView = liveOutput.buildLiveOutput({ result, language: 'en' });
assert.equal(firstView.communicationText, expectedMessages.ml);
assert.equal(secondView.communicationText, expectedMessages.ta);
assert.equal(thirdView.communicationText, expectedMessages.en);
assert.notEqual(firstView.communicationText, secondView.communicationText);

// Every gesture keeps its English name in the interface, while its
// communication message follows the selected language.
for (const gesture of GESTURES) {
    const gestureResult = { gesture, recognized: true, message: 'stale English text' };
    for (const language of LANGUAGES) {
        const view = liveOutput.buildLiveOutput({
            result: gestureResult,
            language
        });
        assert.equal(view.gestureLabel, messages.getLabel(gesture, 'en'),
            `${gesture} name stays English when the language is ${language}`);
        assert.equal(view.labelLang, 'en-IN',
            `${gesture} name is tagged as English`);
        assert.equal(view.communicationText, messages.getMessage(gesture, language),
            `${gesture} message updates to ${language}`);
        assert.equal(view.textLang, messages.getLanguage(language).bcp47,
            `${gesture} message is tagged with the speech language`);
        assert.notEqual(view.communicationText, 'stale English text',
            `${gesture} never reuses the classifier's stale message`);
    }
}

// Text output switched off shows an English interface notice, not a
// translated status line.
for (const language of LANGUAGES) {
    const view = liveOutput.buildLiveOutput({
        result,
        language,
        textEnabled: false
    });
    assert.equal(view.communicationText,
        messages.getStatus('TEXT_DISABLED', 'en'),
        'the text-disabled notice stays English');
    assert.equal(view.textLang, 'en-IN');
}

// Waiting and rejected states are interface notices, so they stay English.
for (const language of LANGUAGES) {
    const waiting = liveOutput.buildLiveOutput({ result: null, language });
    assert.equal(waiting.empty, true);
    assert.equal(waiting.gestureLabel, '--');
    assert.equal(waiting.communicationText,
        messages.getStatus('WAITING', 'en'),
        'the waiting notice stays English');
    assert.equal(waiting.textLang, 'en-IN');

    const ignored = liveOutput.buildLiveOutput({
        result: { recognized: false, ignored: true },
        language
    });
    assert.equal(ignored.communicationText,
        messages.getStatus('IGNORED', 'en'),
        'the ignored notice stays English');

    const notRecognised = liveOutput.buildLiveOutput({
        result: { recognized: false, ignored: false },
        language
    });
    assert.equal(notRecognised.communicationText,
        messages.getStatus('NOT_RECOGNISED', 'en'),
        'the not-recognised notice stays English');
    assert.equal(notRecognised.gestureLabel, liveOutput.UNRECOGNISED_LABEL);
}

// Gestures without a translation keep the classifier message rather than
// showing a generic "unavailable" sentence.
const unknown = liveOutput.communicationMessage(
    { gesture: 'FUTURE_GESTURE', message: 'Classifier sentence' },
    'ml'
);
assert.equal(unknown, 'Classifier sentence');

const unknownView = liveOutput.buildLiveOutput({
    result: { gesture: 'FUTURE_GESTURE', recognized: true, message: 'Classifier sentence' },
    language: 'ml'
});
assert.equal(unknownView.gestureLabel, 'FUTURE_GESTURE',
    'unknown gesture labels keep the canonical raw ID');
assert.equal(unknownView.communicationText, 'Classifier sentence');

// ---- Wiring guards ------------------------------------------------------

const script = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
assert.match(script, /applyTheme\(preferences\.theme\)/,
    'the stored theme is applied to the document');
assert.match(script, /updatePreferences\(\{\s*theme:\s*normaliseTheme/,
    'changing the theme selector saves the preference');
assert.match(script, /renderLiveOutput\(\)/,
    'the live panel is re-rendered after preference changes');

// Interface language guards: labels, movement names, descriptions and status
// notices request the English pack explicitly; only the communication message
// uses preferences.language.
assert.match(script, /const UI_LANGUAGE = "en"/,
    'the interface has a single English UI language');
assert.match(script, /getUiText\(key, UI_LANGUAGE\)/,
    'interface labels always resolve in English');
assert.match(script, /displayGestureLabel\(/,
    'movement names resolve via displayGestureLabel (English UI)');
assert.match(script, /getDescription\(gestureId, UI_LANGUAGE\)/,
    'movement descriptions always resolve in English');
assert.match(script, /getStatus\(key, UI_LANGUAGE\)/,
    'status notices always resolve in English');
assert.match(script, /getMessage\(gestureId, preferences\.language\)/,
    'communication messages still use the selected language');
assert.match(script, /lang:\s*meta\.bcp47/,
    'speech uses the selected language voice');
assert.match(script, /document\.documentElement\.lang = UI_LANGUAGE/,
    'the document language stays English');

console.log('Theme and live output tests passed.');
