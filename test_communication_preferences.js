'use strict';

const assert = require('node:assert/strict');
const messages = require('./messages');
const preferencesModule = require('./recognition/communicationPreferences');
const speech = require('./recognition/speech');

function memoryStorage(initial) {
    const data = Object.assign({}, initial || {});
    return {
        getItem: (key) => (Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null),
        setItem: (key, value) => { data[key] = String(value); },
        removeItem: (key) => { delete data[key]; },
        dump: () => Object.assign({}, data)
    };
}

function voice(name, lang, extra) {
    return Object.assign({ name, lang, default: false, localService: true }, extra || {});
}

// ---- Translation tables -------------------------------------------------

const expected = {
    YES: { en: 'YES', ml: 'അതെ', hi: 'हाँ', ta: 'ஆம்' },
    NO: { en: 'NO', ml: 'ഇല്ല', hi: 'नहीं', ta: 'இல்லை' },
    FOOD: {
        en: 'I NEED FOOD',
        ml: 'എനിക്ക് ഭക്ഷണം വേണം',
        hi: 'मुझे खाना चाहिए',
        ta: 'எனக்கு உணவு வேண்டும்'
    },
    WASHROOM: {
        en: 'I NEED TO USE THE WASHROOM',
        ml: 'എനിക്ക് ശൗചാലയത്തിൽ പോകണം',
        hi: 'मुझे शौचालय जाना है',
        ta: 'எனக்கு கழிப்பறைக்குச் செல்ல வேண்டும்'
    },
    HELP: {
        en: 'I NEED HELP',
        ml: 'എനിക്ക് സഹായം വേണം',
        hi: 'मुझे मदद चाहिए',
        ta: 'எனக்கு உதவி வேண்டும்'
    }
};

const expectedLabels = {
    YES: { en: 'YES', ml: 'അതെ', hi: 'हाँ', ta: 'ஆம்' },
    NO: { en: 'NO', ml: 'ഇല്ല', hi: 'नहीं', ta: 'இல்லை' },
    FOOD: { en: 'FOOD', ml: 'ഭക്ഷണം', hi: 'खाना', ta: 'உணவு' },
    WASHROOM: { en: 'WASHROOM', ml: 'ശൗചാലയം', hi: 'शौचालय', ta: 'கழிப்பறை' },
    HELP: { en: 'HELP', ml: 'സഹായം', hi: 'मदद', ta: 'உதவி' }
};

const expectedDescriptions = {
    YES: {
        en: 'Wrist movement representing agreement.',
        ml: 'കൈത്തണ്ട മുകളിലേക്കും താഴേക്കും ചലിപ്പിക്കുമ്പോൾ യോജിപ്പ് അറിയിക്കുന്നു.',
        hi: 'सहमति के लिए कलाई को ऊपर-नीचे हिलाएँ।',
        ta: 'ஒப்புதலைக் காட்ட கைமணிக்கட்டை மேலும் கீழும் அசைக்கவும்.'
    },
    NO: {
        en: 'Side-to-side wrist movement representing disagreement.',
        ml: 'കൈത്തണ്ട ഇടത്തോട്ടും വലത്തോട്ടും ചലിപ്പിക്കുമ്പോൾ വിയോജിപ്പ് അറിയിക്കുന്നു.',
        hi: 'असहमति के लिए कलाई को दाएँ-बाएँ हिलाएँ।',
        ta: 'மறுப்பைக் காட்ட கைமணிக்கட்டை இடமிருந்து வலமாக அசைக்கவும்.'
    },
    FOOD: {
        en: 'Two to four quick repeated up-and-down wrist movements (three is the natural target).',
        ml: 'രണ്ട് മുതൽ നാല് വരെ വേഗത്തിലുള്ള മുകളിലേക്കും താഴേക്കുമുള്ള കൈത്തണ്ട ചലനങ്ങൾ (മൂന്ന് സ്വാഭാവിക ലക്ഷ്യം).',
        hi: 'दो से चार बार तेज़ी से कलाई को ऊपर-नीचे हिलाएँ (तीन बार सबसे स्वाभाविक है)।',
        ta: 'இரண்டு முதல் நான்கு முறை வேகமாக கைமணிக்கட்டை மேலும் கீழும் அசைக்கவும் (மூன்று முறை இயல்பானது).'
    },
    WASHROOM: {
        en: 'One complete circular wrist movement.',
        ml: 'ഒരു പൂർണ്ണ വൃത്താകൃതിയിലുള്ള കൈത്തണ്ട ചലനം.',
        hi: 'कलाई से एक पूरा गोल घेरा बनाएँ।',
        ta: 'கைமணிக்கட்டால் ஒரு முழு வட்டமாக அசைக்கவும்.'
    },
    HELP: {
        en: 'Two distinct gentle wrist taps.',
        ml: 'രണ്ട് വ്യക്തമായ ലഘുവായ കൈത്തണ്ട തട്ടുകൾ.',
        hi: 'कलाई से दो हल्की और स्पष्ट थपकियाँ दें।',
        ta: 'கைமணிக்கட்டால் இரண்டு தெளிவான மெதுவான தட்டல்கள்.'
    }
};

