
// PAGE NAVIGATION
const navLinks = document.querySelectorAll(".nav-link");
const pageSections = document.querySelectorAll(".page-section");

function showPage(targetId) {

    pageSections.forEach(section => {
        section.classList.remove("active");
    });

    navLinks.forEach(link => {
        link.classList.remove("active");
    });

    const targetSection = document.getElementById(targetId);

    if (targetSection) {
        targetSection.classList.add("active");
    }

    const activeLink = document.querySelector(
        `.nav-link[href="#${targetId}"]`
    );

    if (activeLink) {
        activeLink.classList.add("active");
    }
}

navLinks.forEach(link => {
    link.addEventListener("click", function(event) {

        event.preventDefault();

        const targetId = this.getAttribute("href").substring(1);

        showPage(targetId);

    });
});

// DASHBOARD CARD LINKS
document.querySelectorAll('a[href="#profile"], a[href="#device"]').forEach(link => {

    link.addEventListener("click", function(event) {

        event.preventDefault();

        const targetId = this.getAttribute("href").substring(1);

        showPage(targetId);

    });

});

const profileForm = document.getElementById("profileForm");

function displayProfile(user) {
    document.getElementById("previewName").textContent = user.name;
    document.getElementById("previewAvatar").textContent =
        user.name.charAt(0).toUpperCase();

    document.getElementById("previewAge").textContent =
        user.age + (Number(user.age) === 1 ? " year old" : " years old");

    document.getElementById("previewLanguage").textContent = user.language;

    document.getElementById("previewPreferences").textContent =
        user.preferences || "Not added";

    document.getElementById("profileStatus").textContent = "Profile saved";
}

if (profileForm) {
    profileForm.addEventListener("submit", function(event) {
        event.preventDefault();

        const user = {
            name: document.getElementById("userName").value.trim(),
            age: document.getElementById("userAge").value,
            language: document.getElementById("userLanguage").value,
            preferences: document.getElementById("userPreferences").value.trim()
        };

        localStorage.setItem("thunaUser", JSON.stringify(user));
        localStorage.removeItem("careRingUser");
        displayProfile(user);

        alert("Profile saved successfully!");
    });
}

function loadSavedProfile() {
    const rawThuna = localStorage.getItem("thunaUser");
    const rawLegacy = localStorage.getItem("careRingUser");
    const rawProfile = rawThuna || rawLegacy;

    if (!rawProfile) {
        return;
    }

    try {
        const user = JSON.parse(rawProfile);

        // Migrate legacy CareRing profile storage once valid JSON is confirmed
        if (!rawThuna && rawLegacy) {
            localStorage.setItem("thunaUser", rawLegacy);
            localStorage.removeItem("careRingUser");
        }

        document.getElementById("userName").value = user.name || "";
        document.getElementById("userAge").value = user.age || "";
        document.getElementById("userLanguage").value = user.language || "";
        document.getElementById("userPreferences").value =
            user.preferences || "";

        displayProfile(user);
    } catch (error) {
        console.error("Error loading profile:", error);
    }
}

loadSavedProfile();

if (window.thuna) {
    console.log("THUNA Desktop:", window.thuna.appName);
    console.log("Operating System:", window.thuna.platform);
}


// ============================================
// PHASE 6 — LIVE SENSOR PIPELINE
// sensorReceiver -> sensorProcessor -> gestureRecorder -> classifier
// Uses the default instances already wired through browser events.
// ============================================

