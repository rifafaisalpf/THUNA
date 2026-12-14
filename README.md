# THUNA – Gesture-Based Assistive Communication System

**Every gesture deserves to be heard.**

THUNA is a software-driven assistive communication system designed primarily for individuals with speech difficulties, particularly those affected by conditions such as aphasia or dysarthria following a stroke, who retain sufficient movement in at least one hand.

The system recognises predefined wrist movements and translates them into meaningful text and speech through a desktop application. It aims to provide an alternative way for individuals to communicate their everyday needs, thoughts and preferences.

---

## Project Overview

THUNA combines motion sensing, gesture recognition and a desktop-based communication interface.

An MPU6050 motion sensor captures wrist movements, while an ESP32 collects and transmits the sensor data over Wi-Fi. The THUNA desktop application processes the incoming data, identifies supported gestures and displays the corresponding messages. Recognised messages can also be converted into speech using text-to-speech functionality.

The application is designed around caregiver-assisted operation, with gesture-to-message personalisation planned as a future feature.

## Key Features

- **Gesture Recognition:** Identifies predefined wrist movements using motion sensor data.
- **Live Monitoring:** Displays incoming sensor activity through the desktop application.
- **Text-Based Communication:** Converts recognised gestures into meaningful text messages.
- **Text-to-Speech:** Provides spoken output for recognised messages.
- **Multilingual Output:** Translates only the communication message and speaks it with the matching voice in English, Malayalam or Tamil. The application interface, gesture names and movement descriptions stay in English.
- **Live Recording Session:** Captures timestamped ESP32/MPU6050 time-series data for tuning and validation.
- **Caregiver-Based Personalisation (Planned):** Allows caregivers to assign customised messages to supported gestures according to individual communication needs.
- **Gesture Expansion (In Development):** Supports the addition and refinement of more communication gestures.

## Currently Implemented Gestures

| Gesture | Wrist Movement | Meaning |
|---|---|---|
| YES | Up-and-down movement | Agreement |
| NO | Side-to-side movement | Disagreement |
| FOOD | Exactly two complete circles in the same direction | I need food |
| WASHROOM | Exactly one complete circle | I want to go to the washroom |
| HELP | Two distinct gentle wrist taps | I need help |

The internal dataset identifier for the washroom gesture remains `WASHROOM`
(recording filenames and stored labels); the interface displays
"I WANT TO GO TO THE WASHROOM".

FOOD and WASHROOM reuse the same circular-motion analysis and differ only by
the number of completed turns. Mixed-direction FOOD pairs and extra partial
arcs are rejected. HELP requires two short gyro bursts separated by a bounded
quiet gap and only applies when the wrist does not swing far.

> **Note:** The five gestures are implemented in software and covered by
> automated tests, but FOOD vs WASHROOM separation and the HELP tap pattern
> still need validation with recordings from the physical wristband. An
> unfinished two-circle FOOD attempt can currently look like an intentional
> WASHROOM, so do not claim reliable five-gesture recognition until hardware
> trials have been collected and reviewed.

### Data-driven gesture analysis

The desktop **Gesture lab** loads the stored MPU6050 recordings and builds a
reference profile for each gesture from the real sensor traces:

- Recordings are grouped by their stored label (YES, NO, FOOD, WASHROOM, HELP).
- A deterministic split holds out the last part of each group for validation, so
  a recording is never used both to build a profile and to score it.
- Profiles combine resampled, min-max-normalised orientation/gyro traces
  (compared with DTW) and duration/cycle/turn features, so speed and duration
  differences do not dominate the match.
- *Analyse patterns* reports per-gesture average/median/standard deviation,
  individual readings and charts, the reference template, pairwise similarity
  between recordings, and a held-out validation/confusion matrix.
- Uncertain or ambiguous matches are rejected as UNKNOWN/UNCLEAR instead of
  being forced into the nearest gesture.

This analysis is read-only: it never deletes recordings and does not change the
production classifier or the live ESP32 recording path. The WASHROOM label is
displayed as "I WANT TO GO TO THE WASHROOM" while the stored identifier remains
`WASHROOM`.

## System Architecture

THUNA follows a sensor-to-application architecture:

```text
MPU6050 Motion Sensor
        |
        v
ESP32 Microcontroller
        |
        v
Wi-Fi Communication
        |
        v
THUNA Desktop Application
        |
        v
Sensor Data Processing
        |
        v
Gesture Recognition
        |
        v
Message Display
        |
        v
Text-to-Speech Output
```

The ESP32 is responsible for sensor data acquisition and wireless transmission, while the desktop application handles data processing, gesture classification and communication-related features.