for (const [gesture, byLanguage] of Object.entries(expected)) {
    for (const [language, text] of Object.entries(byLanguage)) {
        assert.equal(messages.getMessage(gesture, language), text,
            `${gesture} in ${language}`);
    }
}

for (const [gesture, byLanguage] of Object.entries(expectedLabels)) {
    for (const [language, text] of Object.entries(byLanguage)) {
        assert.equal(messages.getLabel(gesture, language), text,
            `${gesture} label in ${language}`);
    }
}

for (const [gesture, byLanguage] of Object.entries(expectedDescriptions)) {
    for (const [language, text] of Object.entries(byLanguage)) {
        assert.equal(messages.getDescription(gesture, language), text,
            `${gesture} description in ${language}`);
    }
}

// Every supported gesture must be complete in every language pack. This is
// the regression guard for the partial translations that left some strings
// in English while others were translated.
const GESTURES = Object.keys(expected);
for (const language of ['en', 'ml', 'hi', 'ta']) {
    for (const gesture of GESTURES) {
        for (const [field, lookup] of [
            ['message', () => messages.getMessage(gesture, language)],
            ['label', () => messages.getLabel(gesture, language)],
            ['description', () => messages.getDescription(gesture, language)]
        ]) {
            const value = lookup();
            assert.equal(typeof value, 'string', `${gesture} ${field} in ${language}`);
            assert.ok(value.trim().length > 0,
                `${gesture} ${field} in ${language} must not be empty`);
        }
    }
}

// Regional packs must not silently fall back to English. Because the
// resolver falls back to English, a plain comparison would pass; checking
// the stored pack content directly catches a missing regional string.
for (const language of ['ml', 'hi', 'ta']) {
    const pack = messages.packs[language];
    const sections = {
        messages: pack.messages,
        gestureLabels: pack.gestureLabels,
        descriptions: pack.descriptions,
        status: pack.status
    };
    for (const [section, entries] of Object.entries(sections)) {
        for (const [key, text] of Object.entries(entries)) {
            assert.equal(typeof text, 'string', `${language}.${section}.${key}`);
            assert.ok(!/[A-Za-z]/.test(text),
                `${language}.${section}.${key} must not contain English: ${text}`);
        }
    }
    assert.ok(!/[A-Za-z]/.test(pack.testSpeech),
        `${language}.testSpeech must not contain English`);
}

assert.equal(messages.getDescription('food', 'Malayalam'),
    expectedDescriptions.FOOD.ml, 'gesture description lookup is case-insensitive');
assert.equal(messages.getDescription('HELP', 'ta-IN'),
    expectedDescriptions.HELP.ta, 'gesture description lookup accepts BCP-47 tags');
assert.equal(messages.getDescription('NOT_A_GESTURE', 'ml'), messages.FALLBACK_MESSAGE,
    'unknown gesture descriptions return the generic fallback');
assert.equal(messages.getDescription('', 'ml'), messages.FALLBACK_MESSAGE,
    'empty gesture descriptions return the generic fallback');
