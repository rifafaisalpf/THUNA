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
- **Live Recording Session:** Captures timestamped ESP32/MPU6050 time-series data for tuning and validation.
- **Caregiver-Based Personalisation (Planned):** Allows caregivers to assign customised messages to supported gestures according to individual communication needs.
- **Gesture Expansion (In Development):** Supports the addition and refinement of more communication gestures.

## Currently Implemented Gestures

| Gesture | Wrist Movement | Meaning |
|---|---|---|
| YES | Up-and-down movement | Agreement |
| NO | Side-to-side movement | Disagreement |
| FOOD | Exactly two complete circles in the same direction | I need food |
| WASHROOM | Exactly one complete circle | I need the washroom |
| HELP | Two distinct gentle wrist taps | I need help |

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

Both endpoints are served by `hardware/esp32_firmware.ino`. The IP is not
hardcoded in the recognition code; enter the address printed on the ESP32
serial monitor.

## Testing with Hardware

The repository tests exercise recognition, persistence, and connection error
paths with simulated data. They do not prove that a physical MPU6050 and ESP32
behave the same way. Before relying on the new gestures:

1. Flash `hardware/esp32_firmware.ino`, open the serial monitor, and note the
   ESP32 IP address.
2. Connect from the desktop app and confirm the status changes to **Connected**
   only after `/health` and `/sensor` both return valid data.
3. Record several YES, NO, FOOD, WASHROOM, and HELP trials. Check the recorded
   JSON/CSV files keep timestamps and that FOOD files include the detected
   direction and circle count.
4. Unplug the ESP32 or leave its Wi-Fi range, then confirm the app reports
   **Connection lost** and recovers after the board returns.
5. Compare FOOD and WASHROOM trials from the same person. If an unfinished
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
| Regional language support, including Malayalam | Planned |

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
- Introducing regional language support, including Malayalam.
- Improving the overall desktop application experience.

## Project Repository

**GitHub:** [Rifa Faisal – THUNA](https://github.com/rifafaisalpf/THUNA)

Developed as a project at **Government Model Engineering College, Thrikkakara**.

---

*THUNA – Every gesture deserves to be heard.*
