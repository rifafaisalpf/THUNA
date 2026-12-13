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

    function languageMeta(value) {
        if (messagesModule && typeof messagesModule.getLanguage === 'function') {
            return messagesModule.getLanguage(value);
        }
        return { code: 'en', bcp47: 'en-IN' };
    }

    function statusText(key, language, fallback) {
        if (messagesModule && typeof messagesModule.getStatus === 'function') {
            const translated = messagesModule.getStatus(key, language);
            if (translated) return translated;
        }
        return fallback;
    }

    function labelFor(gestureId, language) {
        if (messagesModule && typeof messagesModule.getLabel === 'function') {
            return messagesModule.getLabel(gestureId, language);
        }
        return String(gestureId || '');
    }

    /**
     * Full communication sentence for a recognition result. Unknown gesture
     * IDs keep whatever message the classifier produced instead of showing
     * "Message unavailable".
     */
    function communicationMessage(result, language) {
        if (!result) return '';
        if (result.gesture && messagesModule) {
            if (typeof messagesModule.hasMessage === 'function' &&
                !messagesModule.hasMessage(result.gesture)) {
                return result.message || '';
            }
            return messagesModule.getMessage(result.gesture, language);
        }
        return result.message || '';
    }

    /**
     * Build the live panel text from canonical recognition data. Nothing is
     * cached: callers invoke this again whenever the language changes, so an
     * already displayed gesture is re-rendered in the new language.
     */
    function buildLiveOutput(options) {
        const opts = options || {};
        const result = opts.result || null;
        const language = opts.language;
        const textEnabled = opts.textEnabled !== false;
        const meta = languageMeta(language);

        if (!result) {
            return Object.freeze({
                empty: true,
                recognized: false,
                ignored: false,
                language: meta.code,
                lang: meta.bcp47,
                gestureLabel: EMPTY_LABEL,
                communicationText: statusText(
                    'WAITING',
                    language,
                    'Waiting for a gesture...'
                ),
                message: ''
            });
        }

        const recognized = Boolean(result.recognized);
        const gestureLabel = recognized && result.gesture
            ? labelFor(result.gesture, language)
            : UNRECOGNISED_LABEL;

        let communicationText;
        if (recognized) {
            communicationText = textEnabled
                ? communicationMessage(result, language)
                : statusText('TEXT_DISABLED', language, 'Text output is turned off');
        } else {
            communicationText = result.ignored
                ? statusText('IGNORED', language, 'Movement ignored')
                : statusText('NOT_RECOGNISED', language, 'Gesture not clear');
        }

        return Object.freeze({
            empty: false,
            recognized,
            ignored: Boolean(result.ignored),
            language: meta.code,
            lang: meta.bcp47,
            gestureLabel,
            communicationText,
            message: recognized ? communicationMessage(result, language) : ''
        });
    }

    return Object.freeze({
        EMPTY_LABEL,
        UNRECOGNISED_LABEL,
        buildLiveOutput,
        communicationMessage
    });
}));
