(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(root);
    } else {
        root.thunaSensorProcessor = factory(root);
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function (root) {
    'use strict';

    const configModule = (typeof module === 'object' && module.exports)
        ? require('./config')
        : root.thunaConfig;

    const DEFAULT_PROCESSOR_CONFIG = configModule.THUNA_CONFIG.processor;
    const DEFAULT_ALPHA = DEFAULT_PROCESSOR_CONFIG.ALPHA;
    const DEFAULT_CALIBRATION_SAMPLES = DEFAULT_PROCESSOR_CONFIG.CALIBRATION_SAMPLES;
    const RAD_TO_DEG = 180 / Math.PI;

    function computeAccelAngles(ax, ay, az) {
        const roll = Math.atan2(ay, az) * RAD_TO_DEG;
        const pitch = Math.atan2(-ax, Math.sqrt(ay * ay + az * az)) * RAD_TO_DEG;
        return { roll, pitch };
    }

    /**
     * Create a SensorProcessor instance that performs resting gyro calibration,
     * complementary-filter orientation fusion, motion smoothing, and a resting
     * noise estimate used by the recorder's adaptive start threshold.
     *
     * Axes match the raw ESP32 payload (g, deg/s, millis). No firmware changes.
     */
    function createSensorProcessor(options) {
        const opts = options || {};
        const alpha = typeof opts.alpha === 'number'
            ? opts.alpha
            : DEFAULT_PROCESSOR_CONFIG.ALPHA;

        let gxOff = 0;
        let gyOff = 0;
        let gzOff = 0;
        let restNoise = 0;

        let roll = 0;
        let pitch = 0;
        let yaw = 0;
        let motion = 0;

        let lastTimestamp = null;
        let initialized = false;
        let calibrated = false;

        let calibrating = false;
        let calTarget = DEFAULT_PROCESSOR_CONFIG.CALIBRATION_SAMPLES;
        let calCount = 0;
        let calSumX = 0;
        let calSumY = 0;
        let calSumZ = 0;
        let calSumSqX = 0;
        let calSumSqY = 0;
        let calSumSqZ = 0;

        const listeners = new Set();
        const calibrationListeners = new Set();

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        function resetOrientation() {
            roll = 0;
            pitch = 0;
            yaw = 0;
            motion = 0;
            lastTimestamp = null;
            initialized = false;
        }

        function resetYaw() {
            yaw = 0;
        }

        function getState() {
            return {
                offsets: { gxOff, gyOff, gzOff },
                orientation: { roll, pitch, yaw },
                motion,
                restNoise,
                calibrated,
                calibrating,
                calibrationProgress: calTarget > 0 ? calCount / calTarget : 0
            };
        }

        function notifyCalibration(status) {
            const payload = Object.assign({ status }, getState());
            calibrationListeners.forEach((fn) => fn(payload));
            emitBrowserEvent('thuna:calibration', payload);
        }

        function startCalibration(sampleCount) {
            calTarget = Math.max(1, Number(sampleCount) || DEFAULT_PROCESSOR_CONFIG.CALIBRATION_SAMPLES);
            calCount = 0;
            calSumX = 0;
            calSumY = 0;
            calSumZ = 0;
            calSumSqX = 0;
            calSumSqY = 0;
            calSumSqZ = 0;
            calibrating = true;
            calibrated = false;
            notifyCalibration('started');
        }

        function cancelCalibration() {
            if (!calibrating) return;
            calibrating = false;
            calCount = 0;
            notifyCalibration('cancelled');
        }

        function processSample(raw) {
            if (!raw || typeof raw.ax !== 'number' || typeof raw.timestamp !== 'number') {
                return null;
            }

            if (calibrating) {
                calSumX += raw.gx;
                calSumY += raw.gy;
                calSumZ += raw.gz;
                calSumSqX += raw.gx * raw.gx;
                calSumSqY += raw.gy * raw.gy;
                calSumSqZ += raw.gz * raw.gz;
                calCount += 1;

                if (calCount >= calTarget) {
                    gxOff = calSumX / calCount;
                    gyOff = calSumY / calCount;
                    gzOff = calSumZ / calCount;

                    // Resting noise = std-dev magnitude of the three gyro axes
                    // after removing the calibrated offsets (deg/s).
                    const varX = Math.max(0, calSumSqX / calCount - gxOff * gxOff);
                    const varY = Math.max(0, calSumSqY / calCount - gyOff * gyOff);
                    const varZ = Math.max(0, calSumSqZ / calCount - gzOff * gzOff);
                    restNoise = Math.sqrt(varX + varY + varZ);

                    const initialAngles = computeAccelAngles(raw.ax, raw.ay, raw.az);
                    roll = initialAngles.roll;
                    pitch = initialAngles.pitch;
                    yaw = 0;
                    motion = 0;
                    lastTimestamp = raw.timestamp;
                    initialized = true;

                    calibrating = false;
                    calibrated = true;
                    notifyCalibration('completed');
                } else {
                    notifyCalibration('in_progress');
                }
            }

            const gx = raw.gx - gxOff;
            const gy = raw.gy - gyOff;
            const gz = raw.gz - gzOff;

            // Smoothed motion metric: motion = 0.8 * motion + 0.2 * (|gx|+|gy|+|gz|)
            const instantMotion = Math.abs(gx) + Math.abs(gy) + Math.abs(gz);
            motion = 0.8 * motion + 0.2 * instantMotion;

            const acc = computeAccelAngles(raw.ax, raw.ay, raw.az);

            let dt = 0;
            if (!initialized || lastTimestamp === null) {
                roll = acc.roll;
                pitch = acc.pitch;
                yaw = 0;
                initialized = true;
                lastTimestamp = raw.timestamp;
            } else {
                dt = (raw.timestamp - lastTimestamp) / 1000;
                lastTimestamp = raw.timestamp;

                if (dt > 0 && dt <= 0.5) {
                    roll = alpha * (roll + gx * dt) + (1 - alpha) * acc.roll;
                    pitch = alpha * (pitch + gy * dt) + (1 - alpha) * acc.pitch;
                    yaw += gz * dt;
                } else {
                    // Re-anchor roll/pitch after timing gaps or clock resets.
                    roll = acc.roll;
                    pitch = acc.pitch;
                    dt = 0;
                }
            }

            const frame = {
                timestamp: raw.timestamp,
                dt,
                raw,
                gyro: { x: gx, y: gy, z: gz },
                restNoise,
                roll,
                pitch,
                yaw,
                motion,
                calibrated,
                isCalibrating: calibrating,
                calibrationProgress: calibrating && calTarget > 0
                    ? calCount / calTarget
                    : (calibrated ? 1 : 0)
            };

            listeners.forEach((fn) => fn(frame));
            emitBrowserEvent('thuna:sensor-processed', frame);
            return frame;
        }

        function onProcessed(listener) {
            listeners.add(listener);
            return () => listeners.delete(listener);
        }

        function onCalibration(listener) {
            calibrationListeners.add(listener);
            return () => calibrationListeners.delete(listener);
        }

        return {
            startCalibration,
            cancelCalibration,
            resetOrientation,
            resetYaw,
            processSample,
            onProcessed,
            onCalibration,
            getState
        };
    }

    const defaultInstance = createSensorProcessor();

    if (typeof window !== 'undefined') {
        window.addEventListener('thuna:sensor-raw', (event) => {
            defaultInstance.processSample(event.detail);
        });
    }

    return {
        RAD_TO_DEG,
        DEFAULT_ALPHA,
        DEFAULT_CALIBRATION_SAMPLES,
        computeAccelAngles,
        createSensorProcessor,
        defaultProcessor: defaultInstance
    };
}));
