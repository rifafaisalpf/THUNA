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
| FOOD | Two to four repeated quick up-and-down movements | I need food |
| WASHROOM | Exactly one complete circle | I want to go to the washroom |
| HELP | Two distinct gentle wrist taps | I need help |

The internal dataset identifier for the washroom gesture remains `WASHROOM`
(recording filenames and stored labels); the interface displays
"I WANT TO GO TO THE WASHROOM".

FOOD and YES both use vertical pitch movement, so they are separated by
pattern, speed and dominance rather than direction. YES accepts 2-3.5 slower
nod cycles; FOOD accepts a tolerant 2-4 cycle band (the central target is
2.5-3.5) inside a faster cycle-duration band. FOOD is not judged on cycle count
alone: speed, rhythm, amplitude consistency, pitch dominance, duration,
strength and a combined confidence score all contribute. A slower movement is
left to YES, while clearly incomplete, irregular, noisy or unrelated fast
patterns are rejected instead of being forced into one label. WASHROOM uses the
separate one-turn circular analysis. HELP requires two short gyro bursts
separated by a bounded quiet gap and only applies when the wrist does not swing
far.

The internal gesture identifier, recording label and recognition output remain
`FOOD`. The interface and text-to-speech message remain "I NEED FOOD".

> **Note:** The gestures are implemented in software and covered by automated
> tests, but the FOOD thresholds are provisional. They were derived from the
> first real FOOD trials recorded on 2026-12-10 plus the existing YES
> recordings, and they still need validation with more people and the physical
> wristband. The old circular FOOD recordings were removed and were not
> converted into the new movement. Do not claim real-world FOOD accuracy until
> the hardware trials have been collected and reviewed.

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
   JSON/CSV files keep timestamps and that every label appears in the dataset.
5. Unplug the ESP32 or leave its Wi-Fi range, then confirm the app reports
   **Connection lost** and recovers after the board returns.
6. Record FOOD and YES trials from the same person back to back. If either
   movement is accepted as the other too often, treat FOOD as not yet reliable
   and re-tune `FOOD_*` in `recognition/config.js` with the new real recordings.
   Do not conclude that FOOD works from simulator data alone.

### Collecting real FOOD and YES recordings

1. Connect the ESP32 wristband and open the **Live Recording Session**.
2. Select `YES`, start recording, and perform the normal slow up-and-down nod
   for 2-3 cycles. Stop and save the trial.
3. Select `I NEED FOOD`, start recording, and perform 2-4 quick up-and-down
   wrist movements (three is the natural target). Stop and save the trial.
   Include some trials that are a little slower, faster, weaker or stronger so
   the tolerance can be checked against real variation.
4. Repeat each label at least 5-10 times with the same person and sensor
   orientation, then repeat with other people if possible.
5. Keep the default JSON format so timestamps and all sensor channels are
   retained. Do not rename or manually edit the saved files.
6. Run the validation/report tests and compare YES with FOOD. If saved FOOD
   trials are frequently recognised as YES (or the reverse), leave the
   thresholds provisional and re-tune the `FOOD_*` values against the new
   recordings. Report the confidence score as well as the label.

## Regional Language and Speech Output

THUNA displays and speaks the recognised message in the language selected under
**User Profile → Preferred language**. Gesture identifiers and the recognition
pipeline are unchanged; only the displayed/spoken text is translated.

Translation packs live in `messages/` (`en.js`, `ml.js`, `hi.js`, `ta.js`) and
are resolved by `messages/index.js`. Each pack contains short gesture labels
(for the "last detected gesture" line), full communication messages, physical
movement descriptions (gesture library), status strings and the test-speech
text. Unknown gesture IDs fall back to English for messages and descriptions,
and to the raw ID for labels, so adding a gesture cannot blank the live monitor.
Communication preferences (language, theme, speech on/off, text on/off, rate
and voice) are stored together in the renderer's local storage under
`thuna:communication-preferences`, so they survive restarts without resetting
each other. The Electron security settings are unchanged (`contextIsolation` on,
`nodeIntegration` off).

