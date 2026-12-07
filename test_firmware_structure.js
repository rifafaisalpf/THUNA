'use strict';

/**
 * Firmware-independent checks for the Arduino sketch layout and the HTTP
 * contract the desktop app expects. These do not compile or upload firmware;
 * they catch the packaging mistakes that cause "secrets.h: No such file or
 * directory" and endpoint/field drift between the sketch and sensorReceiver.
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const HARDWARE_DIR = path.join(ROOT, 'hardware');
const SKETCH_DIR = path.join(HARDWARE_DIR, 'esp32_firmware');
const SKETCH_PATH = path.join(SKETCH_DIR, 'esp32_firmware.ino');
const EXAMPLE_SECRETS_PATH = path.join(SKETCH_DIR, 'secrets.example.h');
const LEGACY_SKETCH_PATH = path.join(HARDWARE_DIR, 'esp32_firmware.ino');

function read(filePath) {
    return fs.readFileSync(filePath, 'utf8');
}

function findInoFiles(directory) {
    const found = [];
    if (!fs.existsSync(directory)) return found;

    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const fullPath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
            found.push(...findInoFiles(fullPath));
        } else if (entry.name.toLowerCase().endsWith('.ino')) {
            found.push(fullPath);
        }
    }

    return found;
}

function checkLayout() {
    assert.ok(fs.existsSync(SKETCH_PATH), `sketch must exist at ${SKETCH_PATH}`);
    assert.ok(
        fs.existsSync(EXAMPLE_SECRETS_PATH),
        'secrets.example.h must sit beside esp32_firmware.ino so it can be copied to secrets.h'
    );
    assert.ok(
        !fs.existsSync(LEGACY_SKETCH_PATH),
        'legacy hardware/esp32_firmware.ino must not exist; keep one sketch at hardware/esp32_firmware/esp32_firmware.ino'
    );

    const inoFiles = findInoFiles(HARDWARE_DIR);
    assert.equal(inoFiles.length, 1, `expected exactly one .ino file, found: ${inoFiles.join(', ')}`);

    const folderName = path.basename(path.dirname(SKETCH_PATH));
    const sketchName = path.basename(SKETCH_PATH, '.ino');
    assert.equal(
        folderName,
        sketchName,
        'Arduino requires the sketch folder name to match the .ino file name'
    );
}

function checkSecretsTemplate() {
    const template = read(EXAMPLE_SECRETS_PATH);
    assert.match(template, /\bWIFI_SSID\b/, 'template must define WIFI_SSID');
    assert.match(template, /\bWIFI_PASS\b/, 'template must define WIFI_PASS');
    assert.match(
        template,
        /const\s+char\*\s+WIFI_SSID\s*=\s*"YOUR_WIFI_SSID"/,
        'template must keep a placeholder SSID'
    );
    assert.match(
        template,
        /const\s+char\*\s+WIFI_PASS\s*=\s*"YOUR_WIFI_PASSWORD"/,
        'template must keep a placeholder password'
    );

    const gitignore = read(path.join(ROOT, '.gitignore'));
    assert.match(
        gitignore,
        /^hardware\/esp32_firmware\/secrets\.h\s*$/m,
        'the real hardware/esp32_firmware/secrets.h must be ignored by Git'
    );
}

function checkSketchContract() {
    const sketch = read(SKETCH_PATH);

    assert.match(sketch, /#include\s+"secrets\.h"/, 'sketch must include secrets.h');
    assert.match(sketch, /#define\s+MPU_ADDR\s+0x68\b/, 'MPU6050 must use I2C address 0x68');
    assert.match(sketch, /#define\s+SDA_PIN\s+21\b/, 'SDA must be GPIO 21');
    assert.match(sketch, /#define\s+SCL_PIN\s+22\b/, 'SCL must be GPIO 22');
    assert.match(sketch, /WebServer\s+server\s*\(\s*80\s*\)/, 'HTTP server must listen on port 80');

    assert.match(sketch, /server\.on\s*\(\s*"\/health"\s*,\s*HTTP_GET/, 'GET /health must be served');
    assert.match(sketch, /server\.on\s*\(\s*"\/sensor"\s*,\s*HTTP_GET/, 'GET /sensor must be served');

    for (const field of ['ax', 'ay', 'az', 'gx', 'gy', 'gz', 'timestamp']) {
        assert.ok(
            sketch.includes(`\\"${field}\\"`),
            `/sensor JSON must include the ${field} field`
        );
    }

    assert.match(sketch, /WiFi\.begin\s*\(\s*WIFI_SSID\s*,\s*WIFI_PASS\s*\)/, 'firmware must connect to Wi-Fi');
    assert.match(sketch, /WiFi\.status\s*\(\)/, 'firmware must check Wi-Fi state');
    assert.match(sketch, /WiFi\.localIP\s*\(\)/, 'firmware must print/use the actual IP address');
    assert.match(sketch, /sensorOk/, 'firmware must report sensor health');
    assert.match(sketch, /millis\s*\(\)/, 'timestamp must come from millis()');
}

function main() {
    checkLayout();
    checkSecretsTemplate();
    checkSketchContract();
    console.log('Firmware structure and HTTP contract checks passed.');
}

main();
