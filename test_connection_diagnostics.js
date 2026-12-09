'use strict';

const assert = require('node:assert/strict');

const receiverModule = require('./recognition/sensorReceiver');

const VALID_SAMPLE = {
    ax: 0.01,
    ay: -0.02,
    az: 1.0,
    gx: 1.2,
    gy: -0.4,
    gz: 0.3,
    timestamp: 12345
};

function response(body, status) {
    const code = status === undefined ? 200 : status;
    const text = typeof body === 'string' ? body : JSON.stringify(body);
    return {
        ok: code >= 200 && code < 300,
        status: code,
        async text() { return text; },
        async json() { return JSON.parse(text); }
    };
}

function waitFor(predicate, timeoutMs) {
    const limit = timeoutMs === undefined ? 1000 : timeoutMs;
    const started = Date.now();
    return new Promise((resolve, reject) => {
        function tick() {
            let value = false;
            try {
                value = predicate();
            } catch (error) {
                reject(error);
                return;
            }
            if (value) {
                resolve();
                return;
            }
            if (Date.now() - started > limit) {
                reject(new Error('Timed out waiting for condition'));
                return;
            }
            setTimeout(tick, 5);
        }
        tick();
    });
}

function createReceiver(fetchImpl, extra) {
    return receiverModule.createSensorReceiver(Object.assign({
        fetchImpl,
        pollIntervalMs: 10,
        requestTimeoutMs: 200,
        healthTimeoutMs: 200,
        stallTimeoutMs: 1500,
        // Keep failures visible while a test inspects them.
        reconnectBaseMs: 5000,
        reconnectMaxMs: 5000
    }, extra || {}));
}

async function testEndpoints() {
    assert.equal(
        receiverModule.buildSensorEndpoint('192.168.1.50'),
        'http://192.168.1.50/sensor');
    assert.equal(
        receiverModule.buildHealthEndpoint('192.168.1.50'),
        'http://192.168.1.50/health');
    assert.equal(
        receiverModule.buildSensorEndpoint('http://thuna.local/sensor'),
        'http://thuna.local/sensor');
    assert.equal(
        receiverModule.buildSensorEndpoint('http://192.168.1.50/'),
        'http://192.168.1.50/sensor');
    assert.equal(
        receiverModule.buildSensorEndpoint('192.168.1.50:8080'),
        'http://192.168.1.50:8080/sensor');
    assert.throws(() => receiverModule.buildSensorEndpoint(''), /required/);
}

async function testPayloadValidation() {
    const valid = receiverModule.validateSensorPayload(VALID_SAMPLE);
    assert.equal(valid.valid, true);
    assert.deepEqual(valid.sample, VALID_SAMPLE);

    const badPayloads = [
        null,
        [],
        {},
        Object.assign({}, VALID_SAMPLE, { ax: '0.1' }),
        Object.assign({}, VALID_SAMPLE, { gz: NaN }),
        Object.assign({}, VALID_SAMPLE, { ay: Infinity }),
        Object.assign({}, VALID_SAMPLE, { timestamp: -1 })
    ];

    for (const payload of badPayloads) {
        const result = receiverModule.validateSensorPayload(payload);
        assert.equal(result.valid, false, `payload should be rejected: ${JSON.stringify(payload)}`);
        assert.equal(result.sample, null);
        assert.ok(typeof result.reason === 'string' && result.reason.length > 0);
    }
}

async function testSuccessfulConnection() {
    const seen = [];
    const samples = [];
    const fetchImpl = async (url) => {
        seen.push(url);
        if (url.endsWith('/health')) {
            return response({ status: 'ok', sensorOk: true, timestamp: 1 });
        }
        return response(VALID_SAMPLE);
    };

    const receiver = createReceiver(fetchImpl);
    receiver.onSample((sample) => samples.push(sample));
    const initial = receiver.connectEsp32('192.168.1.50');
    assert.equal(initial.status, 'connecting');
    assert.equal(initial.source, 'esp32');
    assert.equal(initial.endpoint, 'http://192.168.1.50/sensor');
    assert.equal(initial.healthEndpoint, 'http://192.168.1.50/health');

    await waitFor(() => receiver.getState().status === 'connected');
    const state = receiver.getState();
    assert.equal(state.source, 'esp32');
    assert.equal(state.error, null);
    assert.equal(state.errorCode, null);
    assert.ok(state.packetCount >= 1);
    assert.equal(state.hasConnected, true);
    assert.ok(samples.length >= 1, 'a validated sample should be emitted');
    assert.equal(samples[0].source, 'esp32');
    assert.deepEqual(samples[0].ax, VALID_SAMPLE.ax);
    assert.ok(seen.some((url) => url.endsWith('/health')), 'health preflight should run');
    receiver.stop();
}

