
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
    const simulator = window.thunaSensorSimulator;
    const storage = window.thunaGestureStorage;
    const analysis = window.thunaGestureAnalysis;
    const validationModel = window.thunaValidationModel;
    const labApi = window.thuna && window.thuna.gestureLab;

    if (!receiver || !processor || !recorder || !classifier) {
        console.error("THUNA: a recognition module failed to load. Live monitoring is unavailable.");
        return;
    }

    const byId = (id) => document.getElementById(id);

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
        simulatorButton: byId("simulatorButton"),
        speakButton: byId("speakButton"),
        voiceEnabled: byId("voiceEnabled"),
        labGestureLabel: byId("labGestureLabel"),
        labFileFormat: byId("labFileFormat"),
        labStartButton: byId("labStartButton"),
        labStopButton: byId("labStopButton"),
        labCancelButton: byId("labCancelButton"),
        labStatus: byId("labStatus"),
        labDirectory: byId("labDirectory"),
        labRefreshButton: byId("labRefreshButton"),
        labAnalyseButton: byId("labAnalyseButton"),
        labClassifyButton: byId("labClassifyButton"),
        labValidateButton: byId("labValidateButton"),
        labRandomSetButton: byId("labRandomSetButton"),
        labRandomProgress: byId("labRandomProgress"),
        labRecordingList: byId("labRecordingList"),
        labReport: byId("labReport")
    };

    const LANGUAGE_CODES = {
        English: "en-US",
        Malayalam: "ml-IN",
        Hindi: "hi-IN",
        Tamil: "ta-IN"
    };

    let connectionState = receiver.getState();
    let recorderState = recorder.getState();
    let lastResult = null;
    let lastSensorPaint = 0;
    let voiceEnabled = ui.voiceEnabled ? ui.voiceEnabled.checked : true;

    let labRecording = null;
    let labLastPaint = 0;
    let isLabClassifying = false;
    let randomSetActive = false;
    let randomSetCount = 0;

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

    function connectionText(state) {
        if (state.source === "simulator") return "Simulator active";
        if (state.status === "connected") return "Connected";
        if (state.status === "connecting") return "Connecting…";
        if (state.status === "error") return "Connection error";
        return "Not connected";
    }

    function connectionDetail(state) {
        if (state.source === "simulator") {
            return "Generating simulated MPU6050 samples at 50 Hz.";
        }
        if (state.status === "connected") {
            return `Receiving live readings from ${endpointHost(state) || "the wristband"}.`;
        }
        if (state.status === "connecting") {
            return "Waiting for the first sensor sample…";
        }
        if (state.status === "error") {
            return state.error || "Unable to reach the wristband.";
        }
        return "Enter the wristband IP address and connect to begin streaming.";
    }

    function isStreamActive() {
        return connectionState.status === "connected" ||
            connectionState.source === "simulator";
    }

    function renderLive() {
        const status = recorderState.status;
        let text = "Awaiting input";
        let dot = "";

        const streamActive = connectionState.status === "connected" ||
            connectionState.source === "simulator";

        if (connectionState.status === "error") {
            text = "Connection error";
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
        if (ui.labStartButton) {
            ui.labStartButton.disabled = !isStreamActive() || Boolean(labRecording) || !labApi;
        }
        if (ui.labStopButton) {
            ui.labStopButton.disabled = !labRecording;
        }
        if (ui.labCancelButton) {
            ui.labCancelButton.disabled = !labRecording;
        }
        if (ui.labGestureLabel) {
            ui.labGestureLabel.disabled = randomSetActive;
        }
        renderRandomProgress();

        document.querySelectorAll("[data-gesture]").forEach((button) => {
            button.disabled = state.source !== "simulator";
        });

        renderLive();
    }

    function renderRecorderStatus(state) {
        recorderState = state;
        renderLive();
    }

    function renderSensor(frame) {
        const now = Date.now();
        if (now - lastSensorPaint < 100) return;
        lastSensorPaint = now;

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

    function speak(text) {
        if (!voiceEnabled || !text) return;
        if (!("speechSynthesis" in window) || typeof SpeechSynthesisUtterance !== "function") {
            return;
        }

        try {
            window.speechSynthesis.cancel();
            const utterance = new SpeechSynthesisUtterance(text);
            const languageSelect = byId("userLanguage");
            utterance.lang = (languageSelect && LANGUAGE_CODES[languageSelect.value]) || "en-US";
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
            if (ui.lastGesture) ui.lastGesture.textContent = result.gesture || "—";
            if (ui.communicationText) ui.communicationText.textContent = result.message || "";
            if (ui.gestureDetail) {
                ui.gestureDetail.textContent =
                    `Recognised at ${new Date().toLocaleTimeString()}`;
            }
            if (ui.gestureDisplay) ui.gestureDisplay.classList.add("has-result");
            speak(result.message);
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

    function updateEndpointPreview() {
        if (!ui.endpointPreview || !ui.esp32Ip) return;
        try {
            ui.endpointPreview.textContent =
                window.thunaSensorReceiver.buildSensorEndpoint(ui.esp32Ip.value);
        } catch (error) {
            ui.endpointPreview.textContent = "Enter a valid IP address";
        }
    }

    if (ui.connectButton) {
        ui.connectButton.addEventListener("click", () => {
            if (simulator && typeof simulator.stop === "function") simulator.stop();
            receiver.connectEsp32(ui.esp32Ip ? ui.esp32Ip.value : "192.168.1.9");
        });
    }

    if (ui.disconnectButton) {
        ui.disconnectButton.addEventListener("click", () => {
            const wasSimulator = receiver.getState().source === "simulator";
            receiver.stop();
            recorder.reset();
            if (wasSimulator && simulator && typeof simulator.stop === "function") {
                simulator.stop();
            }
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

    if (ui.simulatorButton) {
        ui.simulatorButton.addEventListener("click", () => {
            receiver.connectSimulator();
            if (simulator && typeof simulator.start === "function") {
                simulator.start();
            }
        });
    }

    document.querySelectorAll("[data-gesture]").forEach((button) => {
        button.addEventListener("click", () => {
            if (receiver.getState().source !== "simulator") {
                receiver.connectSimulator();
            }
            if (simulator && typeof simulator.triggerSequence === "function") {
                simulator.triggerSequence(button.dataset.gesture, { preStillMs: 1000 });
            }
        });
    });

    if (ui.speakButton) {
        ui.speakButton.addEventListener("click", () => {
            speak(lastResult && lastResult.message);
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

    updateEndpointPreview();
    renderConnection(connectionState);
    renderRecorderStatus(recorderState);

    const initialProcessorState = processor.getState();
    if (initialProcessorState.calibrated) {
        renderCalibration({ status: "completed", calibrationProgress: 1 });
    }

    // ============================================
    // GESTURE RECORDING LAB — collection and analysis only.
    // The existing classifier is used for checks, not modified.
    // ============================================

    function labSetStatus(text) {
        if (ui.labStatus) ui.labStatus.textContent = text;
    }

    function labSetReport(text) {
        if (ui.labReport) ui.labReport.textContent = text;
    }

    function formatBytes(bytes) {
        const value = Number(bytes) || 0;
        if (value < 1024) return `${value} B`;
        if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
        return `${(value / (1024 * 1024)).toFixed(1)} MB`;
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

        const now = Date.now();
        if (now - labLastPaint > 200) {
            labLastPaint = now;
            const count = labRecording.samples.length;
            const duration = count > 1
                ? labRecording.samples[count - 1].elapsedMs
                : 0;
            labSetStatus(`Recording ${labRecording.label}: ${count} samples, ${duration} ms`);
        }
    }

    window.addEventListener("thuna:sensor-processed", collectLabFrame);

    function startLabRecording() {
        if (!labApi || !storage) {
            labSetStatus("Recording storage is unavailable in this window.");
            return;
        }
        if (!isStreamActive()) {
            labSetStatus("Connect the wristband or start the simulator first.");
            return;
        }

        const label = randomSetActive
            ? "UNCLEAR"
            : (ui.labGestureLabel ? ui.labGestureLabel.value : "UNCLEAR");
        labRecording = {
            label,
            format: ui.labFileFormat ? ui.labFileFormat.value : "json",
            source: connectionState.source,
            endpoint: connectionState.endpoint,
            recordingMode: randomSetActive ? "random-unintended" : "intended",
            startedAt: new Date().toISOString(),
            firstTimestamp: null,
            samples: []
        };

        labSetStatus(randomSetActive
            ? `Random movement ${randomSetCount + 1}… perform an ordinary, unintended movement now.`
            : `Recording ${label}… perform the movement now.`);
        renderConnection(connectionState);
    }

    async function stopLabRecording(save) {
        const active = labRecording;
        if (!active) return;

        labRecording = null;
        renderConnection(connectionState);

        if (!save) {
            labSetStatus("Recording cancelled; nothing was saved.");
            return;
        }

        try {
            const recording = storage.buildRecording(active.label, active.samples, {
                source: active.source,
                endpoint: active.endpoint,
                startedAt: active.startedAt
            });
            const saved = await labApi.saveRecording({
                format: active.format,
                recording
            });

            if (randomSetActive && active.label === "UNCLEAR") {
                randomSetCount += 1;
                if (randomSetCount >= 5) {
                    randomSetActive = false;
                    labSetStatus(
                        `Saved ${saved.name}. Random set complete (${randomSetCount}/5). ` +
                        "Run the validation model to test rejection separately."
                    );
                } else {
                    labSetStatus(
                        `Saved ${saved.name} as random movement ` +
                        `${randomSetCount}/5 (${recording.sampleCount} samples).`
                    );
                }
                renderConnection(connectionState);
            } else {
                labSetStatus(`Saved ${saved.name} (${recording.sampleCount} samples).`);
            }

            await refreshLabRecordings({ quiet: true });
        } catch (error) {
            labSetStatus(`Could not save recording: ${error && error.message ? error.message : error}`);
        }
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
                option.value = file.name;
                option.textContent =
                    `${file.name} · ${formatBytes(file.bytes)} · ${new Date(file.modifiedAt).toLocaleString()}`;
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
        ui.labStopButton.addEventListener("click", () => stopLabRecording(true));
    }
    if (ui.labCancelButton) {
        ui.labCancelButton.addEventListener("click", () => stopLabRecording(false));
    }
    if (ui.labRefreshButton) {
        ui.labRefreshButton.addEventListener("click", refreshLabRecordings);
    }
    if (ui.labAnalyseButton) {
        ui.labAnalyseButton.addEventListener("click", analyseLabRecordings);
    }
    if (ui.labClassifyButton) {
        ui.labClassifyButton.addEventListener("click", checkLabRecordings);
    }
    if (ui.labValidateButton) {
        ui.labValidateButton.addEventListener("click", runLabValidation);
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
        labSetStatus("Gesture recording lab unavailable: secure preload API not found.");
        ["labStartButton", "labStopButton", "labCancelButton", "labRefreshButton",
            "labAnalyseButton", "labClassifyButton", "labValidateButton",
            "labRandomSetButton"].forEach((key) => {
            if (ui[key]) ui[key].disabled = true;
        });
    }
})();
