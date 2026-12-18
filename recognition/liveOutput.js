(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('../messages'));
    } else {
        root.thunaLiveOutput = factory(root.thunaMessages);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (messagesModule) {
    'use strict';

    const EMPTY_LABEL = '--';
    const UNRECOGNISED_LABEL = '\u2014';

    // The dashboard interface stays in English. Gesture names and the
    // communication sentence follow the selected language.
    const UI_LANGUAGE = 'en';
    const UI_LANG_TAG = 'en-IN';

    function languageMeta(value) {
        if (messagesModule && typeof messagesModule.getLanguage === 'function') {
            return messagesModule.getLanguage(value);
        }
        return { code: 'en', bcp47: 'en-IN' };
    }

    function statusText(key, fallback) {
        if (messagesModule && typeof messagesModule.getStatus === 'function') {
            const label = messagesModule.getStatus(key, UI_LANGUAGE);
            if (label) return label;
        }
        return fallback;
    }

    function labelFor(gestureId, language) {
        if (messagesModule && typeof messagesModule.getLabel === 'function') {
            return messagesModule.getLabel(gestureId, language);
        }
        return String(gestureId || '');
    }

    function overrideFor(gestureId, overrides) {
        if (!gestureId || !overrides || typeof overrides !== 'object') return '';
        const value = overrides[gestureId];
        return typeof value === 'string' ? value.trim() : '';
    }

    /**
     * Full communication sentence for a recognition result. A caregiver's
     * custom message (passed as an overrides map keyed by canonical gesture
     * ID) wins over the translated built-in sentence. Unknown gesture IDs keep
     * whatever message the classifier produced instead of showing
     * "Message unavailable".
     */
    function communicationMessage(result, language, overrides) {
        if (!result) return '';
        if (result.gesture && messagesModule) {
            if (typeof messagesModule.hasMessage === 'function' &&
                !messagesModule.hasMessage(result.gesture)) {
                return result.message || '';
            }
            return overrideFor(result.gesture, overrides) ||
                messagesModule.getMessage(result.gesture, language);
        }
        return overrideFor(result.gesture, overrides) || result.message || '';
    }

    /**
     * Build the live panel text from canonical recognition data. Nothing is
     * cached: callers invoke this again whenever the language changes, so an
     * already displayed gesture is re-rendered in the new language. Movement
     * names and the communication message follow the selected language; status
     * notices stay English.
     */
    function buildLiveOutput(options) {
        const opts = options || {};
        const result = opts.result || null;
        const language = opts.language;
        const overrides = opts.overrides;
        const textEnabled = opts.textEnabled !== false;
        const meta = languageMeta(language);

        if (!result) {
            return Object.freeze({
                empty: true,
                recognized: false,
                ignored: false,
                language: meta.code,
                lang: meta.bcp47,
                labelLang: UI_LANG_TAG,
                textLang: UI_LANG_TAG,
                gestureLabel: EMPTY_LABEL,
                communicationText: statusText(
                    'WAITING',
                    'Waiting for a gesture...'
                ),
                message: ''
            });
        }

        const recognized = Boolean(result.recognized);
        const gestureLabel = recognized && result.gesture
            ? labelFor(result.gesture, UI_LANGUAGE)
            : UNRECOGNISED_LABEL;

        let communicationText;
        let textLang = UI_LANG_TAG;
        if (recognized) {
            if (textEnabled) {
                communicationText = communicationMessage(result, language, overrides);
                textLang = meta.bcp47;
            } else {
                communicationText = statusText('TEXT_DISABLED', 'Text output is turned off');
            }
        } else {
            communicationText = result.ignored
                ? statusText('IGNORED', 'Movement ignored')
                : statusText('NOT_RECOGNISED', 'Gesture not clear');
        }

        return Object.freeze({
            empty: false,
            recognized,
            ignored: Boolean(result.ignored),
            language: meta.code,
            lang: meta.bcp47,
            labelLang: UI_LANG_TAG,
            textLang,
            gestureLabel,
            communicationText,
            message: recognized ? communicationMessage(result, language, overrides) : ''
        });
    }

    return Object.freeze({
        EMPTY_LABEL,
        UNRECOGNISED_LABEL,
        UI_LANGUAGE,
        UI_LANG_TAG,
        buildLiveOutput,
        communicationMessage
    });
}));
