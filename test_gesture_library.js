'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const messages = require('./messages');
const libraryModule = require('./recognition/gestureLibrary');
const liveOutput = require('./recognition/liveOutput');

const ROOT = __dirname;
const SUPPORTED = ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP'];
const builtinEn = (id) => messages.getMessage(id, 'en');
const builtinMl = (id) => messages.getMessage(id, 'ml');

function memoryStorage(initial) {
    const data = Object.assign({}, initial || {});
    return {
        getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
        setItem: (key, value) => { data[key] = String(value); },
        removeItem: (key) => { delete data[key]; },
        dump: () => Object.assign({}, data)
    };
}

function create(storage) {
    return libraryModule.createGestureLibrary(storage, { supportedGestures: SUPPORTED });
}

// ---- Storage contract ---------------------------------------------------

assert.equal(libraryModule.STORAGE_KEY, 'thuna:gesture-library');

const storage = memoryStorage();
let library = create(storage);

assert.deepEqual(library.supported(), SUPPORTED,
    'the recognition-supported movements are selectable');
assert.deepEqual(libraryModule.DEFAULT_SUPPORTED.slice(), SUPPORTED,
    'the fallback list matches the production classifier');
assert.equal(library.isSupported('FOOD'), true);
assert.equal(library.isSupported('food'), true);
assert.equal(library.isSupported('DANCE'), false,
    'an unsupported movement cannot be selected');

// ---- Defaults -----------------------------------------------------------

assert.equal(library.assignment('YES'), '', 'a fresh gesture has no custom message');
assert.equal(library.effectiveMessage('YES', builtinEn), 'YES',
    'without a custom message the translated built-in text is used');
assert.deepEqual(library.overrides(), {}, 'no overrides before anything is saved');

// ---- Saving an assignment ----------------------------------------------

let result = library.setAssignment('FOOD', '  Please   bring water ', { builtinFor: builtinEn });
assert.equal(result.ok, true);
assert.equal(library.assignment('food'), 'Please bring water',
    'IDs are canonical and whitespace is collapsed');
assert.equal(library.effectiveMessage('FOOD', builtinEn), 'Please bring water');
assert.deepEqual(library.overrides(), { FOOD: 'Please bring water' });

// A caregiver-authored sentence is shown as typed in every language.
assert.equal(
    library.effectiveMessage('FOOD', builtinMl),
    'Please bring water',
    'the caregiver sentence does not silently switch to a translated default'
);

// ---- Persistence across a restart --------------------------------------

const restarted = create(storage);
assert.equal(restarted.assignment('FOOD'), 'Please bring water',
    'custom messages persist across application restarts');
assert.deepEqual(restarted.overrides(), { FOOD: 'Please bring water' });

// ---- Live Communication integration ------------------------------------

const customView = liveOutput.buildLiveOutput({
    result: { recognized: true, gesture: 'FOOD' },
    language: 'ml',
    overrides: restarted.overrides()
});
assert.equal(customView.communicationText, 'Please bring water',
    'Live Communication shows the assigned output');
assert.equal(customView.message, 'Please bring water',
    'Speak/Copy source text is the assigned output');
assert.equal(customView.recognized, true);

const builtinView = liveOutput.buildLiveOutput({
    result: { recognized: true, gesture: 'FOOD' },
    language: 'ml'
});
assert.equal(builtinView.communicationText, messages.getMessage('FOOD', 'ml'),
    'without an override the translated built-in message is unchanged');

// ---- Validation ---------------------------------------------------------

result = restarted.setAssignment('HELP', messages.getMessage('YES', 'en'), { builtinFor: builtinEn });
assert.equal(result.ok, false);
assert.equal(result.error, 'duplicate', 'duplicating another movement default is rejected');
assert.equal(result.duplicateOf, 'YES');
assert.equal(restarted.assignment('HELP'), '', 'a rejected message is not stored');

