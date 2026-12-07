/*
  THUNA — ESP32 + MPU6050 Raw Sensor Transmitter Firmware

  Responsibility:
    - Initialise and read raw 6-axis motion data from the MPU6050 over I2C.
    - Connect to local Wi-Fi using secrets.h in this sketch folder (copy
      secrets.example.h to secrets.h and add your own credentials).
    - Expose raw readings as JSON over HTTP at GET /sensor and a readiness
      probe at GET /health.

  Architecture constraint:
    - All sensor filtering, calibration, gesture recording, and gesture
      classification happen in JavaScript inside the THUNA Electron app.
    - This firmware must NOT perform gesture recognition.

  Hardware wiring (MPU6050 -> ESP32):
    - VCC -> 3V3
    - GND -> GND
    - SDA -> GPIO 21
    - SCL -> GPIO 22
    - AD0 -> GND (I2C address 0x68)
    - Optional status LED: built-in LED on GPIO 2
*/

#include <Wire.h>
#include <WiFi.h>
#include <WebServer.h>

#if __has_include("secrets.h")
  #include "secrets.h"
#else
  #error "secrets.h is missing. Copy hardware/esp32_firmware/secrets.example.h to hardware/esp32_firmware/secrets.h and add your Wi-Fi credentials."
#endif

#define MPU_ADDR 0x68
#define SDA_PIN  21
#define SCL_PIN  22
#define LED_PIN  2

// MPU6050 scale factors matching configured ranges (+-2g, +-250 deg/s)
const float ACCEL_LSB_PER_G   = 16384.0f;
const float GYRO_LSB_PER_DPS  = 131.0f;

// Sampling and health timings (milliseconds)
const unsigned long SAMPLE_INTERVAL_MS    = 10;    // 100 Hz internal refresh
const unsigned long SENSOR_STALE_MS       = 250;   // Flag error if no valid read
const unsigned long WIFI_RETRY_INTERVAL_MS = 5000; // Non-blocking reconnect interval

WebServer server(80);

struct RawSensorSample {
  float ax;
  float ay;
  float az;
  float gx;
  float gy;
  float gz;
  unsigned long timestamp;
};

RawSensorSample latestSample = { 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0 };
bool mpuInitialized = false;
bool sensorOk = false;
unsigned long lastSampleMs = 0;
unsigned long lastValidMs = 0;
unsigned long lastMpuInitMs = 0;
unsigned long lastWifiCheckMs = 0;
bool wifiWasConnected = false;

void mpuWrite(uint8_t reg, uint8_t val) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(reg);
  Wire.write(val);
  Wire.endTransmission();
}

bool initMPU6050() {
  Wire.beginTransmission(MPU_ADDR);
  if (Wire.endTransmission() != 0) {
    mpuInitialized = false;
    return false;
  }

  mpuWrite(0x6B, 0x00); // Wake up MPU6050 (clear sleep bit)
  mpuWrite(0x1A, 0x03); // DLPF ~44 Hz bandwidth
  mpuWrite(0x1B, 0x00); // Gyroscope full-scale range: +-250 deg/s
  mpuWrite(0x1C, 0x00); // Accelerometer full-scale range: +-2 g
  delay(50);
  mpuInitialized = true;
  return true;
}

bool mpuRead(RawSensorSample &out) {
  Wire.beginTransmission(MPU_ADDR);
  Wire.write(0x3B); // ACCEL_XOUT_H starting register
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((uint8_t)MPU_ADDR, (uint8_t)14, (uint8_t)true) != 14) return false;

  int16_t rax = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t ray = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t raz = (int16_t)((Wire.read() << 8) | Wire.read());
  Wire.read(); Wire.read(); // Temperature bytes (unused)
  int16_t rgx = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rgy = (int16_t)((Wire.read() << 8) | Wire.read());
  int16_t rgz = (int16_t)((Wire.read() << 8) | Wire.read());

  out.ax = rax / ACCEL_LSB_PER_G;
  out.ay = ray / ACCEL_LSB_PER_G;
  out.az = raz / ACCEL_LSB_PER_G;
  out.gx = rgx / GYRO_LSB_PER_DPS;
  out.gy = rgy / GYRO_LSB_PER_DPS;
  out.gz = rgz / GYRO_LSB_PER_DPS;
  out.timestamp = millis();
  return true;
}

void refreshSensor() {
  unsigned long now = millis();
  if (!mpuInitialized && (now - lastMpuInitMs >= 1000)) {
    lastMpuInitMs = now;
    if (!initMPU6050()) {
      sensorOk = false;
      return;
    }
  }

  RawSensorSample sample;
  if (mpuRead(sample)) {
    latestSample = sample;
    sensorOk = true;
    lastValidMs = sample.timestamp;
  } else {
    sensorOk = false;
    mpuInitialized = false;
  }
}