async function testDeviceUnreachable() {
    const receiver = createReceiver(async () => {
        throw new TypeError('Failed to fetch');
    });

    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'error');
    const state = receiver.getState();
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.DEVICE_UNREACHABLE);
    assert.match(state.error, /Cannot reach the ESP32 health endpoint/);
    receiver.stop();
}

async function testHealthEndpointFailure() {
    const receiver = createReceiver(async (url) => {
        if (url.endsWith('/health')) {
            return response({ status: 'sensor_error', sensorOk: false }, 503);
        }
        return response(VALID_SAMPLE);
    });

    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'error');
    const state = receiver.getState();
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.HEALTH_ENDPOINT_FAILED);
    assert.match(state.error, /sensor not ready/);
    receiver.stop();
}

async function testHealthInvalidPayload() {
    const nonJson = createReceiver(async (url) => {
        if (url.endsWith('/health')) return response('OK');
        return response(VALID_SAMPLE);
    });

    nonJson.connectEsp32('192.168.1.50');
    await waitFor(() => nonJson.getState().status === 'error');
    assert.equal(nonJson.getState().errorCode, receiverModule.ERROR_CODES.HEALTH_ENDPOINT_FAILED);
    assert.match(nonJson.getState().error, /did not return valid JSON/);
    nonJson.stop();

    const missingSensorOk = createReceiver(async (url) => {
        if (url.endsWith('/health')) return response({ status: 'ok' });
        return response(VALID_SAMPLE);
    });

    missingSensorOk.connectEsp32('192.168.1.50');
    await waitFor(() => missingSensorOk.getState().status === 'error');
    assert.equal(missingSensorOk.getState().errorCode, receiverModule.ERROR_CODES.HEALTH_ENDPOINT_FAILED);
    assert.match(missingSensorOk.getState().error, /did not confirm sensorOk=true/);
    missingSensorOk.stop();
}

async function testSensorEndpointFailure() {
    const receiver = createReceiver(async (url) => {
        if (url.endsWith('/health')) {
            return response({ status: 'ok', sensorOk: true });
        }
        return response({ error: 'MPU6050 unavailable' }, 503);
    });

    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'error');
    const state = receiver.getState();
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.SENSOR_ENDPOINT_FAILED);
    assert.match(state.error, /stale or unavailable/);
    receiver.stop();
}

async function testInvalidSensorData() {
    const receiver = createReceiver(async (url) => {
        if (url.endsWith('/health')) {
            return response({ status: 'ok', sensorOk: true });
        }
        const bad = Object.assign({}, VALID_SAMPLE);
        delete bad.gz;
        return response(bad);
    });

    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'error');
    const state = receiver.getState();
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.INVALID_SENSOR_DATA);
    assert.match(state.error, /gz/);
    receiver.stop();
}

async function testConnectionLostAfterSuccess() {
    let sensorCalls = 0;
    const receiver = createReceiver(async (url) => {
        if (url.endsWith('/health')) {
            return response({ status: 'ok', sensorOk: true });
        }
        sensorCalls += 1;
        if (sensorCalls === 1) return response(VALID_SAMPLE);
        throw new TypeError('Failed to fetch');
    });

    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'connected');
    await waitFor(() => receiver.getState().errorCode === receiverModule.ERROR_CODES.CONNECTION_LOST);
    const state = receiver.getState();
    assert.match(state.error, /Connection lost after/);
    assert.ok(state.packetCount >= 1);
    receiver.stop();
}