assert.equal(messages.getDescription('FUTURE_GESTURE', 'ml'), messages.FALLBACK_MESSAGE,
    'a gesture missing from English has no description fallback');
assert.equal(messages.hasDescription('WASHROOM'), true);
assert.equal(messages.hasDescription('FUTURE_GESTURE'), false);
assert.equal(messages.getLanguage('Malayalam').descriptions.HELP,
    expectedDescriptions.HELP.ml, 'language metadata exposes movement descriptions');
assert.equal(messages.getLanguage('Tamil').descriptions.FOOD,
    expectedDescriptions.FOOD.ta, 'language metadata exposes movement descriptions');

assert.equal(messages.getLabel('food', 'Malayalam'), expectedLabels.FOOD.ml,
    'gesture label lookup is case-insensitive');
assert.equal(messages.getLabel('WASHROOM', 'ta-IN'), expectedLabels.WASHROOM.ta,
    'gesture label lookup accepts BCP-47 tags');
assert.equal(messages.getLabel('FUTURE_GESTURE', 'ml'), 'FUTURE_GESTURE',
    'unknown gesture labels fall back to the raw ID');
assert.equal(messages.getLabel('', 'ml'), messages.FALLBACK_MESSAGE,
    'empty gesture labels return the generic fallback');
assert.equal(messages.hasLabel('FOOD'), true);
assert.equal(messages.hasLabel('EXPERIMENTAL_WRIST_CONE'), false);
assert.equal(messages.hasLabel(''), false);
assert.equal(messages.getTestSpeech('Malayalam'), expected.FOOD.ml,
    'test-speech text is translated');
assert.equal(messages.getTestSpeech('Tamil'), expected.FOOD.ta);
assert.equal(messages.getLanguage('Malayalam').gestureLabels.FOOD, 'ഭക്ഷണം',
    'language metadata exposes short gesture labels');
assert.equal(messages.getLanguage('Hindi').testSpeech, expected.FOOD.hi,
    'language metadata exposes translated test-speech text');

assert.equal(messages.getMessage('food', 'Malayalam'), expected.FOOD.ml,
    'gesture IDs are case-insensitive');
assert.equal(messages.getMessage('YES', 'ml-IN'), expected.YES.ml,
    'BCP-47 tags resolve to their language pack');
assert.equal(messages.getMessage('HELP', 'Tamil'), expected.HELP.ta,
    'language names resolve to their language pack');
assert.equal(messages.getMessage('HELP', 'unknown-language'), expected.HELP.en,
    'an unknown language falls back to English');
assert.equal(messages.getMessage('NOT_A_GESTURE', 'ml'), messages.FALLBACK_MESSAGE,
    'an unknown gesture ID returns the generic fallback');
assert.equal(messages.getMessage('', 'ml'), messages.FALLBACK_MESSAGE,
    'an empty gesture ID returns the generic fallback');
assert.equal(messages.getStatus('WAITING', 'ml'), 'ഒരു ആംഗ്യത്തിനായി കാത്തിരിക്കുന്നു...',
    'status messages are translated');
assert.equal(messages.getStatus('NOT_A_STATUS', 'ml'), '',
    'unknown status keys are empty');
assert.equal(messages.getLanguage('Malayalam').bcp47, 'ml-IN');
assert.equal(messages.getLanguage('Hindi').nativeName, 'हिन्दी');
assert.equal(messages.getLanguage('Tamil').code, 'ta');

// ---- Preference normalisation and persistence --------------------------

assert.deepEqual(preferencesModule.normalisePreferences({}), {
    language: 'en',
    theme: 'light',
    speechEnabled: true,
    textEnabled: true,
    rate: 0.95,
    voiceName: ''
});

assert.equal(preferencesModule.normalisePreferences({ language: 'Malayalam' }).language, 'ml');
assert.equal(preferencesModule.normalisePreferences({ theme: 'dark' }).theme, 'dark');
assert.equal(preferencesModule.normalisePreferences({ theme: 'DARK' }).theme, 'dark');
assert.equal(preferencesModule.normalisePreferences({ theme: 'sepia' }).theme, 'light');
assert.equal(preferencesModule.normaliseTheme(undefined), 'light');
assert.equal(preferencesModule.normalisePreferences({ rate: 99 }).rate, 2);
assert.equal(preferencesModule.normalisePreferences({ rate: -1 }).rate, 0.5);
assert.equal(preferencesModule.normalisePreferences({ rate: 'fast' }).rate, 0.95);
assert.equal(preferencesModule.normalisePreferences({ speechEnabled: false }).speechEnabled, false);
assert.equal(preferencesModule.normalisePreferences({ textEnabled: false }).textEnabled, false);

