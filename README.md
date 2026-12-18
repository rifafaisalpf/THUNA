# THUNA
### Every gesture deserves to be heard.

**A gesture-based assistive communication system that transforms hand movements into meaningful text and speech.**

THUNA is a software-driven assistive communication system designed to help individuals with speech difficulties express their everyday needs through predefined hand and wrist movements. It uses motion-sensing hardware to capture gestures and a desktop application to process sensor data, recognise movements and convert them into text and speech.

---

## About THUNA

Communication is an essential part of everyday life. However, individuals experiencing speech difficulties, including those affected by conditions such as aphasia and dysarthria following a stroke, may face challenges expressing their needs and preferences.

THUNA aims to provide an alternative communication method through simple, predefined gestures.

The system uses an MPU6050 motion sensor connected to an ESP32 microcontroller to capture hand and wrist movements. The collected sensor data is transmitted wirelessly to a desktop application, where software-based processing and gesture recognition identify the performed movement.

Once a gesture is recognised, THUNA displays its corresponding communication message and can convert it into speech.

The project focuses on caregiver-assisted communication, with customisable gesture-to-message assignments being developed to accommodate individual communication needs.

## How THUNA Works

THUNA follows a sensor-to-software communication pipeline.

```text
       Hand / Wrist Movement
                |
                v
         MPU6050 Sensor
                |
                v
          ESP32 Board
                |
                v
       Wi-Fi Data Transmission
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
       Communication Message
                |
          +-----+-----+
          |           |
          v           v
      Text Output  Speech Output
```

**Hardware handles movement input, while the desktop application performs sensor data processing, gesture recognition and communication output.**

## Key Features

### 1. Gesture Recognition
Recognises predefined hand and wrist movements using accelerometer and gyroscope data from the MPU6050 sensor.

### 2. Live Communication
Displays the communication message corresponding to a recognised gesture through the desktop application's communication interface.

### 3. Text-to-Speech
Converts recognised communication messages into spoken output using the Web Speech API.

### 4. Regional Language Support
Supports English, Malayalam, Hindi and Tamil for gesture labels, communication messages and movement descriptions.

### 5. Gesture Analytics
Provides tools for examining recorded sensor data, viewing movement patterns and comparing recordings across gestures. This helps in understanding gesture characteristics and refining recognition logic.

### 6. Gesture Recognition History
Maintains records of recognised gestures and their corresponding communication messages so previous communication activity can be reviewed.

### 7. Caregiver Personalisation
Caregiver personalisation is under development. The intended functionality allows caregivers to assign customised communication messages to supported gestures.

### 8. Application Themes
Provides two interface themes:

- **Light Theme:** White background, subtle grey cards, dark text and green accents.
- **Dark Theme:** Black background, charcoal panels, white text and aqua/cyan accents.

## Supported Gestures

THUNA currently includes five gesture categories.

| Gesture | Movement | Communication Meaning |
|---|---|---|
| YES | Up-and-down wrist movement | Agreement |
| NO | Side-to-side wrist movement | Disagreement |
| FOOD | Repeated wrist movement; detection pattern under refinement | I NEED FOOD |
| WASHROOM | Circular wrist movement; new recordings being analysed for refinement | I NEED TO USE THE WASHROOM |
| HELP | Two distinct gentle wrist taps | I NEED HELP |

**Recognition status:** The initial gesture recognition system is implemented. Recognition patterns, particularly FOOD and WASHROOM, are being refined using recorded sensor data. Recognition consistency and real-hardware validation remain ongoing.

## Gesture Analytics and Data Analysis

THUNA includes a gesture analysis workflow that uses actual MPU6050 recordings to study movement patterns.

The analysis examines:

- Accelerometer readings (Ax, Ay, Az).
- Gyroscope readings (Gx, Gy, Gz).
- Movement duration and intensity.
- Peaks, valleys and orientation changes.
- Repeated movement cycles.
- Differences between individual recordings.

Recordings can be compared to understand similarities and differences between gestures.

The analysis also supports reference-pattern comparison and validation using separate recordings. Uncertain or ambiguous movements should be rejected rather than incorrectly classified.

This functionality supports the refinement of gesture recognition algorithms. Recorded data and analysis results are not treated as proof of real-world recognition accuracy without adequate testing.

## System Architecture

