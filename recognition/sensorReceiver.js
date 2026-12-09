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

    const ERROR_CODES = {
        INVALID_ENDPOINT: 'INVALID_ENDPOINT',
        DEVICE_UNREACHABLE: 'DEVICE_UNREACHABLE',
        HEALTH_ENDPOINT_FAILED: 'HEALTH_ENDPOINT_FAILED',
        HEALTH_TIMEOUT: 'HEALTH_TIMEOUT',
        SENSOR_ENDPOINT_FAILED: 'SENSOR_ENDPOINT_FAILED',
        SENSOR_TIMEOUT: 'SENSOR_TIMEOUT',
        INVALID_SENSOR_DATA: 'INVALID_SENSOR_DATA',
        CONNECTION_LOST: 'CONNECTION_LOST'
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
        if (!url.hostname) {
            throw new Error('ESP32 IP address or host is invalid');
        }
        if (!url.pathname || url.pathname === '/') {
            url.pathname = '/sensor';
        }
        return url.toString();
    }

    /**
     * Derive the /health endpoint from a valid /sensor endpoint. Both are
     * served by hardware/esp32_firmware/esp32_firmware.ino.
     * @param {string} hostOrUrl
     * @returns {string}
     */
    function buildHealthEndpoint(hostOrUrl) {
        const url = new URL(buildSensorEndpoint(hostOrUrl));
        url.pathname = '/health';
        url.search = '';
        return url.toString();
    }

    function errorMessage(error) {
        return error && error.message ? error.message : String(error || 'unknown error');
    }

    /**
     * Create a SensorReceiver instance managing ESP32 HTTP polling,
     * simulator ingestion, payload validation, and connection state.
     *
     * ESP32 connection sequence:
     *   CONNECTING -> GET /health preflight -> poll GET /sensor -> CONNECTED
     *
     * Failures are reported with a distinct error code so the UI can tell
     * "board unreachable" apart from "health failed", "sensor endpoint
     * failed", "invalid data", and "connection lost after success".
     * Network/HTTP failures schedule an exponential-backoff reconnect that
     * repeats the health preflight before polling resumes.
     *
     * @param {object} [options]
     */
    function createSensorReceiver(options) {
        const opts = options || {};
        const pollIntervalMs = opts.pollIntervalMs || 20;
        const requestTimeoutMs = opts.requestTimeoutMs || 5000;
        const stallTimeoutMs = opts.stallTimeoutMs || 5000;
        const healthTimeoutMs = opts.healthTimeoutMs || 8000;
        const reconnectBaseMs = opts.reconnectBaseMs || 1500;
        const reconnectMaxMs = opts.reconnectMaxMs || 10000;
        const fetchImpl = opts.fetchImpl || (typeof fetch === 'function' ? fetch.bind(globalThis) : null);

        let source = 'none'; // 'esp32' | 'simulator' | 'none'
        let status = CONNECTION_STATUS.DISCONNECTED;
        let phase = 'idle'; // 'idle' | 'health' | 'polling' | 'retrying'
        let endpoint = '';
        let healthEndpoint = '';
        let lastError = null;
        let errorCode = null;
        let lastPacketAt = null;
        let isRunning = false;
        let pollTimer = null;
        let watchdogTimer = null;
        let retryTimer = null;
        let inFlightController = null;
        let packetCount = 0;
        let hasConnected = false;
        let reconnectAttempts = 0;

        const sampleListeners = new Set();
        const statusListeners = new Set();

        function emitBrowserEvent(name, detail) {
            if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
                window.dispatchEvent(new CustomEvent(name, { detail }));
            }
        }

        // Keep timers from holding the Node process open in tests.
        function armTimer(timer) {
            if (timer && typeof timer.unref === 'function') timer.unref();
            return timer;
        }

        function getState() {
            return {
                status,
                source,
                phase,
                endpoint,
                healthEndpoint,
                error: lastError,
                errorCode,
                lastPacketAt,
                packetCount,
                isRunning,
                hasConnected,
                reconnectAttempts
            };
        }

        function emitState() {
            const snapshot = getState();
            statusListeners.forEach((fn) => fn(snapshot));
            emitBrowserEvent('thuna:connection-status', snapshot);
        }

        function setStatus(nextStatus, errorMsg, code) {
            const nextErr = errorMsg || null;
            const nextCode = code || null;
            if (status === nextStatus && lastError === nextErr && errorCode === nextCode) return;
            status = nextStatus;
            lastError = nextErr;
            errorCode = nextCode;
            emitState();
        }

        function setPhase(nextPhase) {
            if (phase === nextPhase) return;
            phase = nextPhase;
            emitState();
        }

        function clearRetry() {
            if (retryTimer !== null) {
                clearTimeout(retryTimer);
                retryTimer = null;
            }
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
            clearRetry();
            if (inFlightController) {
                inFlightController.abort();
                inFlightController = null;
            }
        }

        function startWatchdog() {
            if (watchdogTimer !== null) clearInterval(watchdogTimer);
            watchdogTimer = armTimer(setInterval(() => {
                if (!isRunning) return;
                if (status === CONNECTION_STATUS.CONNECTED && lastPacketAt !== null) {
                    const age = Date.now() - lastPacketAt;
                    if (age > stallTimeoutMs) {
                        setStatus(CONNECTION_STATUS.ERROR,
                            `Connection lost: no sensor packets for ${age} ms after a successful ` +
                            'connection. Check Wi-Fi and power; polling will continue.',
                            ERROR_CODES.CONNECTION_LOST);
                    }
                }
            }, Math.min(250, Math.floor(stallTimeoutMs / 3))));
        }

        function ingestRawSample(payload, origin) {
            const check = validateSensorPayload(payload);
            if (!check.valid) {
                if (isRunning) {
                    setStatus(CONNECTION_STATUS.ERROR,
                        `Invalid sensor data: ${check.reason}`,
                        ERROR_CODES.INVALID_SENSOR_DATA);
                }
                return { accepted: false, reason: check.reason };
            }

            lastPacketAt = Date.now();
            packetCount += 1;

            if (isRunning) {
                hasConnected = true;
                reconnectAttempts = 0;
                if (status !== CONNECTION_STATUS.CONNECTED) {
                    setStatus(CONNECTION_STATUS.CONNECTED, null, null);
                }
            }

            const enriched = Object.assign({}, check.sample, {
                source: origin || source
            });

            sampleListeners.forEach((fn) => fn(enriched));
            emitBrowserEvent('thuna:sensor-raw', enriched);
            return { accepted: true, sample: enriched };
        }

        function scheduleReconnect() {
            if (!isRunning || source !== 'esp32') return;
            clearRetry();
            reconnectAttempts += 1;
            setPhase('retrying');
            const exponent = Math.min(reconnectAttempts - 1, 4);
            const delay = Math.min(reconnectMaxMs, reconnectBaseMs * Math.pow(2, exponent));
            retryTimer = armTimer(setTimeout(() => {
                retryTimer = null;
                if (!isRunning || source !== 'esp32') return;
                runHealthCheck();
            }, delay));
        }

        function reportFailure(code, message) {
            setStatus(CONNECTION_STATUS.ERROR, message, code);
            scheduleReconnect();
        }

        async function fetchWithTimeout(url, timeoutMs) {
            if (!fetchImpl) {
                throw new Error('HTTP fetch is unavailable in this environment');
            }

            const controller = typeof AbortController === 'function' ? new AbortController() : null;
            inFlightController = controller;
            let timeoutId = null;

            if (controller) {
                timeoutId = armTimer(setTimeout(() => controller.abort(), timeoutMs));
            }

            try {
                return await fetchImpl(url, {
                    cache: 'no-store',
                    signal: controller ? controller.signal : undefined
                });
            } finally {
                if (timeoutId !== null) clearTimeout(timeoutId);
                if (inFlightController === controller) {
                    inFlightController = null;
                }
            }
        }

        async function readText(response) {
            try {
                return await response.text();
            } catch (error) {
                return '';
            }
        }

        function healthFailureDetail(response, body, health) {
            if (response.status === 503) {
                return 'sensor not ready (HTTP 503). Check the MPU6050 wiring and power, then reconnect.';
            }
            if (response.status === 404) {
                return 'GET /health was not found (HTTP 404). Upload the current hardware/esp32_firmware/esp32_firmware.ino.';
            }
            if (response.status >= 500) {
                return `the board reported a server error (HTTP ${response.status}).`;
            }

            let parsed = health;
            if (!parsed && body) {
                try {
                    parsed = JSON.parse(body);
                } catch (error) {
                    parsed = null;
                }
            }
            const detail = parsed && parsed.error ? String(parsed.error) : '';
            return detail
                ? `${detail} (HTTP ${response.status}).`
                : `HTTP ${response.status}.`;
        }

        function sensorFailureDetail(response, body) {
            let parsed = null;
            if (body) {
                try {
                    parsed = JSON.parse(body);
                } catch (error) {
                    parsed = null;
                }
            }
            const detail = parsed && parsed.error ? String(parsed.error) : '';

            if (response.status === 503) {
                return 'MPU6050 data is stale or unavailable (HTTP 503). Check sensor wiring and power.';
            }
            if (response.status === 404) {
                return 'GET /sensor was not found (HTTP 404). Upload the current hardware/esp32_firmware/esp32_firmware.ino.';
            }
            if (response.status >= 500) {
                return detail
                    ? `${detail} (HTTP ${response.status}).`
                    : `the board reported a server error (HTTP ${response.status}).`;
            }
            return detail
                ? `${detail} (HTTP ${response.status}).`
                : `HTTP ${response.status}.`;
        }

        async function runHealthCheck() {
            if (!isRunning || source !== 'esp32') return;

            setPhase('health');
            console.info(`[THUNA] Health check: GET ${healthEndpoint} (timeout ${healthTimeoutMs}ms)`);

            let response;
            try {
                response = await fetchWithTimeout(healthEndpoint, healthTimeoutMs);
            } catch (error) {
                if (!isRunning || source !== 'esp32') return;
                const timedOut = error && error.name === 'AbortError';
                if (timedOut) {
                    console.warn('[THUNA] Health check timed out after', healthTimeoutMs, 'ms:', healthEndpoint);
                    reportFailure(ERROR_CODES.HEALTH_TIMEOUT,
                        `ESP32 health check timed out after ${healthTimeoutMs} ms at ` +
                        `${healthEndpoint}. Verify the ESP32 is on the same Wi-Fi network, the IP is correct, and the board is powered.`);
                } else {
                    console.warn('[THUNA] Health check network error:', errorMessage(error), 'at', healthEndpoint);
                    reportFailure(ERROR_CODES.DEVICE_UNREACHABLE,
                        `Cannot reach the ESP32 health endpoint at ${healthEndpoint}. ` +
                        `Network/fetch error: ${errorMessage(error)}. Check IP, power, and same Wi-Fi network.`);
                }
                return;
            }

            if (!isRunning || source !== 'esp32') return;

            const body = await readText(response);
            let health = null;
            if (body) {
                try {
                    health = JSON.parse(body);
                } catch (error) {
                    health = null;
                }
            }

            if (!response.ok) {
                reportFailure(ERROR_CODES.HEALTH_ENDPOINT_FAILED,
                    `ESP32 health check failed: ${healthFailureDetail(response, body, health)}`);
                return;
            }

            if (!health || typeof health !== 'object' || Array.isArray(health)) {
                reportFailure(ERROR_CODES.HEALTH_ENDPOINT_FAILED,
                    'ESP32 health check failed: GET /health did not return valid JSON. ' +
                    'Confirm the IP belongs to the THUNA ESP32 and upload the current firmware.');
                return;
            }

            if (health.sensorOk === false) {
                reportFailure(ERROR_CODES.HEALTH_ENDPOINT_FAILED,
                    'ESP32 health check failed: sensorOk is false. Check the MPU6050 wiring and power.');
                return;
            }

            if (health.sensorOk !== true) {
                reportFailure(ERROR_CODES.HEALTH_ENDPOINT_FAILED,
                    'ESP32 health check failed: /health did not confirm sensorOk=true. ' +
                    'Upload the current hardware/esp32_firmware/esp32_firmware.ino.');
                return;
            }

            reconnectAttempts = 0;
            setPhase('polling');
            setStatus(CONNECTION_STATUS.CONNECTING, null, null);
            pollOnce();
        }

        async function pollOnce() {
            if (!isRunning || source !== 'esp32' || phase !== 'polling') return;
            if (!fetchImpl) {
                reportFailure(ERROR_CODES.DEVICE_UNREACHABLE,
                    'HTTP fetch is unavailable in this environment.');
                return;
            }
            console.debug('[THUNA] Polling sensor:', endpoint);

            let failure = null;

            try {
                const response = await fetchWithTimeout(endpoint, requestTimeoutMs);
                if (!isRunning || source !== 'esp32') return;

                if (!response.ok) {
                    const body = await readText(response);
                    failure = {
                        code: ERROR_CODES.SENSOR_ENDPOINT_FAILED,
                        message: `ESP32 sensor endpoint failed: ${sensorFailureDetail(response, body)}`,
                        retry: true
                    };
                } else {
                    let json = null;
                    try {
                        json = await response.json();
                    } catch (error) {
                        failure = {
                            code: ERROR_CODES.INVALID_SENSOR_DATA,
                            message: `ESP32 /sensor returned invalid JSON: ${errorMessage(error)}.`,
                            retry: false
                        };
                    }

                    if (!failure) {
                        const result = ingestRawSample(json, 'esp32');
                        if (!result.accepted) {
                            failure = {
                                code: ERROR_CODES.INVALID_SENSOR_DATA,
                                message: `ESP32 sensor data invalid: ${result.reason}.`,
                                retry: false
                            };
                        }
                    }
                }
            } catch (error) {
                if (!isRunning || source !== 'esp32') return;
                const timedOut = error && error.name === 'AbortError';
                const base = timedOut
                    ? `Sensor request timed out after ${requestTimeoutMs} ms`
                    : `Cannot reach the ESP32 sensor endpoint at ${endpoint}`;
                let message = `${base}. Check the IP address, Wi-Fi network, and power.`;

                if (hasConnected) {
                    const packets = `${packetCount} packet${packetCount === 1 ? '' : 's'}`;
                    message = `Connection lost after ${packets}: ${base.toLowerCase()}. ` +
                        'Check Wi-Fi and power; reconnecting…';
                }

                failure = {
                    code: hasConnected
                        ? ERROR_CODES.CONNECTION_LOST
                        : (timedOut ? ERROR_CODES.SENSOR_TIMEOUT : ERROR_CODES.DEVICE_UNREACHABLE),
                    message,
                    retry: true
                };
            }

            if (!isRunning || source !== 'esp32') return;

            if (failure) {
                setStatus(CONNECTION_STATUS.ERROR, failure.message, failure.code);
                if (failure.retry) {
                    scheduleReconnect();
                    return;
                }
            }

            if (isRunning && source === 'esp32' && phase === 'polling') {
                pollTimer = armTimer(setTimeout(pollOnce, pollIntervalMs));
            }
        }

        function connectEsp32(hostOrUrl) {
            stop();

            let sensorEndpoint;
            try {
                sensorEndpoint = buildSensorEndpoint(hostOrUrl);
            } catch (error) {
                setStatus(CONNECTION_STATUS.ERROR,
                    `Enter a valid ESP32 IP address or URL. ${errorMessage(error)}.`,
                    ERROR_CODES.INVALID_ENDPOINT);
                return getState();
            }

            endpoint = sensorEndpoint;
            healthEndpoint = buildHealthEndpoint(sensorEndpoint);
            source = 'esp32';
            isRunning = true;
            lastPacketAt = null;
            packetCount = 0;
            hasConnected = false;
            reconnectAttempts = 0;
            console.info('[THUNA] Connecting to ESP32:', { endpoint, healthEndpoint });
            setStatus(CONNECTION_STATUS.CONNECTING, null, null);
            setPhase('health');
            startWatchdog();
            runHealthCheck();
            return getState();
        }

        function connectSimulator() {
            stop();
            endpoint = 'simulator://local';
            healthEndpoint = '';
            source = 'simulator';
            isRunning = true;
            lastPacketAt = null;
            packetCount = 0;
            hasConnected = false;
            reconnectAttempts = 0;
            setStatus(CONNECTION_STATUS.CONNECTING, null, null);
            setPhase('polling');
            startWatchdog();
            return getState();
        }

        function stop() {
            isRunning = false;
            clearTimers();
            source = 'none';
            endpoint = '';
            healthEndpoint = '';
            phase = 'idle';
            hasConnected = false;
            reconnectAttempts = 0;
            setStatus(CONNECTION_STATUS.DISCONNECTED, null, null);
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
            ERROR_CODES,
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
        ERROR_CODES,
        REQUIRED_FIELDS,
        validateSensorPayload,
        buildSensorEndpoint,
        buildHealthEndpoint,
        createSensorReceiver,
        defaultReceiver: defaultInstance
    };
}));