const storage = memoryStorage();
const store = preferencesModule.createStore(storage);
assert.equal(store.hasStored(), false, 'fresh storage has no preferences');
store.set({ language: 'Malayalam', speechEnabled: false, textEnabled: false, rate: 1.22 });
assert.equal(store.hasStored(), true);

const restored = preferencesModule.createStore(storage);
assert.deepEqual(restored.get(), {
    language: 'ml',
    theme: 'light',
    speechEnabled: false,
    textEnabled: false,
    rate: 1.22,
    voiceName: ''
}, 'preferences survive a restart');

// Changing the theme must not reset language or speech settings.
restored.set({ theme: 'dark' });
assert.equal(restored.get().theme, 'dark');
assert.equal(restored.get().language, 'ml', 'theme changes keep the language');
assert.equal(restored.get().speechEnabled, false, 'theme changes keep speech settings');
assert.equal(restored.get().rate, 1.22, 'theme changes keep the speech rate');

// Stored preferences from older builds do not contain a theme. They migrate
// to the light default without losing any other saved setting.
const legacyStorage = memoryStorage({
    [preferencesModule.STORAGE_KEY]: JSON.stringify({
        language: 'Tamil',
        speechEnabled: false,
        textEnabled: true,
        rate: 1.4,
        voiceName: 'Microsoft Valluvar'
    })
});
const migrated = preferencesModule.createStore(legacyStorage).get();
assert.equal(migrated.theme, 'light', 'old preferences migrate to the light theme');
assert.equal(migrated.language, 'ta');
assert.equal(migrated.speechEnabled, false);
assert.equal(migrated.rate, 1.4);
assert.equal(migrated.voiceName, 'Microsoft Valluvar');

const corruptStorage = memoryStorage({
    [preferencesModule.STORAGE_KEY]: '{not valid json'
});
assert.equal(preferencesModule.loadPreferences(corruptStorage).language, 'en',
    'corrupt stored preferences fall back to defaults');

// ---- Voice selection ----------------------------------------------------

const voices = [
    voice('Microsoft David', 'en-US', { default: true }),
    voice('Microsoft Lekha', 'ml-IN'),
    voice('Microsoft Ravi', 'ml-IN', { default: true }),
    voice('Microsoft Heera', 'hi-IN'),
    voice('Microsoft Valluvar', 'ta-IN')
];

assert.equal(speech.voiceMatchesLanguage(voices[1], 'ml-IN'), true);
assert.equal(speech.voiceMatchesLanguage(voices[1], 'ml'), true);
assert.equal(speech.voiceMatchesLanguage(voices[0], 'ml-IN'), false);
assert.equal(speech.selectVoice(voices, 'ml-IN', 'Microsoft Lekha').name, 'Microsoft Lekha');
assert.equal(speech.selectVoice(voices, 'ml-IN').name, 'Microsoft Ravi',
    'the system default matching voice is preferred');
assert.equal(speech.selectVoice(voices, 'hi-IN').name, 'Microsoft Heera');
assert.equal(speech.selectVoice(voices, 'ta-IN').name, 'Microsoft Valluvar');
assert.equal(speech.selectVoice(voices, 'en-IN').name, 'Microsoft David');
assert.equal(speech.selectVoice(voices, 'fr-FR'), null,
    'no unrelated voice is returned when the language is missing');
assert.equal(speech.selectVoice([], 'ml-IN'), null);
assert.equal(speech.LANGUAGE_CODES.ml, 'ml-IN');
assert.equal(speech.LANGUAGE_CODES.hi, 'hi-IN');
assert.equal(speech.LANGUAGE_CODES.ta, 'ta-IN');
assert.equal(speech.LANGUAGE_CODES.en, 'en-IN');

