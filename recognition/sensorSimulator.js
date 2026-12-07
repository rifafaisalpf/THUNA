(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaSensorSimulator = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const SAMPLE_RATE_HZ = 50;
    const SAMPLE_INTERVAL_MS = 1000 / SAMPLE_RATE_HZ;
    const DEG_TO_RAD = Math.PI / 180;

    const FOOD_RADIUS_DEG = 24;
    const FOOD_FREQUENCY_HZ = 0.85;
    const FOOD_TURNS = 2;
    const FOOD_ACTIVE_MS = Math.round((FOOD_TURNS / FOOD_FREQUENCY_HZ) * 1000);

    /**
     * Axis mapping matching hardware/esp32_firmware/esp32_firmware.ino + Arduino reference:
     *   - YES (wrist nod up/down)        -> pitch (gy)
     *   - NO (wrist shake left/right)    -> yaw   (gz)
     *   - I NEED FOOD (2 wrist circles)  -> roll + pitch (gx + gy, 90 deg phase)
     *
     * FOOD is two complete circles in the same direction. FOOD is an
     * anticlockwise alias for the UI; the explicit profiles allow either
     * direction to be tested.
     */
    const GESTURE_PROFILES = {
        IDLE: 'IDLE',
        YES: 'YES',
        NO: 'NO',
        FOOD: 'FOOD',
        FOOD_CLOCKWISE: 'FOOD_CLOCKWISE',
        FOOD_ANTICLOCKWISE: 'FOOD_ANTICLOCKWISE',
        UNCLEAR: 'UNCLEAR'
    };

    function isFoodProfile(gesture) {
        return gesture === GESTURE_PROFILES.FOOD ||
            gesture === GESTURE_PROFILES.FOOD_CLOCKWISE ||
            gesture === GESTURE_PROFILES.FOOD_ANTICLOCKWISE;
    }

    function defaultActiveMs(gesture) {
        if (isFoodProfile(gesture)) return FOOD_ACTIVE_MS;
        if (gesture === GESTURE_PROFILES.UNCLEAR) return 1500;
        return 2000;
    }

    function createSensorSimulator(options) {
        const opts = options || {};
        const intervalMs = opts.intervalMs || SAMPLE_INTERVAL_MS;
        const enableNoise = opts.noise !== false;

        let simulationInterval = null;
        let sequenceTimers = [];
        let currentGesture = GESTURE_PROFILES.IDLE;
        let startTime = Date.now();
        let simTimestamp = 0;

        const listeners = new Set();

        function noise(scale) {
            return enableNoise ? (Math.random() - 0.5) * 2 * scale : 0;
        }

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        /**
         * Generate a deterministic or noisy raw MPU6050 sample at elapsed seconds t.
         * Outputs flat { ax, ay, az, gx, gy, gz, timestamp } matching GET /sensor.
         */
        function generateSampleAt(tSeconds, gesture, timestampMs) {
            const g = gesture || currentGesture;
            let rollDeg = 0;
            let pitchDeg = 0;
            let gx = 0;
            let gy = 0;
            let gz = 0;

            if (g === GESTURE_PROFILES.YES) {
                // 2.5-3 nod cycles around pitch (gy): A = 26 deg, f = 1.25 Hz
                const amp = 26;
                const freq = 1.25;
                const omega = 2 * Math.PI * freq;
                pitchDeg = amp * Math.sin(omega * tSeconds);
                gy = amp * omega * Math.cos(omega * tSeconds);
            } else if (g === GESTURE_PROFILES.NO) {
                // 2.5-3 shake cycles around yaw (gz): A = 26 deg, f = 1.25 Hz
                const amp = 26;
                const freq = 1.25;
                const omega = 2 * Math.PI * freq;
                gz = amp * omega * Math.cos(omega * tSeconds);
            } else if (isFoodProfile(g)) {
                // Two complete circles in roll (gx) + pitch (gy), 90 deg phase.
                // r = 24 deg, f = 0.85 Hz, so two turns take ~2.35 s.
                const clockwise = g === GESTURE_PROFILES.FOOD_CLOCKWISE;
                const sign = clockwise ? -1 : 1;
                const omega = 2 * Math.PI * FOOD_FREQUENCY_HZ;
                rollDeg = FOOD_RADIUS_DEG * Math.cos(omega * tSeconds);
                pitchDeg = sign * FOOD_RADIUS_DEG * Math.sin(omega * tSeconds);
                gx = -FOOD_RADIUS_DEG * omega * Math.sin(omega * tSeconds);
                gy = sign * FOOD_RADIUS_DEG * omega * Math.cos(omega * tSeconds);
            } else if (g === GESTURE_PROFILES.UNCLEAR) {
                // Mixed, irregular motion meant to be rejected by the classifier
                const omega1 = 2 * Math.PI * 1.1;
                const omega2 = 2 * Math.PI * 1.9;
                rollDeg = 18 * Math.sin(omega1 * tSeconds);
                pitchDeg = 16 * Math.sin(omega2 * tSeconds);
                gx = 18 * omega1 * Math.cos(omega1 * tSeconds);
                gy = 16 * omega2 * Math.cos(omega2 * tSeconds);
                gz = 90 * Math.sin(2 * Math.PI * 0.7 * tSeconds);
            }

            // Compute gravity vector (in g) consistent with current roll & pitch
            const rRad = rollDeg * DEG_TO_RAD;
            const pRad = pitchDeg * DEG_TO_RAD;
            const ax = -Math.sin(pRad) + noise(0.004);
            const ay = Math.sin(rRad) * Math.cos(pRad) + noise(0.004);
            const az = Math.cos(rRad) * Math.cos(pRad) + noise(0.004);

            return {
                ax,
                ay,
                az,
                gx: gx + noise(0.25),
                gy: gy + noise(0.25),
                gz: gz + noise(0.25),
                timestamp: typeof timestampMs === 'number' ? timestampMs : Date.now()
            };
        }

        /**
         * Generate a full offline array of samples for deterministic pipeline testing:
         * [pre-still IDLE] -> [active gesture] -> [post-still IDLE].
         */
        function generateSequenceSamples(gesture, config) {
            const cfg = config || {};
            const preStillMs = typeof cfg.preStillMs === 'number' ? cfg.preStillMs : 1000;
            const postStillMs = typeof cfg.postStillMs === 'number' ? cfg.postStillMs : 1200;
            const activeMs = typeof cfg.activeMs === 'number' ? cfg.activeMs : defaultActiveMs(gesture);

            const stepMs = cfg.stepMs || 20;
            const t0 = typeof cfg.startTimestamp === 'number' ? cfg.startTimestamp : 1000;
            const samples = [];
            const totalMs = preStillMs + activeMs + postStillMs;

            for (let elapsed = 0; elapsed <= totalMs; elapsed += stepMs) {
                const ts = t0 + elapsed;
                if (elapsed < preStillMs) {
                    samples.push(generateSampleAt(0, GESTURE_PROFILES.IDLE, ts));
                } else if (elapsed <= preStillMs + activeMs) {
                    const activeSec = (elapsed - preStillMs) / 1000;
                    samples.push(generateSampleAt(activeSec, gesture, ts));
                } else {
                    samples.push(generateSampleAt(0, GESTURE_PROFILES.IDLE, ts));
                }
            }
            return samples;
        }

        function clearSequenceTimers() {
            sequenceTimers.forEach((id) => clearTimeout(id));
            sequenceTimers = [];
        }

        function dispatchSample(sample) {
            listeners.forEach((fn) => fn(sample));
            emitBrowserEvent('thuna:simulator-raw', sample);
        }

        function start() {
            if (simulationInterval !== null) return;
            startTime = Date.now();
            simTimestamp = Date.now();

            simulationInterval = setInterval(() => {
                const now = Date.now();
                const tSec = (now - startTime) / 1000;
                simTimestamp = now;
                dispatchSample(generateSampleAt(tSec, currentGesture, simTimestamp));
            }, intervalMs);
        }

        function stop() {
            clearSequenceTimers();
            if (simulationInterval !== null) {
                clearInterval(simulationInterval);
                simulationInterval = null;
            }
            currentGesture = GESTURE_PROFILES.IDLE;
        }

        function setGesture(gesture) {
            clearSequenceTimers();
            currentGesture = GESTURE_PROFILES[gesture] || GESTURE_PROFILES.IDLE;
            startTime = Date.now();
        }

        /**
         * Run a timed live gesture sequence (IDLE -> gesture -> IDLE) so the
         * recorder arms, captures the movement, and completes classification.
         */
        function triggerSequence(gesture, optionsArg) {
            const optsSeq = optionsArg || {};
            const preStillMs = typeof optsSeq.preStillMs === 'number' ? optsSeq.preStillMs : 1000;
            const activeMs = typeof optsSeq.activeMs === 'number'
                ? optsSeq.activeMs
                : defaultActiveMs(gesture);

            if (simulationInterval === null) {
                start();
            }

            clearSequenceTimers();
            currentGesture = GESTURE_PROFILES.IDLE;
            startTime = Date.now();

            const startTimer = setTimeout(() => {
                currentGesture = GESTURE_PROFILES[gesture] || GESTURE_PROFILES.IDLE;
                startTime = Date.now();
            }, preStillMs);

            const endTimer = setTimeout(() => {
                currentGesture = GESTURE_PROFILES.IDLE;
                startTime = Date.now();
            }, preStillMs + activeMs);

            sequenceTimers.push(startTimer, endTimer);
        }

        function onSample(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }

        return {
            GESTURE_PROFILES,
            start,
            stop,
            setGesture,
            triggerSequence,
            generateSampleAt,
            generateSequenceSamples,
            onSample,
            isRunning: () => simulationInterval !== null,
            getCurrentGesture: () => currentGesture
        };
    }

    const defaultInstance = createSensorSimulator();

    return {
        GESTURE_PROFILES,
        SAMPLE_RATE_HZ,
        FOOD_RADIUS_DEG,
        FOOD_FREQUENCY_HZ,
        FOOD_TURNS,
        FOOD_ACTIVE_MS,
        createSensorSimulator,
        start: defaultInstance.start,
        stop: defaultInstance.stop,
        setGesture: defaultInstance.setGesture,
        triggerSequence: defaultInstance.triggerSequence,
        generateSampleAt: defaultInstance.generateSampleAt,
        generateSequenceSamples: defaultInstance.generateSequenceSamples,
        onSample: defaultInstance.onSample,
        isRunning: defaultInstance.isRunning,
        getCurrentGesture: defaultInstance.getCurrentGesture
    };
}));