void sendCorsHeaders() {
  server.sendHeader("Access-Control-Allow-Origin", "*");
  server.sendHeader("Access-Control-Allow-Methods", "GET, OPTIONS");
  server.sendHeader("Access-Control-Allow-Headers", "Content-Type");
  server.sendHeader("Cache-Control", "no-store");
}

void handleOptions() {
  sendCorsHeaders();
  server.send(204);
}

void handleSensor() {
  unsigned long now = millis();
  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    refreshSensor();
  }

  sendCorsHeaders();

  bool isFresh = sensorOk && (millis() - lastValidMs <= SENSOR_STALE_MS);
  if (!isFresh) {
    char errBuf[96];
    snprintf(errBuf, sizeof(errBuf),
             "{\"error\":\"MPU6050 unavailable\",\"timestamp\":%lu}",
             millis());
    server.send(503, "application/json", errBuf);
    return;
  }

  char buf[192];
  snprintf(buf, sizeof(buf),
           "{\"ax\":%.4f,\"ay\":%.4f,\"az\":%.4f,\"gx\":%.2f,\"gy\":%.2f,\"gz\":%.2f,\"timestamp\":%lu}",
           latestSample.ax,
           latestSample.ay,
           latestSample.az,
           latestSample.gx,
           latestSample.gy,
           latestSample.gz,
           latestSample.timestamp);

  server.send(200, "application/json", buf);
}

void handleHealth() {
  sendCorsHeaders();
  bool isFresh = sensorOk && (millis() - lastValidMs <= SENSOR_STALE_MS);
  char buf[128];
  snprintf(buf, sizeof(buf),
           "{\"status\":\"%s\",\"sensorOk\":%s,\"timestamp\":%lu}",
           isFresh ? "ok" : "sensor_error",
           isFresh ? "true" : "false",
           millis());
  server.send(isFresh ? 200 : 503, "application/json", buf);
}

void handleNotFound() {
  sendCorsHeaders();
  server.send(404, "application/json", "{\"error\":\"Not found. Use GET /health or GET /sensor\"}");
}

void setup() {
  Serial.begin(115200);
  pinMode(LED_PIN, OUTPUT);
  digitalWrite(LED_PIN, LOW);

  Wire.begin(SDA_PIN, SCL_PIN);
  Wire.setClock(400000);

  if (initMPU6050()) {
    Serial.println("MPU6050 initialised.");
    refreshSensor();
  } else {
    Serial.println("MPU6050 not found! Check SDA(21), SCL(22), VCC(3V3), GND.");
  }

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  Serial.print("Connecting to WiFi");

  unsigned long connectStart = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - connectStart < 15000) {
    delay(400);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    wifiWasConnected = true;
    Serial.print("THUNA ESP32 IP: http://");
    Serial.println(WiFi.localIP());
    Serial.println("Raw sensor endpoint: /sensor");
    Serial.println("Health endpoint: /health");
  } else {
    Serial.println("WiFi initial connection pending; will retry in loop().");
  }

  server.on("/sensor", HTTP_GET, handleSensor);
  server.on("/sensor", HTTP_OPTIONS, handleOptions);
  server.on("/health", HTTP_GET, handleHealth);
  server.on("/health", HTTP_OPTIONS, handleOptions);
  server.onNotFound(handleNotFound);
  server.begin();
}

void loop() {
  unsigned long now = millis();

  if (now - lastSampleMs >= SAMPLE_INTERVAL_MS) {
    lastSampleMs = now;
    refreshSensor();
  }

  bool wifiConnected = (WiFi.status() == WL_CONNECTED);
  if (wifiConnected && !wifiWasConnected) {
    Serial.print("WiFi connected. THUNA ESP32 IP: http://");
    Serial.println(WiFi.localIP());
  } else if (!wifiConnected && wifiWasConnected) {
    Serial.println("WiFi connection lost. HTTP endpoints will resume after reconnect.");
  }
  wifiWasConnected = wifiConnected;

  if (!wifiConnected && now - lastWifiCheckMs >= WIFI_RETRY_INTERVAL_MS) {
    lastWifiCheckMs = now;
    Serial.println("WiFi disconnected. Attempting reconnect...");
    WiFi.disconnect();
    WiFi.begin(WIFI_SSID, WIFI_PASS);
  }

  // LED stays lit only when Wi-Fi is connected and MPU6050 reads are healthy
  bool healthy = wifiConnected && sensorOk && (now - lastValidMs <= SENSOR_STALE_MS);
  digitalWrite(LED_PIN, healthy ? HIGH : LOW);

  server.handleClient();
  delay(2);
}