THUNA uses a hardware input layer connected to a software-based processing and communication layer.

### Hardware Components

| Component | Function | Status |
|---|---|---|
| ESP32 DevKit V1 | Acquires sensor data and provides Wi-Fi communication. | Integrated |
| MPU6050 (GY-521) | Captures three-axis acceleration and angular velocity. | Connected to ESP32 |
| MT3608 Boost Converter | Steps up input DC voltage for independent hardware power operation. | Planned |

The ESP32 and MPU6050 are currently connected using a breadboard-based setup. The MT3608 is planned for integration to support independent power operation without requiring a continuous USB connection to a laptop.

### Software Technology Stack

| Technology | Purpose |
|---|---|
| Electron | Desktop application framework |
| HTML | Application structure |
| CSS | Interface design and themes |
| JavaScript | Application logic and gesture recognition |
| Node.js | Application runtime and backend functionality |
| Web Speech API | Text-to-speech functionality |

The ESP32 acquires and transmits sensor readings. The desktop application processes these readings, identifies gestures and generates communication output.

## Getting Started

### Prerequisites

- Node.js and npm.
- Arduino IDE 2.x.
- ESP32 board package.
- ESP32 DevKit V1.
- MPU6050 sensor.
- A 2.4 GHz Wi-Fi network.

### 1. Clone the Repository

```bash
git clone https://github.com/rifafaisalpf/THUNA.git
cd THUNA
```

### 2. Install Dependencies

```bash
npm install
```

### 3. Configure the ESP32

Open the firmware sketch:

```text
hardware/esp32_firmware/esp32_firmware.ino
```

Configure your Wi-Fi credentials by copying `secrets.example.h` to `secrets.h` inside the same firmware folder.

Replace the example credentials with your own 2.4 GHz Wi-Fi network details.

**Important:** Never commit or share your actual `secrets.h` file or Wi-Fi credentials.

### 4. Upload the Firmware

1. Connect the ESP32 to your computer.
2. Open the firmware sketch in Arduino IDE.
3. Select the ESP32 Dev Module board and the correct COM port.
4. Upload the firmware.
5. Open Serial Monitor at 115200 baud.
6. Note the IP address printed by the ESP32.

### 5. Start the Desktop Application

```bash
npm start
```

On Windows PowerShell, use:

```powershell
npm.cmd start
```

Enter the ESP32 IP address in the application and select **Connect**.

The application checks the ESP32 health endpoint before requesting sensor data.

### Device Endpoints

| Endpoint | Purpose |
|---|---|
| `/health` | Checks device connectivity and sensor health. |
| `/sensor` | Provides the latest MPU6050 readings. |

Both endpoints must return valid data for successful device communication.

## Development Status

| Feature | Status |
|---|---|
| ESP32 and MPU6050 integration | Implemented |
| Six-axis sensor data acquisition | Implemented |
| Wi-Fi communication | Implemented |
| Desktop application | Implemented |
| Initial YES and NO recognition | Implemented |
| FOOD gesture recognition | Implemented; refinement ongoing |
| WASHROOM gesture recognition | Implemented; refinement ongoing |
| HELP gesture recognition | Implemented |
| Live Communication | Implemented |
| Text-to-Speech | Implemented |
| English, Malayalam, Hindi and Tamil support | Implemented; voice availability depends on the operating system |
| Gesture Analytics | Implemented; analysis and refinement ongoing |
| Gesture recognition history | Implemented |
| Light and Dark themes | Implemented |
| Caregiver personalisation | In development |
| MT3608 power integration | Planned |

THUNA is currently in the prototype and refinement stage. Further testing is required to improve gesture recognition consistency, validate sensor patterns across different users and stabilise hardware-software integration.

## Future Development

The next development phase focuses on:

- Improving gesture recognition consistency and reliability.
- Refining recognition algorithms using additional real sensor recordings.
- Expanding the gesture library.
- Improving rejection of unintended and ambiguous movements.
- Completing caregiver-based gesture personalisation.
- Integrating the MT3608 power-management module.
- Improving hardware independence and overall system responsiveness.
- Conducting further testing with different users and movement variations.

## Project Repository

**GitHub:** [Rifa Faisal – THUNA](https://github.com/rifafaisalpf/THUNA)

**Project Domain:** Software Development

---

*THUNA – Every gesture deserves to be heard.*