## Technology Stack

### Software

| Technology | Purpose |
|---|---|
| Electron | Desktop application framework |
| HTML | Application structure |
| CSS | User interface styling |
| JavaScript | Application logic and gesture recognition |
| Node.js | Application runtime and backend functionality |
| Web Speech API | Text-to-speech output |

### Hardware

| Component | Purpose |
|---|---|
| ESP32 DevKit V1 | Microcontroller and Wi-Fi communication |
| MPU6050 (GY-521) | Accelerometer and gyroscope for motion sensing |

## Firmware Setup (Arduino IDE)

The ESP32 sketch is:

```text
hardware/esp32_firmware/esp32_firmware.ino
```

Arduino requires the sketch folder name to match the `.ino` file name, and a
header included with `#include "secrets.h"` must be in that same sketch folder.
That is why the real `secrets.h` belongs beside `esp32_firmware.ino`, not in the
parent `hardware/` folder.

### 1. Install the ESP32 board package

1. Install Arduino IDE 2.x.
2. Open **File > Preferences** (Windows/Linux) or **Arduino IDE > Settings**
   (macOS).
3. Add this URL to **Additional boards manager URLs**:
   `https://espressif.github.io/arduino-esp32/package_esp32_index.json`
4. Open **Tools > Board > Boards Manager**, search for **esp32** by
   **Espressif Systems**, and install it.
5. No third-party libraries are needed. The sketch only uses `Wire`, `WiFi`,
   and `WebServer`, which ship with the ESP32 board package. It does not use
   `Adafruit_MPU6050`; it reads the sensor directly over I2C.

### 2. Configure Wi-Fi credentials safely

1. In File Explorer, open `hardware/esp32_firmware/`.
2. Copy `secrets.example.h` and rename the copy to `secrets.h` in the same
   folder.
3. Open `secrets.h` and replace `YOUR_WIFI_SSID` and `YOUR_WIFI_PASSWORD` with
   your own 2.4 GHz Wi-Fi details. The ESP32 does not support 5 GHz networks.
4. Never commit, paste, or share `secrets.h`. `.gitignore` already excludes the
   real file while keeping `secrets.example.h` tracked. If `secrets.h` is
   missing, the sketch stops with a compiler message that points back to the
   template instead of the old bare `fatal error` line.

The folder should contain:

```text
hardware/esp32_firmware/
  esp32_firmware.ino
  secrets.example.h   (tracked template)
  secrets.h           (your local credentials, ignored by Git)
```

### 3. Open the sketch and upload

1. Open `hardware/esp32_firmware/esp32_firmware.ino` in Arduino IDE. Do not open
   `secrets.h` as the sketch.
2. Connect the ESP32 by USB.
3. Choose **Tools > Board > ESP32 Arduino > ESP32 Dev Module**. The repository
   compile check uses the equivalent board ID `esp32:esp32:esp32`.
4. Choose **Tools > Port** and select the ESP32 COM port.
5. Click **Upload**. If connecting fails, hold the **BOOT** button, start the
   upload, and release **BOOT** when `Connecting...` appears.
6. Open **Tools > Serial Monitor** and set the baud rate to **115200**.
7. Wait for a line such as `THUNA ESP32 IP: http://192.168.1.42`. That is the
   address to enter in the desktop app. The built-in LED on GPIO 2 stays lit
   only while Wi-Fi is connected and MPU6050 readings are healthy.

### 4. Test the endpoints in a browser

Open these URLs on the same Wi-Fi network, replacing the example IP:

```text
http://192.168.1.42/health
http://192.168.1.42/sensor
```

A healthy board returns:

```json
{"status":"ok","sensorOk":true,"timestamp":123456}
```

```json
{"ax":0.01,"ay":-0.02,"az":1.00,"gx":1.20,"gy":-0.40,"gz":0.30,"timestamp":123456}
```

The `/sensor` values are accelerometer in **g**, gyroscope in **degrees/second**,
and `timestamp` in **milliseconds since the ESP32 booted**. If `/health` returns
HTTP 503 with `"sensor_error"`, the MPU6050 is not producing fresh data.

### 5. Connect from the desktop app

1. Start the app with `npm.cmd start` (or `npm start` on macOS/Linux).
2. Enter the IP shown in Serial Monitor, then select **Connect**.
3. The app calls `/health` first. It only starts polling `/sensor` and shows
   **Connected** after a valid sample arrives.
4. If the IP changes after a router reboot, enter the new address. The app
   remembers the last address you used on this computer.

### 6. Troubleshooting