// Switching language in the store immediately affects labels and messages.
store.set({ language: 'Tamil' });
assert.equal(messages.getLabel('FOOD', store.get().language), 'உணவு');
assert.equal(messages.getMessage('FOOD', store.get().language), 'எனக்கு உணவு வேண்டும்');
assert.equal(messages.getDescription('FOOD', store.get().language),
    expectedDescriptions.FOOD.ta);
store.set({ language: 'Hindi' });
assert.equal(messages.getLabel('HELP', store.get().language), 'मदद');
assert.equal(messages.getMessage('HELP', store.get().language), 'मुझे मदद चाहिए');
assert.equal(messages.getDescription('HELP', store.get().language),
    expectedDescriptions.HELP.hi);
store.set({ language: 'Malayalam' });
assert.equal(messages.getLabel('WASHROOM', store.get().language), 'ശൗചാലയം');
assert.equal(messages.getMessage('WASHROOM', store.get().language),
    expected.WASHROOM.ml);
assert.equal(messages.getDescription('WASHROOM', store.get().language),
    expectedDescriptions.WASHROOM.ml);
store.set({ language: 'English' });
assert.equal(messages.getLabel('YES', store.get().language), 'YES');
assert.equal(messages.getMessage('YES', store.get().language), 'YES');
assert.equal(messages.getDescription('YES', store.get().language),
    expectedDescriptions.YES.en);

// ---- Speech controller: overlap prevention and warnings -----------------

class FakeUtterance {
    constructor(text) {
        this.text = text;
        this.lang = '';
        this.voice = null;
        this.rate = 1;
        this.onend = null;
        this.onerror = null;
    }

    finish() {
        if (typeof this.onend === 'function') this.onend();
    }
}

const synth = {
    spoken: [],
    cancelCount: 0,
    getVoices() { return voices; },
    speak(utterance) { this.spoken.push(utterance); },
    cancel() { this.cancelCount += 1; }
};

const controller = speech.createSpeechController({ synthesis: synth, Utterance: FakeUtterance });
const first = controller.speak({ text: 'എനിക്ക് ഭക്ഷണം വേണം', lang: 'ml-IN', rate: 0.95 });
assert.equal(first.spoken, true);
assert.equal(synth.spoken.length, 1);
assert.equal(synth.spoken[0].voice.name, 'Microsoft Ravi');
assert.equal(synth.spoken[0].lang, 'ml-IN');

const second = controller.speak({ text: 'അതെ', lang: 'ml-IN', rate: 1.2 });
assert.equal(second.spoken, true);
assert.equal(synth.cancelCount, 1, 'a repeated gesture cancels the previous utterance');
assert.equal(synth.spoken.length, 2, 'only the new utterance is queued');

// The first utterance ending must not clear the second one.
synth.spoken[0].finish();
assert.equal(controller.isSpeaking(), true);
synth.spoken[1].finish();
assert.equal(controller.isSpeaking(), false);

const clamped = controller.speak({ text: 'അതെ', lang: 'ml-IN', rate: 9 });
assert.equal(clamped.spoken, true);
assert.equal(synth.spoken[synth.spoken.length - 1].rate, 2,
    'speech rate is clamped to the supported maximum');

let warned = null;
const englishOnly = {
    spoken: [],
    getVoices() { return [voice('Microsoft David', 'en-US', { default: true })]; },
    speak(utterance) { this.spoken.push(utterance); },
    cancel() {}
};
const missingVoiceController = speech.createSpeechController({
    synthesis: englishOnly,
    Utterance: FakeUtterance
});
const missing = missingVoiceController.speak({
    text: 'എനിക്ക് സഹായം വേണം',
    lang: 'ml-IN',
    onWarn: (detail) => { warned = detail; }
});
assert.equal(missing.spoken, false, 'no utterance is spoken without a matching voice');
assert.equal(missing.reason, 'no-voice');
assert.equal(englishOnly.spoken.length, 0, 'an English voice is never used for Malayalam text');
assert.equal(warned.reason, 'no-voice');

console.log('Communication preference tests passed.');
