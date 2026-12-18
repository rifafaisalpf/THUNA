(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaGestureLibrary = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /*
     * Caregiver-authored gesture messages.
     *
     * Recognition still owns the movement -> internal ID mapping
     * (YES, NO, FOOD, WASHROOM, HELP). This module only stores an optional
     * communication output for an ID the classifier already supports. It does
     * not add movements to the classifier and cannot make an unsupported
     * movement recognisable.
     *
     * A gesture with no custom message keeps using its translated built-in
     * message. The caregiver's own sentence is stored exactly as typed and is
     * therefore shown and spoken in every language until it is removed.
     */

    const STORAGE_KEY = 'thuna:gesture-library';
    const VERSION = 1;
    const MAX_GESTURES = 10;
    const MAX_OUTPUT_LENGTH = 200;

    // Fallback order used only when the caller does not provide the list that
    // the recognition system reports. Production callers pass the classifier
    // MESSAGES keys, so this list never silently enables an unsupported
    // movement.
    const DEFAULT_SUPPORTED = Object.freeze(['YES', 'NO', 'FOOD', 'WASHROOM', 'HELP']);

    function normaliseId(value) {
        const raw = String(value === undefined || value === null ? '' : value).trim();
        return raw ? raw.toUpperCase() : '';
    }

    function cleanOutput(value) {
        return String(value === undefined || value === null ? '' : value)
            .replace(/\s+/g, ' ')
            .trim();
    }

    function normaliseSupported(list) {
        const source = Array.isArray(list) && list.length ? list : DEFAULT_SUPPORTED;
        const seen = new Set();
        const supported = [];
        source.forEach((value) => {
            const id = normaliseId(value);
            if (!id || seen.has(id)) return;
            seen.add(id);
            supported.push(id);
        });
        return supported.slice(0, MAX_GESTURES);
    }

    function normaliseAssignments(rawAssignments, supported) {
        const result = {};
        const source = rawAssignments && typeof rawAssignments === 'object' ? rawAssignments : {};
        supported.forEach((id) => {
            const entry = source[id];
            // Legacy/per-language shape: { YES: { en: "..." } }. Keep the
            // English value so an early build's data is not silently lost.
            const value = entry && typeof entry === 'object' ? entry.en : entry;
            const text = cleanOutput(value).slice(0, MAX_OUTPUT_LENGTH);
            if (text) result[id] = text;
        });
        return result;
    }

    function emptyState(supported) {
        return {
            version: VERSION,
            supported: supported.slice(),
            assignments: {}
        };
    }

    function normaliseState(raw, supported) {
        return {
            version: VERSION,
            supported: supported.slice(),
            assignments: normaliseAssignments(raw && raw.assignments, supported)
        };
    }

    function loadState(storage, supported) {
        if (!storage || typeof storage.getItem !== 'function') {
            return emptyState(supported);
        }
        try {
            const raw = storage.getItem(STORAGE_KEY);
            if (!raw) return emptyState(supported);
            return normaliseState(JSON.parse(raw), supported);
        } catch (error) {
            // Corrupt or inaccessible storage must never break live
            // communication; fall back to the built-in messages.
            return emptyState(supported);
        }
    }

    function saveState(storage, state) {
        if (storage && typeof storage.setItem === 'function') {
            try {
                storage.setItem(STORAGE_KEY, JSON.stringify(state));
            } catch (error) {
                // Locked-down windows may reject storage; in-memory values
                // still apply for this session.
            }
        }
        return state;
    }

    function assignmentFor(state, gestureId) {
        const id = normaliseId(gestureId);
        return state && state.assignments && state.assignments[id]
            ? state.assignments[id]
            : '';
    }

    function builtinText(builtinFor, gestureId) {
        if (typeof builtinFor !== 'function') return '';
        return cleanOutput(builtinFor(gestureId)).slice(0, MAX_OUTPUT_LENGTH);
    }

    function effectiveMessage(state, gestureId, builtinFor) {
        const custom = assignmentFor(state, gestureId);
        if (custom) return custom;
        return builtinText(builtinFor, normaliseId(gestureId));
    }

    function findDuplicate(state, gestureId, text, builtinFor) {
        const id = normaliseId(gestureId);
        const needle = cleanOutput(text).toLowerCase();
        if (!needle) return '';
        const ids = state && Array.isArray(state.supported) ? state.supported : [];
        for (let index = 0; index < ids.length; index += 1) {
            const other = ids[index];
            if (other === id) continue;
            const current = effectiveMessage(state, other, builtinFor).toLowerCase();
            if (current && current === needle) return other;
        }
        return '';
    }

    function createGestureLibrary(storage, options) {
        const opts = options || {};
        const supported = normaliseSupported(opts.supportedGestures);
        let state = loadState(storage, supported);

        return {
            storageKey: STORAGE_KEY,
            maxGestures: MAX_GESTURES,
            maxOutputLength: MAX_OUTPUT_LENGTH,
            supported: () => supported.slice(),
            isSupported: (gestureId) => supported.indexOf(normaliseId(gestureId)) !== -1,
            assignment: (gestureId) => assignmentFor(state, gestureId),
            effectiveMessage: (gestureId, builtinFor) =>
                effectiveMessage(state, gestureId, builtinFor),
            list: (builtinFor) => supported.map((id) => {
                const custom = assignmentFor(state, id);
                return {
                    gesture: id,
                    custom,
                    isCustom: Boolean(custom),
                    effective: custom || builtinText(builtinFor, id)
                };
            }),
            overrides: () => {
                const map = {};
                supported.forEach((id) => {
                    const custom = assignmentFor(state, id);
                    if (custom) map[id] = custom;
                });
                return map;
            },
            setAssignment: (gestureId, text, setOptions) => {
                const id = normaliseId(gestureId);
                const setOpts = setOptions || {};
                const custom = cleanOutput(text);
                const builtinFor = setOpts.builtinFor;

                if (supported.indexOf(id) === -1) {
                    return { ok: false, error: 'unsupported', gesture: id };
                }
                if (!custom) {
                    return { ok: false, error: 'empty', gesture: id };
                }
                if (custom.length > MAX_OUTPUT_LENGTH) {
                    return {
                        ok: false,
                        error: 'too-long',
                        gesture: id,
                        maxLength: MAX_OUTPUT_LENGTH
                    };
                }
                const duplicate = findDuplicate(state, id, custom, builtinFor);
                if (duplicate) {
                    return {
                        ok: false,
                        error: 'duplicate',
                        gesture: id,
                        duplicateOf: duplicate
                    };
                }

                state.assignments[id] = custom;
                saveState(storage, state);
                return { ok: true, value: custom, gesture: id };
            },
            removeAssignment: (gestureId) => {
                const id = normaliseId(gestureId);
                const removed = Boolean(state.assignments[id]);
                if (removed) {
                    delete state.assignments[id];
                    saveState(storage, state);
                }
                return { ok: true, removed, gesture: id };
            },
            clear: () => {
                state.assignments = {};
                saveState(storage, state);
                return { ok: true };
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
        VERSION,
        MAX_GESTURES,
        MAX_OUTPUT_LENGTH,
        DEFAULT_SUPPORTED,
        normaliseId,
        cleanOutput,
        normaliseSupported,
        normaliseAssignments,
        normaliseState,
        loadState,
        saveState,
        assignmentFor,
        effectiveMessage,
        findDuplicate,
        createGestureLibrary
    });
}));