async function testHealthTimeout() {
    const fetchImpl = (url, options) => new Promise((resolve, reject) => {
        const signal = options && options.signal;
        if (signal) {
            signal.addEventListener('abort', () => {
                const error = new Error('Aborted');
                error.name = 'AbortError';
                reject(error);
            });
        }
    });

    const receiver = createReceiver(fetchImpl, { healthTimeoutMs: 50 });
    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().status === 'error', 4000);
    const state = receiver.getState();
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.HEALTH_TIMEOUT);
    assert.match(state.error, /health check timed out/i);
    receiver.stop();
}

async function testSensorTimeout() {
    const fetchImpl = (url, options) => {
        if (url.endsWith('/health')) {
            return Promise.resolve(response({ status: 'ok', sensorOk: true }));
        }
        return new Promise((resolve, reject) => {
            const signal = options && options.signal;
            if (signal) {
                signal.addEventListener('abort', () => {
                    const error = new Error('Aborted');
                    error.name = 'AbortError';
                    reject(error);
                });
            }
        });
    };

    const receiver = createReceiver(fetchImpl, { requestTimeoutMs: 50 });
    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().errorCode === receiverModule.ERROR_CODES.SENSOR_TIMEOUT, 4000);
    const state = receiver.getState();
    assert.match(state.error, /Sensor request timed out/i);
    receiver.stop();
}

async function testReconnectAfterHealthFailure() {
    let healthCalls = 0;
    const fetchImpl = async (url) => {
        if (url.endsWith('/health')) {
            healthCalls += 1;
            if (healthCalls === 1) {
                return response({ status: 'sensor_error', sensorOk: false }, 503);
            }
            return response({ status: 'ok', sensorOk: true });
        }
        return response(VALID_SAMPLE);
    };

    const receiver = createReceiver(fetchImpl, { reconnectBaseMs: 200, reconnectMaxMs: 300 });
    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().errorCode === receiverModule.ERROR_CODES.HEALTH_ENDPOINT_FAILED);
    assert.equal(healthCalls, 1);
    await waitFor(() => receiver.getState().status === 'connected', 4000);
    assert.ok(healthCalls >= 2, 'health preflight should be repeated during reconnect');
    const state = receiver.getState();
    assert.equal(state.error, null);
    assert.equal(state.errorCode, null);
    receiver.stop();
}

async function testReconnectAfterConnectionLost() {
    let sensorCalls = 0;
    const fetchImpl = async (url) => {
        if (url.endsWith('/health')) {
            return response({ status: 'ok', sensorOk: true });
        }
        sensorCalls += 1;
        if (sensorCalls === 1) return response(VALID_SAMPLE);
        if (sensorCalls === 2) throw new TypeError('Failed to fetch');
        return response(VALID_SAMPLE);
    };

    const receiver = createReceiver(fetchImpl, { reconnectBaseMs: 200, reconnectMaxMs: 300 });
    receiver.connectEsp32('192.168.1.50');
    await waitFor(() => receiver.getState().errorCode === receiverModule.ERROR_CODES.CONNECTION_LOST);
    await waitFor(() => receiver.getState().status === 'connected', 4000);
    const state = receiver.getState();
    assert.equal(state.error, null);
    assert.equal(state.errorCode, null);
    assert.ok(state.packetCount >= 2);
    receiver.stop();
}

async function testInvalidEndpoint() {
    const receiver = createReceiver(async () => response(VALID_SAMPLE));
    const state = receiver.connectEsp32('');
    assert.equal(state.status, 'error');
    assert.equal(state.errorCode, receiverModule.ERROR_CODES.INVALID_ENDPOINT);
    receiver.stop();
}

async function run() {
    await testEndpoints();
    await testPayloadValidation();
    await testSuccessfulConnection();
    await testDeviceUnreachable();
    await testHealthEndpointFailure();
    await testHealthInvalidPayload();
    await testSensorEndpointFailure();
    await testInvalidSensorData();
    await testConnectionLostAfterSuccess();
    await testHealthTimeout();
    await testSensorTimeout();
    await testReconnectAfterHealthFailure();
    await testReconnectAfterConnectionLost();
    await testInvalidEndpoint();
    console.log('Connection diagnostics checks passed.');
}

run().catch((error) => {
    console.error(error);
    process.exitCode = 1;
});
