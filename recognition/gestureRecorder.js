(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaGestureRecorder = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;

    const DEFAULT_RECORDER_CONFIG = Object.assign({}, configModule.THUNA_CONFIG.recorder);

    const RECORDER_STATUS = {
        STOPPED: 'STOPPED',
        HOLD_STILL: 'HOLD_STILL',
        READY: 'READY',
        RECORDING: 'RECORDING'
    };

    /**
     * Create a GestureRecorder that detects gesture start/end from
     * SensorProcessor frames using the Arduino reference state machine.
     *
     * START_DPS is configurable. With ADAPTIVE_START enabled, the effective
     * start level is derived from the calibrated resting noise and clamped to
     * MIN_START_DPS..START_DPS, so quiet sensors can use a more sensitive
     * threshold without random movements triggering communication.
     */
    function createGestureRecorder(userConfig) {
        const cfg = Object.assign({}, DEFAULT_RECORDER_CONFIG, userConfig || {});

        let enabled = true;
        let gState = 'IDLE'; // 'IDLE' | 'ACTIVE'
        let isStill = false;
        let armed = false;
        let stillStartMs = 0;
        let gStartMs = 0;
        let lastMoveMs = 0;
        let lastSampleMs = -Infinity;
        let lastStartDps = cfg.START_DPS;
        let cooldownUntil = 0;

        let samples = [];
        let preBuffer = [];
        let lastEmittedStatus = null;

        const recordingListeners = new Set();
        const ignoredListeners = new Set();
        const statusListeners = new Set();

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        function resolveStartDps(frame) {
            if (!cfg.ADAPTIVE_START || !frame || !frame.calibrated ||
                typeof frame.restNoise !== 'number' || frame.restNoise <= 0) {
                return cfg.START_DPS;
            }
            const adaptive = frame.restNoise * cfg.START_NOISE_MULTIPLIER;
            return Math.max(cfg.MIN_START_DPS, Math.min(cfg.START_DPS, adaptive));
        }

        function computeStatus(nowMs) {
            if (!enabled) return RECORDER_STATUS.STOPPED;
            if (gState === 'ACTIVE') return RECORDER_STATUS.RECORDING;
            if (armed && (cooldownUntil === 0 || nowMs > cooldownUntil)) {
                return RECORDER_STATUS.READY;
            }
            return RECORDER_STATUS.HOLD_STILL;
        }

        function notifyStatus(nowMs, force) {
            const next = computeStatus(nowMs);
            if (!force && next === lastEmittedStatus) return;
            lastEmittedStatus = next;
            const payload = {
                status: next,
                enabled,
                sampleCount: samples.length,
                timestamp: nowMs
            };
            statusListeners.forEach((fn) => fn(payload));
            emitBrowserEvent('thuna:gesture-status', payload);
        }

        function toRecorderPoint(frame) {
            // Keep the six raw MPU6050 channels alongside derived orientation so
            // the classifier can measure gyroscope axis dominance live as well.
            const raw = frame.raw || {};
            const gyro = frame.gyro || {};
            const pick = (value, fallback) =>
                typeof value === 'number' && Number.isFinite(value) ? value : fallback;
            return {
                ax: pick(raw.ax, 0),
                ay: pick(raw.ay, 0),
                az: pick(raw.az, 0),
                gx: pick(raw.gx, pick(gyro.x, 0)),
                gy: pick(raw.gy, pick(gyro.y, 0)),
                gz: pick(raw.gz, pick(gyro.z, 0)),
                roll: frame.roll,
                pitch: frame.pitch,
                yaw: frame.yaw,
                motion: frame.motion,
                timestamp: frame.timestamp
            };
        }

        function pushPre(point) {
            preBuffer.push(point);
            if (preBuffer.length > cfg.PRE_ROLL_SAMPLES) {
                preBuffer.shift();
            }
        }

        function startGestureBuffer() {
            samples = preBuffer.slice();
        }

        function addSample(point) {
            if (samples.length < cfg.MAX_SAMPLES) {
                samples.push(point);
            }
        }

        function reset() {
            gState = 'IDLE';
            isStill = false;
            armed = false;
            stillStartMs = 0;
            gStartMs = 0;
            lastMoveMs = 0;
            lastSampleMs = -Infinity;
            lastStartDps = cfg.START_DPS;
            cooldownUntil = 0;
            samples = [];
            preBuffer = [];
            notifyStatus(0, true);
        }

        function setEnabled(nextEnabled) {
            enabled = Boolean(nextEnabled);
            if (!enabled) {
                gState = 'IDLE';
                isStill = false;
                armed = false;
                samples = [];
                preBuffer = [];
            }
            notifyStatus(Date.now(), true);
        }

        function processFrame(frame) {
            if (!enabled || !frame || typeof frame.timestamp !== 'number') {
                return null;
            }

            // Pause recording while user calibration is running.
            if (frame.isCalibrating) {
                if (gState !== 'IDLE' || armed || preBuffer.length > 0) {
                    reset();
                }
                return null;
            }

            const now = frame.timestamp;
            const point = toRecorderPoint(frame);
            const startDps = resolveStartDps(frame);
            lastStartDps = startDps;

            // Handle timestamp reset (e.g., ESP32 reboot).
            if (lastSampleMs !== -Infinity && now < lastSampleMs) {
                reset();
            }

            if (now - lastSampleMs >= cfg.MIN_SAMPLE_INTERVAL_MS) {
                lastSampleMs = now;
                if (gState === 'IDLE') {
                    pushPre(point);
                } else {
                    addSample(point);
                }
            }

            if (gState === 'IDLE') {
                if (frame.motion < cfg.STILL_DPS) {
                    if (!isStill) {
                        isStill = true;
                        stillStartMs = now;
                    }
                    armed = (now - stillStartMs) >= cfg.PRE_STILL_MS;
                } else {
                    isStill = false;
                    if (cooldownUntil !== 0 && now <= cooldownUntil) {
                        armed = false;
                    }
                }

                const cooldownPassed = cooldownUntil === 0 || now > cooldownUntil;
                if (armed && cooldownPassed && frame.motion > startDps) {
                    startGestureBuffer();
                    gState = 'ACTIVE';
                    gStartMs = now;
                    lastMoveMs = now;
                    armed = false;
                }

                notifyStatus(now, false);
                return null;
            }

            // gState === 'ACTIVE'
            if (frame.motion > cfg.STILL_DPS) {
                lastMoveMs = now;
            }

            const idleEnded = (now - lastMoveMs) > cfg.IDLE_MS;
            const maxTimeReached = (now - gStartMs) > cfg.MAX_GESTURE_MS;
            const maxSamplesReached = samples.length >= cfg.MAX_SAMPLES;

            if (idleEnded || maxTimeReached || maxSamplesReached) {
                const recordedSamples = samples;
                const activeDurationMs = lastMoveMs - gStartMs;
                const startMs = gStartMs;
                const endMs = lastMoveMs;

                gState = 'IDLE';
                cooldownUntil = now + cfg.COOLDOWN_MS;
                isStill = true;
                stillStartMs = lastMoveMs;
                armed = false;
                samples = [];

                notifyStatus(now, false);

                if (activeDurationMs >= cfg.MIN_GESTURE_MS) {
                    const recording = {
                        samples: recordedSamples,
                        startMs,
                        endMs,
                        durationMs: activeDurationMs,
                        timestamp: now
                    };
                    recordingListeners.forEach((fn) => fn(recording));
                    emitBrowserEvent('thuna:gesture-recorded', recording);
                    return recording;
                }

                const ignored = {
                    reason: 'ignored: movement too short',
                    durationMs: activeDurationMs,
                    timestamp: now
                };
                ignoredListeners.forEach((fn) => fn(ignored));
                emitBrowserEvent('thuna:gesture-ignored', ignored);
                return null;
            }

            notifyStatus(now, false);
            return null;
        }

        function onRecordingComplete(listener) {
            recordingListeners.add(listener);
            return () => recordingListeners.delete(listener);
        }

        function onIgnored(listener) {
            ignoredListeners.add(listener);
            return () => ignoredListeners.delete(listener);
        }

        function onStatusChange(listener) {
            statusListeners.add(listener);
            return () => statusListeners.delete(listener);
        }

        function getState() {
            return {
                enabled,
                state: gState,
                status: computeStatus(lastSampleMs === -Infinity ? 0 : lastSampleMs),
                armed,
                isStill,
                sampleCount: samples.length,
                startDps: lastStartDps,
                config: Object.assign({}, cfg)
            };
        }

        return {
            RECORDER_STATUS,
            processFrame,
            reset,
            setEnabled,
            onRecordingComplete,
            onIgnored,
            onStatusChange,
            getState
        };
    }

    const defaultInstance = createGestureRecorder();

    if (typeof window !== 'undefined') {
        window.addEventListener('thuna:sensor-processed', (event) => {
            defaultInstance.processFrame(event.detail);
        });
    }

    return {
        RECORDER_STATUS,
        DEFAULT_RECORDER_CONFIG,
        createGestureRecorder,
        defaultRecorder: defaultInstance
    };
}));