result = restarted.setAssignment('WASHROOM', 'Please bring water', { builtinFor: builtinEn });
assert.equal(result.ok, false);
assert.equal(result.error, 'duplicate', 'duplicating another custom message is rejected');
assert.equal(result.duplicateOf, 'FOOD');

result = restarted.setAssignment('FOOD', 'Please bring water', { builtinFor: builtinEn });
assert.equal(result.ok, true, 'editing a gesture to its own message is allowed');

result = restarted.setAssignment('YES', '   ', { builtinFor: builtinEn });
assert.equal(result.ok, false);
assert.equal(result.error, 'empty', 'an empty output cannot be saved');

result = restarted.setAssignment('DANCE', 'Let us dance', { builtinFor: builtinEn });
assert.equal(result.ok, false);
assert.equal(result.error, 'unsupported',
    'recognition still decides which movements exist');

result = restarted.setAssignment(
    'YES',
    'x'.repeat(libraryModule.MAX_OUTPUT_LENGTH + 1),
    { builtinFor: builtinEn }
);
assert.equal(result.ok, false);
assert.equal(result.error, 'too-long');

// ---- Editing and removing ----------------------------------------------

result = restarted.setAssignment('WASHROOM', 'I need the bathroom please', { builtinFor: builtinEn });
assert.equal(result.ok, true);
assert.equal(restarted.assignment('WASHROOM'), 'I need the bathroom please');

const removal = restarted.removeAssignment('FOOD');
assert.equal(removal.removed, true);
assert.equal(restarted.assignment('FOOD'), '',
    'removing a custom message clears it');
assert.equal(restarted.effectiveMessage('FOOD', builtinEn), messages.getMessage('FOOD', 'en'),
    'removing restores the built-in message');
assert.equal(restarted.removeAssignment('FOOD').removed, false,
    'removing an absent assignment is a safe no-op');

// Removing one gesture leaves the others intact and persisted.
const afterRemoval = create(storage);
assert.equal(afterRemoval.assignment('FOOD'), '');
assert.equal(afterRemoval.assignment('WASHROOM'), 'I need the bathroom please');

// ---- Corrupt and stale storage -----------------------------------------

const corruptStorage = memoryStorage({ 'thuna:gesture-library': '{not valid json' });
const recovered = create(corruptStorage);
assert.deepEqual(recovered.supported(), SUPPORTED);
assert.equal(recovered.assignment('FOOD'), '',
    'corrupt storage falls back to the built-in messages instead of breaking');

const staleStorage = memoryStorage({
    'thuna:gesture-library': JSON.stringify({
        version: 1,
        supported: ['DANCE', 'FOOD'],
        assignments: { DANCE: 'Unsupported', FOOD: 'Stored food', HELP: '   ' }
    })
});
const stale = create(staleStorage);
assert.deepEqual(stale.supported(), SUPPORTED,
    'the supported list always comes from the recognition system');
assert.equal(stale.assignment('DANCE'), '',
    'a stored assignment for a removed movement is ignored');
assert.equal(stale.assignment('FOOD'), 'Stored food');
assert.equal(stale.assignment('HELP'), '',
    'blank stored output is treated as missing');

// ---- Designing for ~8-10 gestures --------------------------------------

const extended = ['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP', 'THIRST', 'PAIN'];
const extendedLibrary = libraryModule.createGestureLibrary(memoryStorage(), {
    supportedGestures: extended
});
assert.deepEqual(extendedLibrary.supported(), extended,
    'the editor follows the supported list rather than hard-coding five cards');
assert.equal(extendedLibrary.supported().length, 7);

const many = Array.from({ length: 15 }, (_, index) => `GESTURE_${index}`);
assert.equal(
    libraryModule.normaliseSupported(many).length,
    libraryModule.MAX_GESTURES,
    'the editor has a safe upper bound for future movements'
);
assert.deepEqual(
    libraryModule.normaliseSupported(['YES', 'yes', 'NO', '', null]),
    ['YES', 'NO'],
    'duplicate and blank IDs are ignored'
);

