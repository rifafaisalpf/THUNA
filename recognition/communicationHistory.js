(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaCommunicationHistory = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const STORAGE_KEY = 'thuna:communication-history';
    const MAX_ENTRIES = 100;
    // Duplicate delivery of one event happens within a single tick; a real
    // repeated gesture has a later timestamp. Keep the window small so two
    // intentional repeats are not silently merged.
    const DEDUPE_WINDOW_MS = 250;

    const EVENT_STATUS = Object.freeze({
        RECOGNISED: 'recognized',
        IGNORED: 'ignored',
        NOT_RECOGNISED: 'not_recognised'
    });

    function statusForResult(result) {
        if (!result) return EVENT_STATUS.NOT_RECOGNISED;
        if (result.recognized) return EVENT_STATUS.RECOGNISED;
        if (result.ignored) return EVENT_STATUS.IGNORED;
        return EVENT_STATUS.NOT_RECOGNISED;
    }

    function normaliseStatus(value) {
        return Object.keys(EVENT_STATUS).some((key) => EVENT_STATUS[key] === value)
            ? value
            : EVENT_STATUS.NOT_RECOGNISED;
    }

    function normaliseGesture(value) {
        const raw = String(value === undefined || value === null ? '' : value).trim();
        return raw ? raw.toUpperCase() : null;
    }

    function normaliseEntry(raw) {
        if (!raw || typeof raw !== 'object') return null;
        const at = Number(raw.at);
        if (!Number.isFinite(at)) return null;
        return {
            id: String(raw.id || `${at}-${Math.random().toString(36).slice(2, 8)}`),
            at,
            gesture: normaliseGesture(raw.gesture),
            message: typeof raw.message === 'string' ? raw.message : '',
            status: normaliseStatus(raw.status)
        };
    }

    function entryFromResult(result, now) {
        if (!result || typeof result !== 'object') return null;
        const stamp = Number(result.timestamp);
        const at = Number.isFinite(stamp) ? stamp : Number(now) || Date.now();
        return {
            id: `${at}-${Math.random().toString(36).slice(2, 8)}`,
            at,
            gesture: normaliseGesture(result.gesture),
            message: typeof result.message === 'string' ? result.message : '',
            status: statusForResult(result)
        };
    }

    function signature(entry) {
        if (!entry) return '';
        return [
            entry.status,
            entry.gesture || '',
            entry.message || ''
        ].join('|');
    }

    /**
     * Add an event to a newest-first list. An identical event inside the
     * de-duplication window is ignored, which protects the list from the same
     * recognition event reaching the UI twice through duplicate listeners.
     */
    function appendEntry(entries, entry, options) {
        const opts = options || {};
        const max = Number.isFinite(opts.maxEntries) ? opts.maxEntries : MAX_ENTRIES;
        const windowMs = Number.isFinite(opts.dedupeWindowMs)
            ? opts.dedupeWindowMs
            : DEDUPE_WINDOW_MS;
        const list = Array.isArray(entries) ? entries.slice() : [];
        const normalised = normaliseEntry(entry);
        if (!normalised) return list;

        const newest = list[0];
        if (newest &&
            signature(newest) === signature(normalised) &&
            Math.abs(Number(newest.at) - normalised.at) <= windowMs) {
            return list;
        }

        list.unshift(normalised);
        if (list.length > Math.max(1, max)) list.length = Math.max(1, max);
        return list;
    }

    function loadEntries(storage) {
        if (!storage || typeof storage.getItem !== 'function') return [];
        try {
            const raw = storage.getItem(STORAGE_KEY);
            if (!raw) return [];
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) return [];
            return parsed
                .map(normaliseEntry)
                .filter(Boolean)
                .sort((a, b) => b.at - a.at)
                .slice(0, MAX_ENTRIES);
        } catch (error) {
            // Corrupt history must never block communication.
            return [];
        }
    }

    function saveEntries(storage, entries) {
        const list = Array.isArray(entries)
            ? entries.map(normaliseEntry).filter(Boolean).slice(0, MAX_ENTRIES)
            : [];
        if (storage && typeof storage.setItem === 'function') {
            try {
                storage.setItem(STORAGE_KEY, JSON.stringify(list));
            } catch (error) {
                // Locked-down windows may reject storage; the in-memory list
                // still works for this session.
            }
        }
        return list;
    }

    function clearEntries(storage) {
        if (storage && typeof storage.removeItem === 'function') {
            try {
                storage.removeItem(STORAGE_KEY);
            } catch (error) {
                // Ignore unavailable storage.
            }
        }
        return [];
    }

    function createHistory(storage) {
        let entries = loadEntries(storage);
        return {
            add: (result, now) => {
                const entry = entryFromResult(result, now);
                if (!entry) return Object.assign([], entries);
                entries = appendEntry(entries, entry);
                saveEntries(storage, entries);
                return entries.slice();
            },
            list: () => entries.slice(),
            clear: () => {
                entries = clearEntries(storage);
                return entries.slice();
            },
            hasStored: () => {
                if (!storage || typeof storage.getItem !== 'function') return false;
                try {
                    return storage.getItem(STORAGE_KEY) !== null;
                } catch (error) {
                    return false;
                }
            }
        };
    }

    return Object.freeze({
        STORAGE_KEY,
        MAX_ENTRIES,
        DEDUPE_WINDOW_MS,
        EVENT_STATUS,
        statusForResult,
        normaliseStatus,
        normaliseEntry,
        entryFromResult,
        appendEntry,
        loadEntries,
        saveEntries,
        clearEntries,
        createHistory
    });
}));
