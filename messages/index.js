(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory({
            en: require('./en'),
            ml: require('./ml'),
            hi: require('./hi'),
            ta: require('./ta')
        });
    } else {
        root.thunaMessages = factory({
            en: root.thunaMessagePackEn,
            ml: root.thunaMessagePackMl,
            hi: root.thunaMessagePackHi,
            ta: root.thunaMessagePackTa
        });
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (sourcePacks) {
    'use strict';

    const PACKS = Object.freeze({
        en: sourcePacks.en,
        ml: sourcePacks.ml,
        hi: sourcePacks.hi,
        ta: sourcePacks.ta
    });

    const DEFAULT_LANGUAGE = 'en';
    const FALLBACK_MESSAGE = 'Message unavailable';

    const LANGUAGE_OPTIONS = Object.freeze([
        Object.freeze({ code: 'en', value: 'English', name: 'English', nativeName: 'English', bcp47: 'en-IN' }),
        Object.freeze({ code: 'ml', value: 'Malayalam', name: 'Malayalam', nativeName: 'മലയാളം', bcp47: 'ml-IN' }),
        Object.freeze({ code: 'hi', value: 'Hindi', name: 'Hindi', nativeName: 'हिन्दी', bcp47: 'hi-IN' }),
        Object.freeze({ code: 'ta', value: 'Tamil', name: 'Tamil', nativeName: 'தமிழ்', bcp47: 'ta-IN' })
    ]);

    // Accepts language names, ISO codes and BCP-47 tags so saved profiles from
    // older versions ("Malayalam") and new preferences ("ml") both work.
    const LANGUAGE_ALIASES = Object.freeze({
        english: 'en',
        en: 'en',
        'en-in': 'en',
        'en-gb': 'en',
        'en-us': 'en',
        malayalam: 'ml',
        ml: 'ml',
        'ml-in': 'ml',
        'മലയാളം': 'ml',
        hindi: 'hi',
        hi: 'hi',
        'hi-in': 'hi',
        'हिन्दी': 'hi',
        'हिंदी': 'hi',
        tamil: 'ta',
        ta: 'ta',
        'ta-in': 'ta',
        'தமிழ்': 'ta'
    });

    function normaliseLanguage(value) {
        const raw = String(value === undefined || value === null ? '' : value)
            .trim()
            .toLowerCase();
        if (!raw) return DEFAULT_LANGUAGE;
        if (LANGUAGE_ALIASES[raw]) return LANGUAGE_ALIASES[raw];
        // Handle tags such as "ml-IN-x-custom" or "en_IN".
        const tag = raw.replace(/_/g, '-');
        if (LANGUAGE_ALIASES[tag]) return LANGUAGE_ALIASES[tag];
        const primary = tag.split('-')[0];
        if (LANGUAGE_ALIASES[primary]) return LANGUAGE_ALIASES[primary];
        return DEFAULT_LANGUAGE;
    }

    function getLanguage(value) {
        const code = normaliseLanguage(value);
        const pack = PACKS[code];
        return Object.freeze({
            code,
            value: pack.name,
            name: pack.name,
            nativeName: pack.nativeName,
            bcp47: pack.bcp47,
            messages: pack.messages,
            gestureLabels: pack.gestureLabels || pack.labels,
            labels: pack.labels || pack.gestureLabels,
            descriptions: pack.descriptions || pack.movement,
            testSpeech: pack.testSpeech,
            status: pack.status,
            ui: pack.ui || {}
        });
    }

    function getMessages(value) {
        return PACKS[normaliseLanguage(value)].messages;
    }

    function getStatus(key, value) {
        const name = String(key || '').trim().toUpperCase();
        const pack = PACKS[normaliseLanguage(value)];
        if (name && pack.status[name] !== undefined) return pack.status[name];
        if (name && PACKS[DEFAULT_LANGUAGE].status[name] !== undefined) {
            return PACKS[DEFAULT_LANGUAGE].status[name];
        }
        return '';
    }

    /**
     * Interface labels for the dashboard (for example "Recent communication").
     * Every shipped language defines the same keys; the English pack is only a
     * safety net for a key added to a future build before its translations.
     */
    function getUiText(key, value) {
        const name = String(key || '').trim().toUpperCase();
        if (!name) return '';
        const pack = PACKS[normaliseLanguage(value)];
        const ui = pack.ui || {};
        if (ui[name] !== undefined) return ui[name];
        const english = PACKS[DEFAULT_LANGUAGE].ui || {};
        if (english[name] !== undefined) return english[name];
        return '';
    }

    function hasUiText(key) {
        const name = String(key || '').trim().toUpperCase();
        const english = PACKS[DEFAULT_LANGUAGE].ui || {};
        return Boolean(name && english[name] !== undefined);
    }

    function getMessage(gestureId, value) {
        const name = String(gestureId === undefined || gestureId === null ? '' : gestureId)
            .trim()
            .toUpperCase();
        if (!name) return FALLBACK_MESSAGE;

        const pack = PACKS[normaliseLanguage(value)];
        if (pack.messages[name] !== undefined) return pack.messages[name];

        // A translation can legitimately lag behind a newly added gesture:
        // fall back to the English message for the same gesture ID.
        if (PACKS[DEFAULT_LANGUAGE].messages[name] !== undefined) {
            return PACKS[DEFAULT_LANGUAGE].messages[name];
        }

        return FALLBACK_MESSAGE;
    }

    function hasMessage(gestureId) {
        const name = String(gestureId === undefined || gestureId === null ? '' : gestureId)
            .trim()
            .toUpperCase();
        return Boolean(name && PACKS[DEFAULT_LANGUAGE].messages[name] !== undefined);
    }

    function hasLabel(gestureId) {
        const name = String(gestureId === undefined || gestureId === null ? '' : gestureId)
            .trim()
            .toUpperCase();
        const englishLabels = PACKS[DEFAULT_LANGUAGE].gestureLabels ||
            PACKS[DEFAULT_LANGUAGE].labels || {};
        return Boolean(name && englishLabels[name] !== undefined);
    }

    /**
     * Short gesture name (for example FOOD → ഭക്ഷണം). Falls back to the
     * English label for the same internal ID, then to the raw ID so adding a
     * new gesture does not make the live monitor blank.
     */
    function getLabel(gestureId, value) {
        const raw = String(gestureId === undefined || gestureId === null ? '' : gestureId).trim();
        const name = raw.toUpperCase();
        if (!name) return FALLBACK_MESSAGE;

        const pack = PACKS[normaliseLanguage(value)];
        const labels = pack.gestureLabels || pack.labels || {};
        if (labels[name] !== undefined) return labels[name];
        const englishLabels = PACKS[DEFAULT_LANGUAGE].gestureLabels ||
            PACKS[DEFAULT_LANGUAGE].labels || {};
        if (englishLabels[name] !== undefined) return englishLabels[name];
        return raw;
    }

    /**
     * Physical movement description shown in the gesture library (for example
     * FOOD → the repeated up-and-down wrist movement). Falls back to English
     * for a gesture that has no translation yet.
     */
    function getDescription(gestureId, value) {
        const raw = String(gestureId === undefined || gestureId === null ? '' : gestureId).trim();
        const name = raw.toUpperCase();
        if (!name) return FALLBACK_MESSAGE;

        const pack = PACKS[normaliseLanguage(value)];
        const descriptions = pack.descriptions || pack.movement || {};
        if (descriptions[name] !== undefined) return descriptions[name];

        const english = PACKS[DEFAULT_LANGUAGE].descriptions ||
            PACKS[DEFAULT_LANGUAGE].movement || {};
        if (english[name] !== undefined) return english[name];
        return FALLBACK_MESSAGE;
    }

    function hasDescription(gestureId) {
        const name = String(gestureId === undefined || gestureId === null ? '' : gestureId)
            .trim()
            .toUpperCase();
        const english = PACKS[DEFAULT_LANGUAGE].descriptions ||
            PACKS[DEFAULT_LANGUAGE].movement || {};
        return Boolean(name && english[name] !== undefined);
    }

    function getTestSpeech(value) {
        const pack = PACKS[normaliseLanguage(value)];
        return pack.testSpeech || getMessage('FOOD', value);
    }

    return Object.freeze({
        packs: PACKS,
        translations: PACKS,
        languages: LANGUAGE_OPTIONS,
        LANGUAGE_OPTIONS,
        DEFAULT_LANGUAGE,
        FALLBACK_MESSAGE,
        normaliseLanguage,
        resolveLanguage: normaliseLanguage,
        getLanguage,
        getMessages,
        getMessage,
        getLabel,
        getGestureLabel: getLabel,
        getDescription,
        getGestureDescription: getDescription,
        getTestSpeech,
        getTestSpeechText: getTestSpeech,
        getStatus,
        getUiText,
        hasUiText,
        hasMessage,
        hasLabel,
        hasDescription
    });
}));