// ---- Message packs ------------------------------------------------------

const customiseKeys = [
    'GESTURE_CUSTOMISE_LABEL',
    'GESTURE_CUSTOMISE_TITLE',
    'GESTURE_CUSTOMISE_INTRO',
    'GESTURE_MOVEMENT_LABEL',
    'GESTURE_MESSAGE_LABEL',
    'GESTURE_MESSAGE_PLACEHOLDER',
    'GESTURE_SAVE',
    'GESTURE_REMOVE',
    'GESTURE_ASSIGNED_TITLE',
    'GESTURE_CUSTOM_BADGE',
    'GESTURE_DEFAULT_BADGE',
    'GESTURE_EDIT',
    'GESTURE_REMOVE_SHORT',
    'GESTURE_SAVED',
    'GESTURE_REMOVED',
    'GESTURE_EMPTY_ERROR',
    'GESTURE_DUPLICATE_ERROR',
    'GESTURE_UNSUPPORTED_ERROR',
    'GESTURE_TOO_LONG_ERROR',
    'GESTURE_NONE_YET',
    'GESTURE_DEFAULT_HINT',
    'GESTURE_COUNT_LABEL'
];

const english = messages.packs.en.ui;
for (const key of customiseKeys) {
    assert.ok(english[key] && english[key].trim(), `English defines ${key}`);
    for (const language of ['ml', 'hi', 'ta']) {
        const value = messages.packs[language].ui[key];
        assert.ok(value && value.trim(), `${language} defines ${key}`);
        assert.notEqual(value, english[key],
            `${language} does not silently reuse the English ${key}`);
    }
}

// ---- Markup and wiring guards ------------------------------------------

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const script = fs.readFileSync(path.join(ROOT, 'script.js'), 'utf8');
const style = fs.readFileSync(path.join(ROOT, 'style.css'), 'utf8');

for (const id of [
    'gestureCustomise',
    'gestureLibraryCount',
    'gestureAssignmentForm',
    'gestureAssignmentSelect',
    'gestureAssignmentInput',
    'gestureAssignmentSave',
    'gestureAssignmentRemove',
    'gestureAssignmentFeedback',
    'gestureAssignmentList',
    'gestureAssignmentEmpty'
]) {
    assert.ok(html.includes(`id="${id}"`), `the Gesture Library page contains #${id}`);
}

assert.ok(html.includes('data-ui="GESTURE_CUSTOMISE_TITLE"'),
    'the customisation heading is translated');
assert.ok(html.includes('data-ui-placeholder="GESTURE_MESSAGE_PLACEHOLDER"'),
    'the input placeholder is translated');

const libraryScript = html.indexOf('recognition/gestureLibrary.js');
const appScript = html.indexOf('script.js');
assert.ok(libraryScript !== -1, 'the gesture library module is loaded');
assert.ok(libraryScript < appScript, 'the library loads before the dashboard script');

assert.match(script, /createGestureLibrary/, 'the dashboard creates the gesture library');
assert.match(script, /overrides: currentGestureOverrides\(\)/,
    'the live panel receives the caregiver overrides');
assert.match(script, /gestureLibrary\.setAssignment/,
    'the save action writes through the gesture library');
assert.match(script, /applyProfileAvatar/,
    'the topbar avatar is updated from the profile name');
assert.match(script, /profileInitial/, 'the avatar uses the first letter of the name');
assert.match(script, /Array\.from\(trimmed\)\[0\]/,
    'the avatar handles multi-code-point names');

assert.match(style, /\.gesture-assignment-row/, 'the assignment rows are styled');
assert.match(style, /\.gesture-assignment-badge\.is-custom/,
    'custom assignments have a visible badge');

console.log('Gesture library customisation tests passed.');