(function () {
    "use strict";

    const receiver = window.thunaSensorReceiver && window.thunaSensorReceiver.defaultReceiver;
    const processor = window.thunaSensorProcessor && window.thunaSensorProcessor.defaultProcessor;
    const recorder = window.thunaGestureRecorder && window.thunaGestureRecorder.defaultRecorder;
    const classifier = window.thunaClassifier && window.thunaClassifier.defaultClassifier;
    const storage = window.thunaGestureStorage;
    const analysis = window.thunaGestureAnalysis;
    const validationModel = window.thunaValidationModel;
    const labApi = window.thuna && window.thuna.gestureLab;
    const experimentalComparison = window.thunaExperimentalPlaneComparison;
    const gestureProfiles = window.thunaGestureProfiles;

    if (!receiver || !processor || !recorder || !classifier) {
        console.error("THUNA: a recognition module failed to load. Live monitoring is unavailable.");
        return;
    }

    const byId = (id) => document.getElementById(id);

    // Internal identifiers (YES, NO, FOOD, WASHROOM, HELP, UNCLEAR) are kept
    // in the dataset; only the text shown to the user changes.
    const displayGestureLabel = (label) =>
        (storage && typeof storage.displayLabel === "function"
            ? storage.displayLabel(label)
            : String(label || "UNCLEAR"));

    const ui = {
        overviewConnectionText: byId("overviewConnectionText"),
        overviewConnectionDetail: byId("overviewConnectionDetail"),
        overviewStatusDot: byId("overviewStatusDot"),
        deviceConnectionText: byId("deviceConnectionText"),
        deviceConnectionDetail: byId("deviceConnectionDetail"),
        deviceStatusDot: byId("deviceStatusDot"),
        liveStatusText: byId("liveStatusText"),
        liveStatusDot: byId("liveStatusDot"),
        gestureDisplay: byId("gestureDisplay"),
        lastGesture: byId("lastGesture"),
        communicationText: byId("communicationText"),
        gestureDetail: byId("gestureDetail"),
        esp32Ip: byId("esp32Ip"),
        connectButton: byId("connectButton"),
        disconnectButton: byId("disconnectButton"),
        endpointPreview: byId("endpointPreview"),
        sensorMotion: byId("sensorMotion"),
        sensorOrientation: byId("sensorOrientation"),
        sensorPackets: byId("sensorPackets"),
        calibrateButton: byId("calibrateButton"),
        calibrationProgressFill: byId("calibrationProgressFill"),
        calibrationStatus: byId("calibrationStatus"),
        speakButton: byId("speakButton"),
        voiceEnabled: byId("voiceEnabled"),
        userLanguage: byId("userLanguage"),
        outputLanguage: byId("outputLanguage"),
        labGestureLabel: byId("labGestureLabel"),
        labFileFormat: byId("labFileFormat"),
        labStartButton: byId("labStartButton"),
        labStopButton: byId("labStopButton"),
        labSaveButton: byId("labSaveButton"),
        labCancelButton: byId("labCancelButton"),
        labRecordingState: byId("labRecordingState"),
        labMetricLabel: byId("labMetricLabel"),
        labDuration: byId("labDuration"),
        labSampleCount: byId("labSampleCount"),
        liveAx: byId("liveAx"),
        liveAy: byId("liveAy"),
        liveAz: byId("liveAz"),
        liveGx: byId("liveGx"),
        liveGy: byId("liveGy"),
        liveGz: byId("liveGz"),
        liveRoll: byId("liveRoll"),
        livePitch: byId("livePitch"),
        liveYaw: byId("liveYaw"),
        labStatus: byId("labStatus"),
        labDirectory: byId("labDirectory"),
        labRefreshButton: byId("labRefreshButton"),
        labAnalyseButton: byId("labAnalyseButton"),
        profileAnalyseButton: byId("profileAnalyseButton"),
        labClassifyButton: byId("labClassifyButton"),
        labValidateButton: byId("labValidateButton"),
        labRandomSetButton: byId("labRandomSetButton"),
        labRandomProgress: byId("labRandomProgress"),
        labRecordingList: byId("labRecordingList"),
        labReport: byId("labReport"),
        expMovementType: byId("expMovementType"),
        expStatus: byId("expStatus"),
        expAnalyseButton: byId("expAnalyseButton")
    };

    // The interface stays in English. Only the final communication message is
    // translated, and the matching language voice is used for speech output.
    const LANGUAGE_CODES = {
        English: "en-US",
        Malayalam: "ml-IN",
        Tamil: "ta-IN"
    };

    const COMMUNICATION_MESSAGES = {
        English: {
            YES: "YES",
            NO: "NO",
            FOOD: "I NEED FOOD",
            WASHROOM: "I WANT TO GO TO THE WASHROOM",
            HELP: "I NEED HELP"
        },
        Malayalam: {
            YES: "അതെ",
            NO: "അല്ല",
            FOOD: "എനിക്ക് ഭക്ഷണം വേണം",
            WASHROOM: "എനിക്ക് ശുചിമുറിയിൽ പോകണം",
            HELP: "എനിക്ക് സഹായം വേണം"
        },
        Tamil: {
            YES: "ஆம்",
            NO: "இல்லை",
            FOOD: "எனக்கு உணவு வேண்டும்",
            WASHROOM: "நான் கழிவறைக்குச் செல்ல வேண்டும்",
            HELP: "எனக்கு உதவி வேண்டும்"
        }
    };

    let connectionState = receiver.getState();
    let recorderState = recorder.getState();
    let lastResult = null;
    let lastSensorPaint = 0;
    let voiceEnabled = ui.voiceEnabled ? ui.voiceEnabled.checked : true;

    let labRecording = null;
    let pendingLabRecording = null;
    let labLastPaint = 0;
    let isLabClassifying = false;
    let randomSetActive = false;
    let randomSetCount = 0;

    function normaliseLanguage(value) {
        return LANGUAGE_CODES[value] ? value : "English";
    }

    function getSelectedLanguage() {
        if (ui.outputLanguage && LANGUAGE_CODES[ui.outputLanguage.value]) {
            return ui.outputLanguage.value;
        }
        if (ui.userLanguage && LANGUAGE_CODES[ui.userLanguage.value]) {
            return ui.userLanguage.value;
        }
        return "English";
    }

    // Only the detected gesture's communication message is translated.
    // Gesture names, movement descriptions and every interface label stay English.
    function communicationTextFor(result) {
        if (!result || !result.recognized) return "";

        const language = getSelectedLanguage();
        const key = String(result.gesture || "").trim().toUpperCase();
        const table = COMMUNICATION_MESSAGES[language];

        if (language === "English") {
            return result.message || (table && table[key]) || key;
        }

        return (table && table[key]) || result.message || key;
    }

    function updateCommunicationOutput() {
        if (!lastResult || !lastResult.recognized) return;
        if (ui.communicationText) {
            ui.communicationText.textContent = communicationTextFor(lastResult);
        }
    }

    function applyLanguage(value) {
        const language = normaliseLanguage(value);

        if (ui.outputLanguage) ui.outputLanguage.value = language;
        if (ui.userLanguage) ui.userLanguage.value = language;

        const previewLanguage = byId("previewLanguage");
        if (previewLanguage) previewLanguage.textContent = language;

        updateCommunicationOutput();
    }

    function setDot(dot, name) {
        if (!dot) return;
        dot.classList.remove("connected", "connecting", "error", "recording");
        if (name) dot.classList.add(name);
    }

    function endpointHost(state) {
        if (!state || !state.endpoint) return "";
        try {
            return new URL(state.endpoint).host;
        } catch (error) {
            return state.endpoint;
        }
    }

    const CONNECTION_ERROR_LABELS = {
        DEVICE_UNREACHABLE: "ESP32 not reachable",
        HEALTH_ENDPOINT_FAILED: "Health check failed",
        HEALTH_TIMEOUT: "Health check timed out",
        SENSOR_ENDPOINT_FAILED: "Sensor endpoint failed",
        SENSOR_TIMEOUT: "Sensor request timed out",
        INVALID_SENSOR_DATA: "Invalid sensor data",
        CONNECTION_LOST: "Connection lost",
        INVALID_ENDPOINT: "Invalid IP address"
    };

    function connectionText(state) {
        if (state.status === "connected") return "Connected";
        if (state.status === "connecting") return "Connecting…";
        if (state.status === "error") {
            return CONNECTION_ERROR_LABELS[state.errorCode] || "Connection error";
        }
        return "Not connected";
    }

    function connectionDetail(state) {
        if (state.status === "connected") {
            return `Receiving live readings from ${endpointHost(state) || "the wristband"}.`;
        }
        if (state.status === "connecting") {
            if (state.phase === "health") {
                return "Checking the ESP32 /health endpoint before polling sensor data…";
            }
            return "Waiting for the first sensor sample…";
        }
        if (state.status === "error") {
            return state.error || "Unable to reach the wristband.";
        }
        return "Enter the wristband IP address and connect to begin receiving data from the real ESP32 device.";
    }

    function isStreamActive() {
        return connectionState.status === "connected";
    }

    function renderLive() {
        const status = recorderState.status;
        let text = "Awaiting input";
        let dot = "";

        const streamActive = connectionState.status === "connected";

        if (connectionState.status === "error") {
            text = connectionText(connectionState);
            dot = "error";
        } else if (streamActive && status === "RECORDING") {
            text = "Recording gesture…";
            dot = "recording";
        } else if (streamActive && status === "HOLD_STILL") {
            text = "Hold still to arm";
            dot = "connecting";
        } else if (connectionState.status === "connected") {
            text = status === "READY" ? "Listening for gestures" : "Sensor connected";
            dot = "connected";
        } else if (connectionState.status === "connecting") {
            text = "Connecting…";
            dot = "connecting";
        }

        if (ui.liveStatusText) ui.liveStatusText.textContent = text;
        setDot(ui.liveStatusDot, dot);
    }

    function renderConnection(state) {
        connectionState = state;
        const label = connectionText(state);
        const detail = connectionDetail(state);
        const dotName = state.status === "error"
            ? "error"
            : (state.status === "connected" ? "connected" : "connecting");

        if (ui.overviewConnectionText) ui.overviewConnectionText.textContent = label;
        if (ui.overviewConnectionDetail) ui.overviewConnectionDetail.textContent = detail;
        setDot(ui.overviewStatusDot, state.status === "disconnected" ? "" : dotName);

        if (ui.deviceConnectionText) ui.deviceConnectionText.textContent = label;
        if (ui.deviceConnectionDetail) ui.deviceConnectionDetail.textContent = detail;
        setDot(ui.deviceStatusDot, state.status === "disconnected" ? "" : dotName);

        if (ui.connectButton) {
            ui.connectButton.disabled = state.status === "connected" || state.status === "connecting";
        }
        if (ui.disconnectButton) {
            ui.disconnectButton.disabled = !state.isRunning;
        }
        if (ui.calibrateButton) {
            ui.calibrateButton.disabled = !state.isRunning;
        }
        renderLabControls();
        renderRandomProgress();

        renderLive();
    }

    function renderRecorderStatus(state) {
        recorderState = state;
        renderLive();
    }

    function setText(element, value) {
        if (element) element.textContent = value;
    }

    function renderLiveReadings(frame) {
        const raw = frame.raw || {};
        const fmt = (value, digits) => Number(value || 0).toFixed(digits);

        setText(ui.liveAx, fmt(raw.ax, 2));
        setText(ui.liveAy, fmt(raw.ay, 2));
        setText(ui.liveAz, fmt(raw.az, 2));
        setText(ui.liveGx, fmt(raw.gx, 1));
        setText(ui.liveGy, fmt(raw.gy, 1));
        setText(ui.liveGz, fmt(raw.gz, 1));
        setText(ui.liveRoll, fmt(frame.roll, 1));
        setText(ui.livePitch, fmt(frame.pitch, 1));
        setText(ui.liveYaw, fmt(frame.yaw, 1));
    }

    function renderSensor(frame) {
        const now = Date.now();
        if (now - lastSensorPaint < 100) return;
        lastSensorPaint = now;

        renderLiveReadings(frame);

        if (ui.sensorMotion) {
            ui.sensorMotion.textContent = `${frame.motion.toFixed(1)} °/s`;
        }
        if (ui.sensorOrientation) {
            const fmt = (value) => (Math.round(value * 10) / 10).toFixed(1);
            ui.sensorOrientation.textContent =
                `${fmt(frame.roll)}° / ${fmt(frame.pitch)}° / ${fmt(frame.yaw)}°`;
        }
        if (ui.sensorPackets) {
            ui.sensorPackets.textContent = String(receiver.getState().packetCount || 0);
        }
    }

    function renderCalibration(detail) {
        const progress = typeof detail.calibrationProgress === "number"
            ? Math.max(0, Math.min(1, detail.calibrationProgress))
            : 0;

        if (ui.calibrationProgressFill) {
            ui.calibrationProgressFill.style.width = `${Math.round(progress * 100)}%`;
        }

        const labels = {
            started: "Calibrating — keep still…",
            in_progress: `Calibrating — ${Math.round(progress * 100)}%`,
            completed: "Calibrated — ready for gestures",
            cancelled: "Calibration cancelled",
            idle: "Not calibrated"
        };

        if (ui.calibrationStatus) {
            ui.calibrationStatus.textContent = labels[detail.status] || "Not calibrated";
        }
    }

    function findVoice(languageCode) {
        if (!("speechSynthesis" in window) || typeof window.speechSynthesis.getVoices !== "function") {
            return null;
        }

        const voices = window.speechSynthesis.getVoices() || [];
        const voiceLang = (voice) => String(voice.lang || "").toLowerCase().replace(/_/g, "-");
        const wanted = String(languageCode || "").toLowerCase().replace(/_/g, "-");
        const base = wanted.split("-")[0];

        return voices.find((voice) => voiceLang(voice) === wanted)
            || voices.find((voice) => voiceLang(voice).startsWith(base))
            || null;
    }

    function speak(text) {
        if (!voiceEnabled || !text) return;
        if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance !== "function") {
            return;
        }

        try {
            window.speechSynthesis.cancel();
            const language = getSelectedLanguage();
            const languageCode = LANGUAGE_CODES[language] || "en-US";
            const utterance = new SpeechSynthesisUtterance(text);
            utterance.lang = languageCode;

            const voice = findVoice(languageCode);
            if (voice) utterance.voice = voice;

            utterance.rate = 0.95;
            window.speechSynthesis.speak(utterance);
        } catch (error) {
            console.warn("THUNA: speech output unavailable:", error);
        }
    }

    function renderResult(result) {
        if (!result || isLabClassifying) return;
        lastResult = result;

        if (result.recognized) {
            if (ui.lastGesture) {
                ui.lastGesture.textContent = result.gesture
                    ? displayGestureLabel(result.gesture)
                    : "—";
            }

            const output = communicationTextFor(result);
            if (ui.communicationText) ui.communicationText.textContent = output;
            if (ui.gestureDetail) {
                ui.gestureDetail.textContent =
                    `Recognised at ${new Date().toLocaleTimeString()}`;
            }
            if (ui.gestureDisplay) ui.gestureDisplay.classList.add("has-result");
            speak(output);
        } else {
            if (ui.lastGesture) ui.lastGesture.textContent = "—";
            if (ui.communicationText) {
                ui.communicationText.textContent = result.ignored ? "Movement ignored" : "Gesture not clear";
            }
            if (ui.gestureDetail) {
                ui.gestureDetail.textContent = result.reason || result.debug || "Try the gesture again.";
            }
            console.warn("THUNA: gesture not recognised:", result.reason || result.debug, result.diagnostics || "");
            if (ui.gestureDisplay) ui.gestureDisplay.classList.remove("has-result");
        }
    }

    const ESP32_IP_STORAGE_KEY = "thuna:esp32-ip";

    function loadSavedEsp32Ip() {
        try {
            return window.localStorage.getItem(ESP32_IP_STORAGE_KEY) || "";
        } catch (error) {
            return "";
        }
    }

    function saveEsp32Ip(value) {
        try {
            window.localStorage.setItem(ESP32_IP_STORAGE_KEY, value);
        } catch (error) {
            // Storage can be unavailable in locked-down windows; connecting
            // still works, the address just will not be remembered.
        }
    }

    function updateEndpointPreview() {
        if (!ui.endpointPreview || !ui.esp32Ip) return;
        const value = String(ui.esp32Ip.value || "").trim();
        if (!value) {
            ui.endpointPreview.textContent = "http://<ESP32 IP>/sensor";
            return;
        }
        try {
            ui.endpointPreview.textContent =
                window.thunaSensorReceiver.buildSensorEndpoint(value);
        } catch (error) {
            ui.endpointPreview.textContent = "Enter a valid IP address";
        }
    }

    if (ui.esp32Ip) {
        ui.esp32Ip.value = loadSavedEsp32Ip();
    }

    if (ui.connectButton) {
        ui.connectButton.addEventListener("click", () => {
            const value = ui.esp32Ip ? String(ui.esp32Ip.value || "").trim() : "";
            if (value) saveEsp32Ip(value);
            receiver.connectEsp32(value);
        });
    }

    if (ui.disconnectButton) {
        ui.disconnectButton.addEventListener("click", () => {
            if (labRecording) stopLabRecording();
            receiver.stop();
            recorder.reset();
            if (ui.lastGesture) ui.lastGesture.textContent = "--";
            if (ui.communicationText) ui.communicationText.textContent = "Waiting for a gesture...";
            if (ui.gestureDetail) {
                ui.gestureDetail.textContent = "The identified sentence will appear here.";
            }
            if (ui.gestureDisplay) ui.gestureDisplay.classList.remove("has-result");
            lastResult = null;
        });
    }

    if (ui.calibrateButton) {
        ui.calibrateButton.addEventListener("click", () => {
            processor.startCalibration(50);
        });
    }

    if (ui.speakButton) {
        ui.speakButton.addEventListener("click", () => {
            speak(communicationTextFor(lastResult));
        });
    }

    if (ui.outputLanguage) {
        ui.outputLanguage.addEventListener("change", () => {
            applyLanguage(ui.outputLanguage.value);
        });
    }

    if (ui.userLanguage) {
        ui.userLanguage.addEventListener("change", () => {
            applyLanguage(ui.userLanguage.value);
        });
    }

    if (ui.voiceEnabled) {
        ui.voiceEnabled.addEventListener("change", () => {
            voiceEnabled = ui.voiceEnabled.checked;
            if (!voiceEnabled && "speechSynthesis" in window) {
                window.speechSynthesis.cancel();
            }
        });
    }

    if (ui.esp32Ip) {
        ui.esp32Ip.addEventListener("input", updateEndpointPreview);
    }

    window.addEventListener("thuna:connection-status", (event) => renderConnection(event.detail));
    window.addEventListener("thuna:gesture-status", (event) => renderRecorderStatus(event.detail));
    window.addEventListener("thuna:sensor-processed", (event) => renderSensor(event.detail));
    window.addEventListener("thuna:calibration", (event) => renderCalibration(event.detail));
    window.addEventListener("thuna:gesture-result", (event) => renderResult(event.detail));

    applyLanguage((ui.userLanguage && ui.userLanguage.value)
        || (ui.outputLanguage && ui.outputLanguage.value));

    updateEndpointPreview();
    renderConnection(connectionState);
    renderRecorderStatus(recorderState);

    const initialProcessorState = processor.getState();
    if (initialProcessorState.calibrated) {
        renderCalibration({ status: "completed", calibrationProgress: 1 });
    }

    // ============================================
    // LIVE RECORDING SESSION — captures real ESP32 sensor time-series
    // into the existing gesture dataset. Analysis helpers reuse the
    // existing classifier and validation modules without modifying them.
    // ============================================

    function labSetStatus(text) {
        if (ui.labStatus) ui.labStatus.textContent = text;
    }

    function labSetReport(text) {
        if (!ui.labReport) return;
        if ('value' in ui.labReport) ui.labReport.value = text;
        else ui.labReport.textContent = text;
    }
    function labSetReportHtml(html) {
        if (!ui.labReport) return;
        ui.labReport.innerHTML = html;
    }

    function formatBytes(bytes) {
        const value = Number(bytes) || 0;
        if (value < 1024) return `${value} B`;
        if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
        return `${(value / (1024 * 1024)).toFixed(1)} MB`;
    }

    function formatDuration(ms) {
        const value = Math.max(0, Number(ms) || 0);
        if (value < 1000) return `${Math.round(value)} ms`;
        return `${(value / 1000).toFixed(2)} s`;
    }

    function currentLabRecording() {
        return labRecording || pendingLabRecording;
    }

    function updateLabMetrics() {
        const current = currentLabRecording();
        const samples = current ? current.samples : [];
        const count = samples.length;
        const duration = count > 1 ? samples[count - 1].elapsedMs : 0;
        const label = current
            ? (pendingLabRecording && !randomSetActive && ui.labGestureLabel
                ? ui.labGestureLabel.value
                : current.label)
            : "—";

        setText(ui.labMetricLabel, current ? displayGestureLabel(label) : label);
        setText(ui.labDuration, formatDuration(duration));
        setText(ui.labSampleCount, String(count));
    }

    function setRecordingBadge() {
        if (!ui.labRecordingState) return;

        let text = "Idle";
        let stateClass = "";
        if (labRecording) {
            text = "Recording";
            stateClass = "is-recording";
        } else if (pendingLabRecording) {
            text = "Ready to save";
            stateClass = "is-pending";
        }

        ui.labRecordingState.textContent = text;
        ui.labRecordingState.classList.remove("is-recording", "is-pending");
        if (stateClass) ui.labRecordingState.classList.add(stateClass);
    }

    function renderLabControls() {
        const active = Boolean(labRecording);
        const pending = Boolean(pendingLabRecording);
        const canStart = isStreamActive()
            && connectionState.source === "esp32"
            && !active
            && !pending
            && Boolean(labApi);

        if (ui.labStartButton) ui.labStartButton.disabled = !canStart;
        if (ui.labStopButton) ui.labStopButton.disabled = !active;
        if (ui.labSaveButton) ui.labSaveButton.disabled = active || !pending;
        if (ui.labCancelButton) ui.labCancelButton.disabled = !active && !pending;
        if (ui.labGestureLabel) ui.labGestureLabel.disabled = active || randomSetActive;
        if (ui.labFileFormat) ui.labFileFormat.disabled = active;

        setRecordingBadge();
        updateLabMetrics();
    }

    function collectLabFrame(event) {
        if (!labRecording || !storage) return;

        const frame = event.detail || {};
        const raw = frame.raw || {};
        const timestamp = Number(frame.timestamp);
        if (!Number.isFinite(timestamp)) return;

        if (labRecording.firstTimestamp === null) {
            labRecording.firstTimestamp = timestamp;
        }

        if (labRecording.samples.length >= 10000) return;

        labRecording.samples.push({
            timestamp,
            elapsedMs: timestamp - labRecording.firstTimestamp,
            ax: Number(raw.ax) || 0,
            ay: Number(raw.ay) || 0,
            az: Number(raw.az) || 0,
            gx: Number(raw.gx) || 0,
            gy: Number(raw.gy) || 0,
            gz: Number(raw.gz) || 0,
            roll: Number(frame.roll) || 0,
            pitch: Number(frame.pitch) || 0,
            yaw: Number(frame.yaw) || 0,
            motion: Number(frame.motion) || 0
        });
        labRecording.lastTimestamp = timestamp;

        const now = Date.now();
        if (now - labLastPaint > 200) {
            labLastPaint = now;
            updateLabMetrics();
            const count = labRecording.samples.length;
            const duration = count > 1 ? labRecording.samples[count - 1].elapsedMs : 0;
            labSetStatus(
                `Recording ${displayGestureLabel(labRecording.label)} — ` +
                `${count} samples, ${formatDuration(duration)}.`
            );
        }
    }

    window.addEventListener("thuna:sensor-processed", collectLabFrame);

    function startLabRecording() {
        if (!labApi || !storage) {
            labSetStatus("Recording storage is unavailable in this window.");
            return;
        }
        if (!isStreamActive() || connectionState.source !== "esp32") {
            labSetStatus("Connect the real ESP32 wristband to start recording live data.");
            return;
        }
        if (pendingLabRecording) {
            labSetStatus("Save or discard the stopped recording before starting a new one.");
            return;
        }

        const expType = ui.expMovementType ? ui.expMovementType.value : "wrist_cone";
        const expLabels = {
            wrist_cone: "EXPERIMENTAL_WRIST_CONE",
            horizontal: "EXPERIMENTAL_HORIZONTAL_CIRCLE",
            vertical_plane: "EXPERIMENTAL_VERTICAL_CIRCLE",
            still_baseline: "EXPERIMENTAL_STILL_BASELINE"
        };
        const useExp = expType && expLabels[expType];
        const label = randomSetActive && !useExp
            ? "UNCLEAR"
            : (useExp ? expLabels[expType] : (ui.labGestureLabel ? ui.labGestureLabel.value : "UNCLEAR"));
        labRecording = {
            label,
            format: ui.labFileFormat ? ui.labFileFormat.value : "json",
            source: connectionState.source,
            endpoint: connectionState.endpoint,
            recordingMode: randomSetActive && !useExp ? "random-unintended" : "intended",
            experimentalType: useExp ? expType : undefined,
            startedAt: new Date().toISOString(),
            firstTimestamp: null,
            lastTimestamp: null,
            samples: []
        };
        labLastPaint = 0;

        setRecordingBadge();
        updateLabMetrics();
        const msg = useExp
            ? `Recording experiment: ${displayGestureLabel(label)}. Perform the movement now.`
            : (randomSetActive
                ? `Random movement ${randomSetCount + 1}… perform an ordinary, unintended movement now.`
                : `Recording ${displayGestureLabel(label)} — perform the movement now.`);
        labSetStatus(msg);
        renderConnection(connectionState);
    }

    function stopLabRecording() {
        const active = labRecording;
        if (!active) return;

        labRecording = null;

        if (!active.samples.length) {
            pendingLabRecording = null;
            labSetStatus("Stopped before any samples were captured; nothing to save.");
        } else {
            pendingLabRecording = active;
            const count = active.samples.length;
            const duration = count > 1 ? active.samples[count - 1].elapsedMs : 0;
            labSetStatus(
                `Recording stopped — ${count} samples captured over ` +
                `${formatDuration(duration)}. Choose a label, then select Save Recording.`
            );
        }

        renderConnection(connectionState);
    }

    async function saveLabRecording() {
        const stopped = pendingLabRecording;
        if (!stopped || !labApi) return;

        const label = randomSetActive
            ? "UNCLEAR"
            : (ui.labGestureLabel ? ui.labGestureLabel.value : stopped.label);
        const format = ui.labFileFormat ? ui.labFileFormat.value : stopped.format;

        // FOOD trials keep the detected circle direction and completed-turn
        // count as extra trial information. This reuses the same analysis
        // module used by the offline checks; saving still succeeds if the
        // analysis cannot run.
        let foodDirection = "none";
        let foodCircleCount = 0;
        if (label === "FOOD" && analysis) {
            try {
                const metrics = analysis.analyseRecording({
                    label,
                    samples: stopped.samples
                });
                if (metrics && metrics.circle) {
                    foodDirection = metrics.circle.direction || "none";
                    foodCircleCount = metrics.circle.completedTurns || 0;
                }
            } catch (error) {
                console.warn("THUNA: FOOD circle metadata unavailable:", error);
            }
        }

        try {
            const recording = storage.buildRecording(label, stopped.samples, {
                source: stopped.source,
                endpoint: stopped.endpoint,
                startedAt: stopped.startedAt,
                foodDirection,
                foodCircleCount,
                experimentalType: stopped.experimentalType
            });
            const saved = await labApi.saveRecording({
                format,
                recording
            });

            pendingLabRecording = null;

            if (randomSetActive && label === "UNCLEAR") {
                randomSetCount += 1;
                if (randomSetCount >= 5) {
                    randomSetActive = false;
                    labSetStatus(
                        `Saved ${displayGestureLabel(label)}. Random set complete ` +
                        `(${randomSetCount}/5). ` +
                        "Run the validation model to test rejection separately."
                    );
                } else {
                    labSetStatus(
                        `Saved ${displayGestureLabel(label)} as random movement ` +
                        `${randomSetCount}/5 (${recording.sampleCount} samples).`
                    );
                }
            } else {
                const foodNote = label === "FOOD"
                    ? ` Circle: ${foodCircleCount} complete, ${foodDirection}.`
                    : "";
                labSetStatus(
                    `Saved ${displayGestureLabel(label)} — ` +
                    `${recording.sampleCount} samples, ` +
                    `${formatDuration(recording.durationMs)}.${foodNote}`
                );
            }

            await refreshLabRecordings({ quiet: true });
            renderConnection(connectionState);
        } catch (error) {
            labSetStatus(`Could not save recording: ${error && error.message ? error.message : error}`);
        }
    }

    function discardLabRecording() {
        labRecording = null;
        pendingLabRecording = null;
        labSetStatus("Recording discarded; nothing was saved.");
        renderConnection(connectionState);
    }

    async function refreshLabRecordings(options) {
        if (!labApi || !ui.labRecordingList) return [];
        const quiet = Boolean(options && options.quiet);

        try {
            const files = await labApi.listRecordings();
            const previouslySelected = new Set(
                Array.from(ui.labRecordingList.selectedOptions).map((option) => option.value)
            );

            ui.labRecordingList.innerHTML = "";
            files.forEach((file) => {
                const option = document.createElement("option");
                const label = file.label || String(file.name || "").split("_")[0];
                option.value = file.name;
                option.title = file.name;
                option.textContent =
                    `${displayGestureLabel(label)} · ${formatBytes(file.bytes)} · ` +
                    `${new Date(file.modifiedAt).toLocaleString()}`;
                option.selected = previouslySelected.has(file.name);
                ui.labRecordingList.appendChild(option);
            });

            if (!quiet) {
                labSetStatus(`${files.length} recording${files.length === 1 ? "" : "s"} available.`);
            }
            return files;
        } catch (error) {
            labSetStatus(`Could not list recordings: ${error && error.message ? error.message : error}`);
            return [];
        }
    }

    async function loadSelectedRecordings() {
        if (!labApi || !ui.labRecordingList) {
            throw new Error("Recording storage is unavailable in this window.");
        }

        const options = Array.from(ui.labRecordingList.options);
        const selected = options.filter((option) => option.selected).map((option) => option.value);
        const names = selected.length ? selected : options.map((option) => option.value);

        if (!names.length) {
            throw new Error("No recordings yet. Record a gesture first.");
        }

        const recordings = [];
        for (const name of names) {
            const recording = await labApi.loadRecording(name);
            recording.name = name;
            recordings.push(recording);
        }
        return recordings;
    }

    async function analyseLabRecordings() {
        if (!analysis) {
            labSetReport("Analysis module is unavailable.");
            return;
        }

        try {
            const recordings = await loadSelectedRecordings();

            // Rich, data-driven report: per-gesture statistics, individual
            // readings, charts, reference profiles, pairwise similarity and a
            // held-out profile check. This covers every label found in the
            // selected recordings (including WASHROOM and HELP) instead of a
            // fixed whitelist.
            if (gestureProfiles && typeof gestureProfiles.renderAnalysisHtml === "function") {
                labSetReportHtml(gestureProfiles.renderAnalysisHtml(recordings));
                labSetStatus(
                    `Analysed ${recordings.length} recording` +
                    `${recordings.length === 1 ? "" : "s"} with reference profiles.`
                );
                return;
            }

            const entries = recordings.map((recording) => ({
                name: recording.name,
                label: recording.label,
                metrics: analysis.analyseRecording(recording)
            }));
            const summary = analysis.summariseRecordings(entries);
            labSetReport(analysis.formatSummary(summary));
            labSetStatus(`Analysed ${recordings.length} recording${recordings.length === 1 ? "" : "s"}.`);
        } catch (error) {
            labSetReport(`Analysis failed: ${error && error.message ? error.message : error}`);
            labSetStatus("Analysis failed.");
        }
    }

    async function runProfileValidation() {
        if (!gestureProfiles || typeof gestureProfiles.renderValidationHtml !== "function") {
            labSetReport("Reference-profile module is unavailable.");
            return;
        }

        try {
            const recordings = await loadSelectedRecordings();
            labSetReportHtml(gestureProfiles.renderValidationHtml(recordings));
            labSetStatus(
                "Reference-profile validation complete (train/validation separated). " +
                "Production classifier unchanged."
            );
        } catch (error) {
            labSetReport(`Reference-profile check failed: ${error && error.message ? error.message : error}`);
            labSetStatus("Reference-profile check failed.");
        }
    }

    async function runExperimentalPlaneAnalysis() {
        if (!experimentalComparison) {
            labSetReport("Experimental plane comparison module is unavailable.");
            return;
        }
        try {
            const recordings = await loadSelectedRecordings();
            const analyses = recordings.map((recording) => {
                const rec = Object.assign({}, recording, {
                    name: recording.name,
                    experimentalType: recording.experimentalType || recording.experimental_type || (
                        String(recording.label || '').startsWith('EXPERIMENTAL_')
                            ? (recording.label === 'EXPERIMENTAL_WRIST_CONE' ? 'wrist_cone'
                                : recording.label === 'EXPERIMENTAL_HORIZONTAL_CIRCLE' ? 'horizontal'
                                    : recording.label === 'EXPERIMENTAL_VERTICAL_CIRCLE' ? 'vertical_plane'
                                        : recording.label === 'EXPERIMENTAL_STILL_BASELINE' ? 'still_baseline'
                                            : null)
                            : null
                    )
                });
                return experimentalComparison.analyseRecording(rec);
            });
            if (typeof experimentalComparison.renderAnalysisHtml === "function") {
                labSetReportHtml(experimentalComparison.renderAnalysisHtml(analyses, recordings));
            } else {
                labSetReport(experimentalComparison.formatAnalysisReport(analyses));
            }
            labSetStatus(`Experimental plane analysis complete for ${recordings.length} recording${recordings.length === 1 ? '' : 's'}.`);
        } catch (error) {
            labSetReport(`Experimental analysis failed: ${error && error.message ? error.message : error}`);
            labSetStatus("Experimental analysis failed.");
        }
    }

    async function checkLabRecordings() {
        if (!analysis || !window.thunaClassifier || !window.thunaClassifier.createClassifier) {
            labSetReport("Classifier check is unavailable.");
            return;
        }

        try {
            const recordings = await loadSelectedRecordings();
            const instance = window.thunaClassifier.createClassifier();
            const results = [];
            const unsubscribe = instance.onResult((result) => results.push(result));

            // Prevent lab checks from updating the live Overview UI or speaking.
            isLabClassifying = true;
            try {
                recordings.forEach((recording) => {
                    instance.classifyRecording(analysis.toClassifierRecording(recording));
                });
            } finally {
                isLabClassifying = false;
                unsubscribe();
            }

            const rows = results.map((result, index) => ({
                file: recordings[index] && recordings[index].name,
                label: recordings[index] && recordings[index].label,
                recognized: result.recognized,
                gesture: result.gesture,
                reason: result.reason,
                debug: result.debug
            }));

            labSetReport(analysis.formatClassifierResults(rows));
            labSetStatus(`Checked ${recordings.length} recording${recordings.length === 1 ? "" : "s"}.`);
        } catch (error) {
            labSetReport(`Classifier check failed: ${error && error.message ? error.message : error}`);
            labSetStatus("Classifier check failed.");
        }
    }

    function renderRandomProgress() {
        if (!ui.labRandomProgress) return;

        if (randomSetActive) {
            ui.labRandomProgress.textContent =
                `Random movement set active: ${randomSetCount}/5 saved. Label forced to UNCLEAR.`;
            ui.labRandomProgress.classList.add("lab-progress-active");
        } else if (randomSetCount >= 5) {
            ui.labRandomProgress.textContent =
                `Random set complete: ${randomSetCount} ordinary movements saved as UNCLEAR.`;
            ui.labRandomProgress.classList.remove("lab-progress-active");
        } else {
            ui.labRandomProgress.textContent =
                "Record at least five ordinary, unintended movements as UNCLEAR.";
            ui.labRandomProgress.classList.remove("lab-progress-active");
        }

        if (ui.labRandomSetButton) {
            ui.labRandomSetButton.textContent = randomSetActive
                ? `Cancel random set (${randomSetCount}/5)`
                : `Start random set (${randomSetCount}/5)`;
        }
    }

    function toggleRandomSet() {
        if (randomSetActive) {
            randomSetActive = false;
            labSetStatus(`Random set paused at ${randomSetCount}/5. Nothing else was changed.`);
        } else {
            randomSetActive = true;
            if (ui.labGestureLabel) ui.labGestureLabel.value = "UNCLEAR";
            labSetStatus(
                `Random set started. Record five ordinary, unintended movements ` +
                `(${randomSetCount}/5 already saved).`
            );
        }
        renderConnection(connectionState);
    }

    async function runLabValidation() {
        if (!analysis || !validationModel) {
            labSetReport("Validation model is unavailable.");
            return;
        }

        try {
            const recordings = await loadSelectedRecordings();
            const model = validationModel.createValidationModel();
            const rows = recordings.map((recording) => {
                const result = model.classifyRecording(recording);
                return {
                    file: recording.name,
                    label: recording.label,
                    recognized: result.recognized,
                    gesture: result.gesture,
                    reason: result.reason,
                    debug: result.debug
                };
            });

            labSetReport(validationModel.formatValidationResults(rows));
            labSetStatus(
                `Validation model checked ${recordings.length} recording` +
                `${recordings.length === 1 ? "" : "s"}. Production classifier unchanged.`
            );
        } catch (error) {
            labSetReport(`Validation check failed: ${error && error.message ? error.message : error}`);
            labSetStatus("Validation check failed.");
        }
    }

    if (ui.labStartButton) {
        ui.labStartButton.addEventListener("click", startLabRecording);
    }
    if (ui.labStopButton) {
        ui.labStopButton.addEventListener("click", stopLabRecording);
    }
    if (ui.labSaveButton) {
        ui.labSaveButton.addEventListener("click", saveLabRecording);
    }
    if (ui.labCancelButton) {
        ui.labCancelButton.addEventListener("click", discardLabRecording);
    }
    if (ui.labGestureLabel) {
        ui.labGestureLabel.addEventListener("change", updateLabMetrics);
    }
    if (ui.labRefreshButton) {
        ui.labRefreshButton.addEventListener("click", refreshLabRecordings);
    }
    if (ui.labAnalyseButton) {
        ui.labAnalyseButton.addEventListener("click", analyseLabRecordings);
    }
    if (ui.profileAnalyseButton) {
        ui.profileAnalyseButton.addEventListener("click", runProfileValidation);
    }
    if (ui.labClassifyButton) {
        ui.labClassifyButton.addEventListener("click", checkLabRecordings);
    }
    if (ui.labValidateButton) {
        ui.labValidateButton.addEventListener("click", runLabValidation);
    }
    if (ui.expAnalyseButton) {
        ui.expAnalyseButton.addEventListener("click", runExperimentalPlaneAnalysis);
    }
    if (ui.expMovementType) {
        ui.expMovementType.addEventListener("change", function () {
            if (ui.expStatus) {
                const display = ui.expMovementType.options[ui.expMovementType.selectedIndex].text;
                ui.expStatus.textContent = `Selected: ${display}. Use Start/Stop Recording above to save an experimental recording.`;
            }
        });
    }
    if (ui.labRandomSetButton) {
        ui.labRandomSetButton.addEventListener("click", toggleRandomSet);
    }

    if (labApi && labApi.getDirectory) {
        labApi.getDirectory()
            .then((directory) => {
                if (ui.labDirectory) {
                    ui.labDirectory.textContent = `Recording folder: ${directory}`;
                }
                return refreshLabRecordings();
            })
            .catch((error) => {
                labSetStatus(`Recording folder unavailable: ${error && error.message ? error.message : error}`);
            });
    } else {
        labSetStatus("Live recording session unavailable: secure preload API not found.");
        ["labStartButton", "labStopButton", "labSaveButton", "labCancelButton",
            "labRefreshButton", "labAnalyseButton", "profileAnalyseButton",
            "labClassifyButton", "labValidateButton", "labRandomSetButton"].forEach((key) => {
            if (ui[key]) ui[key].disabled = true;
        });
    }
})();
