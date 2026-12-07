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
- **Caregiver-Based Personalisation (Planned):** Allows caregivers to assign customised messages to supported gestures according to individual communication needs.
- **Gesture Expansion (In Development):** Supports the addition and refinement of more communication gestures.

## Currently Implemented Gestures

| Gesture | Wrist Movement | Meaning |
|---|---|---|
| YES | Up-and-down movement | Agreement |
| NO | Side-to-side movement | Disagreement |

**Under Development:** I NEED FOOD – Two complete circular wrist movements. This gesture requires further refinement and testing before it can be considered reliable.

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

## Development Status

| Component | Status |
|---|---|
| ESP32 and MPU6050 integration | Implemented |
| I²C sensor communication | Implemented |
| Six-axis motion data acquisition | Implemented |
| Wi-Fi sensor data transmission | Implemented |
| Desktop application interface | Developed |
| Initial gesture recognition | Implemented for YES and NO |
| Text-to-speech | Implemented |
| FOOD gesture recognition | Under development |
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
