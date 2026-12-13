(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('../messages'));
    } else {
        root.thunaCommunicationPreferences = factory(root.thunaMessages);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (messagesModule) {
    'use strict';

    const STORAGE_KEY = 'thuna:communication-preferences';
    const DEFAULT_RATE = 0.95;
    const MIN_RATE = 0.5;
    const MAX_RATE = 2;

    const DEFAULTS = Object.freeze({
        language: 'en',
        theme: 'light',
        speechEnabled: true,
        textEnabled: true,
        rate: DEFAULT_RATE,
        voiceName: ''
    });

    const THEMES = Object.freeze(['light', 'dark']);

    function normaliseTheme(value) {
        const theme = String(value === undefined || value === null ? '' : value)
            .trim()
            .toLowerCase();
        return THEMES.indexOf(theme) !== -1 ? theme : DEFAULTS.theme;
    }

    function clampRate(rate) {
        const value = Number(rate);
        if (!Number.isFinite(value)) return DEFAULT_RATE;
        return Math.max(MIN_RATE, Math.min(MAX_RATE, value));
    }

    function normaliseLanguage(value) {
        if (messagesModule && typeof messagesModule.normaliseLanguage === 'function') {
            return messagesModule.normaliseLanguage(value);
        }
        return DEFAULTS.language;
    }

    function booleanOr(value, fallback) {
        return typeof value === 'boolean' ? value : fallback;
    }

    function normalisePreferences(raw) {
        const source = raw && typeof raw === 'object' ? raw : {};
        return {
            language: normaliseLanguage(source.language),
            theme: normaliseTheme(source.theme),
            speechEnabled: booleanOr(source.speechEnabled, DEFAULTS.speechEnabled),
            textEnabled: booleanOr(source.textEnabled, DEFAULTS.textEnabled),
            rate: clampRate(source.rate),
            voiceName: typeof source.voiceName === 'string' ? source.voiceName : ''
        };
    }

    function hasPreferences(storage) {
        if (!storage || typeof storage.getItem !== 'function') return false;
        try {
            return storage.getItem(STORAGE_KEY) !== null;
        } catch (error) {
            return false;
        }
    }

    function loadPreferences(storage) {
        if (!storage || typeof storage.getItem !== 'function') {
            return normalisePreferences(DEFAULTS);
        }
        try {
            const raw = storage.getItem(STORAGE_KEY);
            if (!raw) return normalisePreferences(DEFAULTS);
            return normalisePreferences(JSON.parse(raw));
        } catch (error) {
            // Corrupt or inaccessible storage must never break communication:
            // fall back to safe defaults.
            return normalisePreferences(DEFAULTS);
        }
    }

    function savePreferences(storage, preferences) {
        const normalised = normalisePreferences(preferences);
        if (storage && typeof storage.setItem === 'function') {
            try {
                storage.setItem(STORAGE_KEY, JSON.stringify(normalised));
            } catch (error) {
                // Locked-down windows may reject storage; the in-memory values
                // still apply for this session.
            }
        }
        return normalised;
    }

    function clearPreferences(storage) {
        if (storage && typeof storage.removeItem === 'function') {
            try {
                storage.removeItem(STORAGE_KEY);
            } catch (error) {
                // Ignore unavailable storage.
            }
        }
        return normalisePreferences(DEFAULTS);
    }

    function createStore(storage) {
        let current = loadPreferences(storage);
        return {
            get: () => Object.assign({}, current),
            set: (patch) => {
                current = savePreferences(storage, Object.assign({}, current, patch || {}));
                return Object.assign({}, current);
            },
            replace: (next) => {
                current = savePreferences(storage, next);
                return Object.assign({}, current);
            },
            reset: () => {
                current = clearPreferences(storage);
                return Object.assign({}, current);
            },
            hasStored: () => hasPreferences(storage)
        };
    }

    return Object.freeze({
        STORAGE_KEY,
        DEFAULTS,
        THEMES,
        DEFAULT_RATE,
        MIN_RATE,
        MAX_RATE,
        clampRate,
        normaliseTheme,
        normalisePreferences,
        hasPreferences,
        loadPreferences,
        savePreferences,
        clearPreferences,
        createStore
    });
}));
