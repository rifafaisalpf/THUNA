(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaSensorReceiver = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    const CONNECTION_STATUS = {
        DISCONNECTED: 'disconnected',
        CONNECTING: 'connecting',
        CONNECTED: 'connected',
        ERROR: 'error'
    };

    const REQUIRED_FIELDS = ['ax', 'ay', 'az', 'gx', 'gy', 'gz', 'timestamp'];

    /**
     * Validate a raw ESP32 / simulator payload against the PRD schema.
     * @param {unknown} payload
     * @returns {{ valid: boolean, sample: object|null, reason: string|null }}
     */
    function validateSensorPayload(payload) {
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
            return { valid: false, sample: null, reason: 'Payload must be a JSON object' };
        }

        for (let i = 0; i < REQUIRED_FIELDS.length; i++) {
            const key = REQUIRED_FIELDS[i];
            const val = payload[key];
            if (typeof val !== 'number' || !Number.isFinite(val)) {
                return { valid: false, sample: null, reason: `Invalid or missing field: ${key}` };
            }
        }

        if (payload.timestamp < 0) {
            return { valid: false, sample: null, reason: 'Timestamp must be non-negative' };
        }

        return {
            valid: true,
            sample: {
                ax: payload.ax,
                ay: payload.ay,
                az: payload.az,
                gx: payload.gx,
                gy: payload.gy,
                gz: payload.gz,
                timestamp: payload.timestamp
            },
            reason: null
        };
    }

    /**
     * Normalize user-supplied ESP32 host/IP/URL into a /sensor endpoint URL.
     * @param {string} hostOrUrl
     * @returns {string}
     */
    function buildSensorEndpoint(hostOrUrl) {
        const trimmed = String(hostOrUrl || '').trim();
        if (!trimmed) {
            throw new Error('ESP32 IP address or host is required');
        }

        let base = trimmed;
        if (!/^https?:\/\//i.test(base)) {
            base = 'http://' + base;
        }

        const url = new URL(base);
        if (!url.pathname || url.pathname === '/') {
            url.pathname = '/sensor';
        }
        return url.toString();
    }

    /**
     * Create a SensorReceiver instance managing ESP32 HTTP polling,
     * simulator ingestion, payload validation, and connection state.
     * @param {object} [options]
     */
    function createSensorReceiver(options) {
        const opts = options || {};
        const pollIntervalMs = opts.pollIntervalMs || 20;
        const requestTimeoutMs = opts.requestTimeoutMs || 800;
        const stallTimeoutMs = opts.stallTimeoutMs || 1500;
        const fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);

        let source = 'none'; // 'esp32' | 'simulator' | 'none'
        let status = CONNECTION_STATUS.DISCONNECTED;
        let endpoint = '';
        let lastError = null;
        let lastPacketAt = null;
        let isRunning = false;
        let pollTimer = null;
        let watchdogTimer = null;
        let inFlightController = null;
        let packetCount = 0;

        const sampleListeners = new Set();
        const statusListeners = new Set();

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        function getState() {
            return {
                status,
                source,
                endpoint,
                error: lastError,
                lastPacketAt,
                packetCount,
                isRunning
            };
        }

        function setStatus(nextStatus, errorMsg) {
            const nextErr = errorMsg || null;
            if (status === nextStatus && lastError === nextErr) return;
            status = nextStatus;
            lastError = nextErr;
            const snapshot = getState();
            statusListeners.forEach((fn) => fn(snapshot));
            emitBrowserEvent('thuna:connection-status', snapshot);
        }

        function clearTimers() {
            if (pollTimer !== null) {
                clearTimeout(pollTimer);
                pollTimer = null;
            }
            if (watchdogTimer !== null) {
                clearInterval(watchdogTimer);
                watchdogTimer = null;
            }
            if (inFlightController) {
                inFlightController.abort();
                inFlightController = null;
            }
        }

        function startWatchdog() {
            if (watchdogTimer !== null) clearInterval(watchdogTimer);
            watchdogTimer = setInterval(() => {
                if (!isRunning) return;
                if (status === CONNECTION_STATUS.CONNECTED && lastPacketAt !== null) {
                    if (Date.now() - lastPacketAt > stallTimeoutMs) {
                        setStatus(CONNECTION_STATUS.ERROR, 'No sensor data received (connection timed out)');
                    }
                }
            }, Math.min(250, Math.floor(stallTimeoutMs / 3)));
        }

        function ingestRawSample(payload, origin) {
            const check = validateSensorPayload(payload);
            if (!check.valid) {
                if (isRunning) {
                    setStatus(CONNECTION_STATUS.ERROR, check.reason);
                }
                return { accepted: false, reason: check.reason };
            }

            lastPacketAt = Date.now();
            packetCount += 1;

            if (isRunning && status !== CONNECTION_STATUS.CONNECTED) {
                setStatus(CONNECTION_STATUS.CONNECTED, null);
            }

            const enriched = Object.assign({}, check.sample, {
                source: origin || source
            });

            sampleListeners.forEach((fn) => fn(enriched));
            emitBrowserEvent('thuna:sensor-raw', enriched);
            return { accepted: true, sample: enriched };
        }

        async function pollOnce() {
            if (!isRunning || source !== 'esp32') return;
            if (!fetchImpl) {
                setStatus(CONNECTION_STATUS.ERROR, 'HTTP fetch is unavailable in this environment');
                return;
            }

            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            inFlightController = controller;
            let timeoutId = null;

            if (controller) {
                timeoutId = setTimeout(() => controller.abort(), requestTimeoutMs);
            }

            try {
                const response = await fetchImpl(endpoint, {
                    cache: 'no-store',
                    signal: controller ? controller.signal : undefined
                });

                if (!response.ok) {
                    throw new Error(`HTTP ${response.status}`);
                }

                const json = await response.json();
                if (!isRunning || source !== 'esp32') return;

                const result = ingestRawSample(json, 'esp32');
                if (!result.accepted) {
                    setStatus(CONNECTION_STATUS.ERROR, result.reason);
                }
            } catch (err) {
                if (!isRunning || source !== 'esp32') return;
                const msg = err && err.name === 'AbortError'
                    ? 'ESP32 request timed out'
                    : (err && err.message ? err.message : 'Unable to reach ESP32');
                setStatus(CONNECTION_STATUS.ERROR, msg);
            } finally {
                if (timeoutId !== null) clearTimeout(timeoutId);
                if (inFlightController === controller) {
                    inFlightController = null;
                }
            }

            if (isRunning && source === 'esp32') {
                pollTimer = setTimeout(pollOnce, pollIntervalMs);
            }
        }

        function connectEsp32(hostOrUrl) {
            stop();
            endpoint = buildSensorEndpoint(hostOrUrl);
            source = 'esp32';
            isRunning = true;
            lastPacketAt = null;
            packetCount = 0;
            setStatus(CONNECTION_STATUS.CONNECTING, null);
            startWatchdog();
            pollOnce();
            return getState();
        }

        function connectSimulator() {
            stop();
            endpoint = 'simulator://local';
            source = 'simulator';
            isRunning = true;
            lastPacketAt = null;
            packetCount = 0;
            setStatus(CONNECTION_STATUS.CONNECTING, null);
            startWatchdog();
            return getState();
        }

        function stop() {
            isRunning = false;
            clearTimers();
            source = 'none';
            endpoint = '';
            setStatus(CONNECTION_STATUS.DISCONNECTED, null);
        }

        function onSample(listener) {
            sampleListeners.add(listener);
            return () => sampleListeners.delete(listener);
        }

        function onStatusChange(listener) {
            statusListeners.add(listener);
            return () => statusListeners.delete(listener);
        }

        return {
            CONNECTION_STATUS,
            connectEsp32,
            connectSimulator,
            stop,
            ingestRawSample,
            onSample,
            onStatusChange,
            getState
        };
    }

    const defaultInstance = createSensorReceiver();

    // Automatically forward browser simulator events when simulator mode is active
    if (typeof window !== 'undefined') {
        window.addEventListener('thuna:simulator-raw', (event) => {
            if (defaultInstance.getState().source === 'simulator' && defaultInstance.getState().isRunning) {
                defaultInstance.ingestRawSample(event.detail, 'simulator');
            }
        });
    }

    return {
        CONNECTION_STATUS,
        REQUIRED_FIELDS,
        validateSensorPayload,
        buildSensorEndpoint,
        createSensorReceiver,
        defaultReceiver: defaultInstance
    };
}));