| Gesture | English label | Malayalam label | Hindi label | Tamil label |
|---|---|---|---|---|
| YES | YES | അതെ | हाँ | ஆம் |
| NO | NO | ഇല്ല | नहीं | இல்லை |
| FOOD | FOOD | ഭക്ഷണം | खाना | உணவு |
| WASHROOM | WASHROOM | ശൗചാലയം | शौचालय | கழிப்பறை |
| HELP | HELP | സഹായം | मदद | உதவி |

| Gesture | English message | Malayalam message | Hindi message | Tamil message |
|---|---|---|---|---|
| YES | YES | അതെ | हाँ | ஆம் |
| NO | NO | ഇല്ല | नहीं | இல்லை |
| FOOD | I NEED FOOD | എനിക്ക് ഭക്ഷണം വേണം | मुझे खाना चाहिए | எனக்கு உணவு வேண்டும் |
| WASHROOM | I NEED TO USE THE WASHROOM | എനിക്ക് ശൗചാലയത്തിൽ പോകണം | मुझे शौचालय जाना है | எனக்கு கழிப்பறைக்குச் செல்ல வேண்டும் |
| HELP | I NEED HELP | എനിക്ക് സഹായം വേണം | मुझे मदद चाहिए | எனக்கு உதவி வேண்டும் |

| Gesture | English movement description | Malayalam movement description | Hindi movement description | Tamil movement description |
|---|---|---|---|---|
| YES | Wrist movement representing agreement. | കൈത്തണ്ട മുകളിലേക്കും താഴേക്കും ചലിപ്പിക്കുമ്പോൾ യോജിപ്പ് അറിയിക്കുന്നു. | सहमति के लिए कलाई को ऊपर-नीचे हिलाएँ। | ஒப்புதலைக் காட்ட கைமணிக்கட்டை மேலும் கீழும் அசைக்கவும். |
| NO | Side-to-side wrist movement representing disagreement. | കൈത്തണ്ട ഇടത്തോട്ടും വലത്തോട്ടും ചലിപ്പിക്കുമ്പോൾ വിയോജിപ്പ് അറിയിക്കുന്നു. | असहमति के लिए कलाई को दाएँ-बाएँ हिलाएँ। | மறுப்பைக் காட்ட கைமணிக்கட்டை இடமிருந்து வலமாக அசைக்கவும். |
| FOOD | Two to four quick repeated up-and-down wrist movements (three is the natural target). | രണ്ട് മുതൽ നാല് വരെ വേഗത്തിലുള്ള മുകളിലേക്കും താഴേക്കുമുള്ള കൈത്തണ്ട ചലനങ്ങൾ (മൂന്ന് സ്വാഭാവിക ലക്ഷ്യം). | दो से चार बार तेज़ी से कलाई को ऊपर-नीचे हिलाएँ (तीन बार सबसे स्वाभाविक है)। | இரண்டு முதல் நான்கு முறை வேகமாக கைமணிக்கட்டை மேலும் கீழும் அசைக்கவும் (மூன்று முறை இயல்பானது). |
| WASHROOM | One complete circular wrist movement. | ഒരു പൂർണ്ണ വൃത്താകൃതിയിലുള്ള കൈത്തണ്ട ചലനം. | कलाई से एक पूरा गोल घेरा बनाएँ। | கைமணிக்கட்டால் ஒரு முழு வட்டமாக அசைக்கவும். |
| HELP | Two distinct gentle wrist taps. | രണ്ട് വ്യക്തമായ ലഘുവായ കൈത്തണ്ട തട്ടുകൾ. | कलाई से दो हल्की और स्पष्ट थपकियाँ दें। | கைமணிக்கட்டால் இரண்டு தெளிவான மெதுவான தட்டல்கள். |

When a gesture is recognised, the Overview uses the translated short label in
"Last detected gesture" and the translated full message in "Communication
output"; both always use the same selected language. The User Profile preview
and every gesture-library card (name, movement description and communication
message) use that same language pack. Changing the language also re-renders any
gesture that is already on screen, as well as the waiting and rejected-movement
status text, without waiting for the next gesture. Native-speaker review is
recommended before treating the regional copy as final production text.

## Light and Dark Themes