| Symptom | Check |
|---|---|
| `fatal error: secrets.h: No such file or directory` | Copy `secrets.example.h` to `secrets.h` **inside** `hardware/esp32_firmware/`. Make sure the file is not named `secrets.h.txt`. |
| Board or COM port not listed | Install the USB serial driver, use a data-capable USB cable, and try another port. |
| No IP printed in Serial Monitor | Check the SSID/password, use a 2.4 GHz network, and confirm the serial baud rate is 115200. |
| `/health` returns 503 / `sensor_error` | Check MPU6050 power (3V3), GND, SDA to GPIO 21, SCL to GPIO 22, and AD0 to GND (address 0x68). |
| `/health` works in a browser but the app cannot reach it | Confirm the PC and ESP32 are on the same network/VLAN, allow the app through the firewall, and ping the IP from the PC. |
| App says **Connected** then **Connection lost** | The board rebooted, lost Wi-Fi, or changed IP. The app retries automatically; check Serial Monitor for the current IP. |
| IP changes after every reboot | Reserve a fixed DHCP address for the ESP32 in the router. |

## Device Connection

The desktop app accepts a configurable ESP32 IP address and remembers the last
address you used locally. On **Connect** it:

1. Calls `GET /health` to confirm the board is reachable and the MPU6050 is
   providing fresh samples.
2. Polls `GET /sensor` only after the health check succeeds.
3. Reports a distinct message for each failure: board unreachable, health
   check failed, sensor endpoint failed, invalid/missing sensor data, or a
   connection lost after packets were received.
4. Retries the health check with exponential backoff after network/HTTP
   failures.

Both endpoints are served by
`hardware/esp32_firmware/esp32_firmware.ino`. The IP is not hardcoded in the
recognition code; enter the address printed on the ESP32 serial monitor.

## Testing with Hardware

The repository tests exercise recognition, persistence, and connection error
paths with simulated data. They do not prove that a physical MPU6050 and ESP32
behave the same way. Before relying on the new gestures:

1. Flash `hardware/esp32_firmware/esp32_firmware.ino`, open the serial monitor,
   and note the ESP32 IP address.
2. Open `/health` and `/sensor` in a browser on the same network and confirm
   both return valid JSON before opening the desktop app.
3. Connect from the desktop app and confirm the status changes to **Connected**
   only after `/health` and `/sensor` both return valid data.
4. Record several YES, NO, FOOD, WASHROOM, and HELP trials. Check the recorded
   JSON/CSV files keep timestamps and that FOOD files include the detected
   direction and circle count.
5. Unplug the ESP32 or leave its Wi-Fi range, then confirm the app reports
   **Connection lost** and recovers after the board returns.
6. Compare FOOD and WASHROOM trials from the same person. If an unfinished
   two-circle FOOD attempt is accepted as WASHROOM, treat the pair as not yet
   reliable and adjust the movement vocabulary rather than only the thresholds.

## Development Status

| Component | Status |
|---|---|
| ESP32 and MPU6050 integration | Implemented |
| I²C sensor communication | Implemented |
| Six-axis motion data acquisition | Implemented |
| Wi-Fi sensor data transmission | Implemented |
| ESP32 connection diagnostics | Implemented |
| Desktop application interface | Developed |
| Initial gesture recognition | Implemented for YES and NO |
| Circular gesture recognition | Implemented for FOOD and WASHROOM (pending hardware validation) |
| Tap gesture recognition | Implemented for HELP (pending hardware validation) |
| Live recording session | Implemented |
| Text-to-speech | Implemented |
| Caregiver-based personalisation | Planned |
| Local gesture history | Planned |
| Regional language output (English, Malayalam, Tamil) | Implemented |

The prototype is currently being refined, with further testing required to improve gesture recognition consistency and overall application responsiveness.

## Future Development

The upcoming development phase will focus on:

- Improving gesture classification accuracy and consistency.
- Expanding the gesture library towards 10 gestures, with at least 8 reliably recognised and tested gestures as the target.
- Improving rejection of unclear and unintended movements.
- Completing and stabilising hardware-software integration.
- Introducing caregiver-based gesture-to-message personalisation.
- Developing personalised gesture calibration.
- Implementing local storage for recognised gesture history.
- Improving text-to-speech responsiveness.
- Improving the overall desktop application experience.

## Project Repository

**GitHub:** [Rifa Faisal – THUNA](https://github.com/rifafaisalpf/THUNA)

Developed as a project at **Government Model Engineering College, Thrikkakara**.

---

*THUNA – Every gesture deserves to be heard.*
