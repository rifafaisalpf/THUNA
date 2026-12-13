(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaSpeech = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const LANGUAGE_CODES = Object.freeze({
        en: 'en-IN',
        ml: 'ml-IN',
        hi: 'hi-IN',
        ta: 'ta-IN',
        English: 'en-IN',
        Malayalam: 'ml-IN',
        Hindi: 'hi-IN',
        Tamil: 'ta-IN'
    });

    const DEFAULT_RATE = 0.95;
    const MIN_RATE = 0.5;
    const MAX_RATE = 2;

    function normaliseTag(value) {
        return String(value === undefined || value === null ? '' : value)
            .trim()
            .replace(/_/g, '-')
            .toLowerCase();
    }

    function primarySubtag(value) {
        return normaliseTag(value).split('-')[0];
    }

    function normaliseRate(rate) {
        const value = Number(rate);
        if (!Number.isFinite(value)) return DEFAULT_RATE;
        return Math.max(MIN_RATE, Math.min(MAX_RATE, value));
    }

    /** True when a system voice speaks the requested language/region. */
    function voiceMatchesLanguage(voice, langTag) {
        if (!voice) return false;
        const target = primarySubtag(langTag);
        if (!target) return false;
        const voiceTag = normaliseTag(voice.lang);
        if (!voiceTag) return false;
        return voiceTag === target || voiceTag.startsWith(target + '-');
    }

    /**
     * Pick an installed voice for the requested language. Returns null when no
     * matching voice exists: callers must warn instead of falling back to an
     * unrelated voice (for example an English voice reading Malayalam text).
     */
    function selectVoice(voices, langTag, preferredName) {
        if (!Array.isArray(voices) || voices.length === 0) return null;
        const matches = voices.filter((voice) => voiceMatchesLanguage(voice, langTag));
        if (matches.length === 0) return null;

        if (preferredName) {
            const preferred = matches.find((voice) => voice.name === preferredName);
            if (preferred) return preferred;
        }

        const exactTag = normaliseTag(langTag);
        const exact = matches.filter((voice) => normaliseTag(voice.lang) === exactTag);
        const pool = exact.length > 0 ? exact : matches;
        const localDefault = pool.find((voice) => voice.default && voice.localService !== false);
        if (localDefault) return localDefault;
        const defaultVoice = pool.find((voice) => voice.default);
        if (defaultVoice) return defaultVoice;
        return pool[0];
    }

    function describeVoice(voice) {
        if (!voice) return 'No matching voice';
        return `${voice.name} (${voice.lang})`;
    }

    /**
     * Small speech wrapper with injectable synthesis/Utterance objects so it can
     * be tested in Node. Only one utterance is active at a time: a new request
     * cancels the previous one, preventing overlapping speech when a gesture
     * repeats quickly.
     */
    function createSpeechController(options) {
        const opts = options || {};
        const synthesis = opts.synthesis || null;
        const Utterance = opts.Utterance || null;
        let current = null;

        function getVoices() {
            if (!synthesis || typeof synthesis.getVoices !== 'function') return [];
            try {
                const voices = synthesis.getVoices();
                return Array.isArray(voices) ? voices : [];
            } catch (error) {
                return [];
            }
        }

        function stop() {
            if (current && synthesis && typeof synthesis.cancel === 'function') {
                try {
                    synthesis.cancel();
                } catch (error) {
                    // Speech engines can throw while shutting down; the text
                    // output remains usable either way.
                }
            }
            current = null;
        }

        function speak(request) {
            const req = request || {};
            const text = String(req.text === undefined || req.text === null ? '' : req.text).trim();
            if (!text) return { spoken: false, reason: 'empty', voice: null };

            if (!synthesis || typeof synthesis.speak !== 'function' || typeof Utterance !== 'function') {
                if (typeof req.onWarn === 'function') {
                    req.onWarn({ reason: 'unsupported', lang: req.lang || null });
                }
                return { spoken: false, reason: 'unsupported', voice: null };
            }

            const lang = req.lang || LANGUAGE_CODES[req.language] || 'en-IN';
            const voice = selectVoice(getVoices(), lang, req.voiceName);
            if (!voice) {
                if (typeof req.onWarn === 'function') {
                    req.onWarn({ reason: 'no-voice', lang });
                }
                return { spoken: false, reason: 'no-voice', voice: null };
            }

            stop();

            let utterance;
            try {
                utterance = new Utterance(text);
            } catch (error) {
                if (typeof req.onWarn === 'function') {
                    req.onWarn({ reason: 'error', lang, error });
                }
                return { spoken: false, reason: 'error', voice: null };
            }

            utterance.lang = voice.lang || lang;
            utterance.voice = voice;
            utterance.rate = normaliseRate(req.rate);

            utterance.onend = function () {
                if (current === utterance) current = null;
                if (typeof req.onEnd === 'function') req.onEnd(utterance);
            };
            utterance.onerror = function (event) {
                if (current === utterance) current = null;
                if (typeof req.onWarn === 'function') {
                    req.onWarn({ reason: 'error', lang, error: event });
                }
            };

            current = utterance;
            try {
                synthesis.speak(utterance);
            } catch (error) {
                current = null;
                if (typeof req.onWarn === 'function') {
                    req.onWarn({ reason: 'error', lang, error });
                }
                return { spoken: false, reason: 'error', voice: null };
            }

            if (typeof req.onStart === 'function') req.onStart(utterance);
            return { spoken: true, reason: null, voice };
        }

        return {
            speak,
            stop,
            getVoices,
            isSpeaking: () => current !== null,
            selectVoiceFor: (langTag, preferredName) => selectVoice(getVoices(), langTag, preferredName)
        };
    }

    function bindVoicesChanged(synthesis, callback) {
        if (!synthesis || typeof callback !== 'function') return function () {};
        if (typeof synthesis.addEventListener === 'function') {
            synthesis.addEventListener('voiceschanged', callback);
            return function () {
                if (typeof synthesis.removeEventListener === 'function') {
                    synthesis.removeEventListener('voiceschanged', callback);
                }
            };
        }
        return function () {};
    }

    return Object.freeze({
        LANGUAGE_CODES,
        DEFAULT_RATE,
        MIN_RATE,
        MAX_RATE,
        normaliseTag,
        primarySubtag,
        normaliseRate,
        voiceMatchesLanguage,
        selectVoice,
        describeVoice,
        createSpeechController,
        bindVoicesChanged
    });
}));