**User Profile → Theme** offers exactly two options, **Light** and **Dark**.
The choice applies immediately to the sidebar, every page, cards, forms,
buttons, live communication panel, gesture library and recording report. It is
saved with the other communication preferences and restored on the next launch
without a restart. Changing the theme never changes the selected language,
speech settings, rate or voice.

- **Light**: pure white canvas and cards, dark green/charcoal text, light grey
  borders and green accents.
- **Dark**: black canvas, `#121212` charcoal cards, white primary text, muted
  grey secondary text and aqua/cyan accents for interactive elements.

Themes are implemented with CSS custom properties in `style.css`. The light
palette lives on `:root` and the dark overrides on `:root[data-theme="dark"]`.
A small inline script in `index.html` applies the saved theme before the first
paint so the application does not flash the wrong colours.

### Manual theme check

1. Open **User Profile** and switch **Theme** between **Light** and **Dark**.
   Confirm the change is immediate on the current page, the sidebar, the form
   controls, the preview panel and the notification/save button.
2. Switch to **Dark**, choose Malayalam, change the speech rate, then restart
   THUNA with `npm.cmd start`. Confirm Dark is restored, Malayalam is still
   selected and the speech rate is unchanged.
3. Recognise a gesture, switch themes, and confirm the "Last detected gesture"
   and "Communication output" text remain visible and readable.
4. Visit the Overview, Device and Gesture library pages plus the recording
   report and confirm no white light-theme panels remain in Dark mode.

Speech uses the browser/Electron **Web Speech API** with BCP-47 tags
(`en-IN`, `ml-IN`, `hi-IN`, `ta-IN`). Voices come from the operating system;
THUNA never uses a cloud service or an unrelated voice. If no voice matches the
selected language, THUNA shows a warning and leaves the text message visible
instead of speaking with the wrong language. Repeated gestures cancel the
previous utterance so speech does not overlap.

### Windows: install and test Malayalam speech

1. Open **Settings → Time & Language → Language & region**.
2. Add **Malayalam** as a language (or open its options if already installed).
3. Under **Language options**, install the **Speech** pack. Windows may require
   a restart or sign-out before the voice appears to applications.
4. Start THUNA with `npm.cmd start` (PowerShell blocks `npm.ps1` on some
   machines).
5. Open **User Profile**, choose **Malayalam (മലയാളം)** and confirm the preview
   label changes to **ഭക്ഷണം** and the preview message changes to
   `എനിക്ക് ഭക്ഷണം വേണം`. Open **Gesture library** and confirm all five cards
   show Malayalam names, movement descriptions and messages, with no English
   left in the translated content.
6. Wait for the voice list to populate, then press **Test speech**. If the list
   is empty, the warning shows the exact missing `ml-IN` voice and the text
   preview still works.
7. Recognise a gesture (or use the live recording/classifier checks) and confirm
   the Overview **Last detected gesture** label is Malayalam (for example
   **ഭക്ഷണം**), the communication message is Malayalam, and the message is
   spoken once. Change the speech rate and confirm the next message uses the
   new rate.

Availability of Malayalam, Hindi and Tamil voices depends on the Windows
version and installed speech packs. The English fallback text is always
available, even when speech is unavailable.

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
| Two-to-four repeat vertical FOOD recognition | Implemented for FOOD (tolerant cycle band, provisional, pending hardware validation) |
| Circular gesture recognition | Implemented for WASHROOM (pending hardware validation) |
| Tap gesture recognition | Implemented for HELP (pending hardware validation) |
| Live recording session | Implemented |
| Text-to-speech | Implemented |
| Regional language support (English, Malayalam, Hindi, Tamil) | Implemented |
| Per-language speech configuration and voice selection | Implemented |
| Caregiver-based personalisation | Planned |
| Local gesture history | Planned |
| Regional language support, including Malayalam | Implemented |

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
- Expanding caregiver customisation of gesture messages.
- Improving the overall desktop application experience.

## Project Repository

**GitHub:** [Rifa Faisal – THUNA](https://github.com/rifafaisalpf/THUNA)

Developed as a project at **Government Model Engineering College, Thrikkakara**.

---

*THUNA – Every gesture deserves to be heard.*
