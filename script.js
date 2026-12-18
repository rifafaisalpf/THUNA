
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
document.querySelectorAll('a[href="#profile"], a[href="#device"], a[href="#gestures"]').forEach(link => {

    link.addEventListener("click", function(event) {

        event.preventDefault();

        const targetId = this.getAttribute("href").substring(1);

        showPage(targetId);

    });

});

const profileForm = document.getElementById("profileForm");

// The topbar avatar shows the user's initial, matching the profile preview.
function profileInitial(name) {
    const trimmed = String(name === undefined || name === null ? "" : name).trim();
    if (!trimmed) return "T";
    // Array.from keeps a multi-code-point first character intact.
    return Array.from(trimmed)[0].toUpperCase();
}

function applyProfileAvatar(name) {
    const avatar = document.querySelector(".profile-avatar");
    if (!avatar) return;
    avatar.textContent = profileInitial(name);
}

function displayProfile(user) {
    document.getElementById("previewName").textContent = user.name;
    document.getElementById("previewAvatar").textContent = profileInitial(user.name);
    applyProfileAvatar(user.name);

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

        document.dispatchEvent(new CustomEvent("thuna:profile-saved", {
            detail: user
        }));

        alert("Profile saved successfully!");
    });
}

function loadSavedProfile() {
    const rawThuna = localStorage.getItem("thunaUser");
    const rawLegacy = localStorage.getItem("careRingUser");
    const rawProfile = rawThuna || rawLegacy;

    if (!rawProfile) {
        applyProfileAvatar("");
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
    const analyticsModule = window.thunaGestureAnalytics;
    const validationModel = window.thunaValidationModel;
    const labApi = window.thuna && window.thuna.gestureLab;
    const experimentalComparison = window.thunaExperimentalPlaneComparison;
    const gestureProfiles = window.thunaGestureProfiles;
    const messagesModule = window.thunaMessages;
    const liveOutputModule = window.thunaLiveOutput;
    const historyModule = window.thunaCommunicationHistory;
    const speechModule = window.thunaSpeech;
    const preferencesModule = window.thunaCommunicationPreferences;
    const gestureLibraryModule = window.thunaGestureLibrary;

    if (!receiver || !processor || !recorder || !classifier) {
        console.error("THUNA: a recognition module failed to load. Live monitoring is unavailable.");
        return;
    }

    const byId = (id) => document.getElementById(id);

    // Internal identifiers (YES, NO, FOOD, WASHROOM, HELP, UNCLEAR) are kept
    // in the dataset. Gesture-related display text (names/descriptions) follows
    // the selected communication language; the general interface stays English.
    const displayGestureLabel = (label, language) => {
        const raw = String(label === undefined || label === null ? "" : label).trim();
        const lang = language || (preferences ? preferences.language : UI_LANGUAGE);
        if (messagesModule && typeof messagesModule.hasLabel === "function" &&
            messagesModule.hasLabel(raw)) {
            return messagesModule.getLabel(raw, lang);
        }
        return storage && typeof storage.displayLabel === "function"
            ? storage.displayLabel(raw)
            : raw || "UNCLEAR";
    };

    const ui = {
        overviewConnectionText: byId("overviewConnectionText"),
        overviewConnectionDetail: byId("overviewConnectionDetail"),
        overviewStatusDot: byId("overviewStatusDot"),
        deviceConnectionText: byId("deviceConnectionText"),
        deviceConnectionDetail: byId("deviceConnectionDetail"),
        deviceStatusDot: byId("deviceStatusDot"),
        liveStatusText: byId("liveStatusText"),
        liveStatusDot: byId("liveStatusDot"),
        liveEmpty: byId("liveEmpty"),
        gestureDisplay: byId("gestureDisplay"),
        lastGesture: byId("lastGesture"),
        communicationText: byId("communicationText"),
        gestureDetail: byId("gestureDetail"),
        copyMessageButton: byId("copyMessageButton"),
        copyFeedback: byId("copyFeedback"),
        overviewLastUpdate: byId("overviewLastUpdate"),
        systemRecognitionText: byId("systemRecognitionText"),
        systemRecognitionDetail: byId("systemRecognitionDetail"),
        systemRecognitionDot: byId("systemRecognitionDot"),
        systemSpeechText: byId("systemSpeechText"),
        systemSpeechDetail: byId("systemSpeechDetail"),
        systemSpeechDot: byId("systemSpeechDot"),
        systemLanguageText: byId("systemLanguageText"),
        systemLanguageDetail: byId("systemLanguageDetail"),
        recentActivityList: byId("recentActivityList"),
        recentActivityEmpty: byId("recentActivityEmpty"),
        viewHistoryButton: byId("viewHistoryButton"),
        quickHistoryButton: byId("quickHistoryButton"),
        historyDialog: byId("historyDialog"),
        historyList: byId("historyList"),
        historyEmpty: byId("historyEmpty"),
        historyCloseButton: byId("historyCloseButton"),
        historyClearButton: byId("historyClearButton"),
        historyFeedback: byId("historyFeedback"),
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
        speechEnabled: byId("speechEnabled"),
        textEnabled: byId("textEnabled"),
        speechRate: byId("speechRate"),
        speechRateValue: byId("speechRateValue"),
        voiceSelect: byId("voiceSelect"),
        voiceStatus: byId("voiceStatus"),
        testSpeechButton: byId("testSpeechButton"),
        themeSelect: byId("themeSelect"),
        gestureLibraryCount: byId("gestureLibraryCount"),
        gestureAssignmentForm: byId("gestureAssignmentForm"),
        gestureAssignmentSelect: byId("gestureAssignmentSelect"),
        gestureAssignmentInput: byId("gestureAssignmentInput"),
        gestureAssignmentSave: byId("gestureAssignmentSave"),
        gestureAssignmentRemove: byId("gestureAssignmentRemove"),
        gestureAssignmentFeedback: byId("gestureAssignmentFeedback"),
        gestureAssignmentList: byId("gestureAssignmentList"),
        gestureAssignmentEmpty: byId("gestureAssignmentEmpty"),
        languagePreview: byId("languagePreview"),
        previewGestureLabel: byId("previewGestureLabel"),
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
        expAnalyseButton: byId("expAnalyseButton"),
        grGestureSelect: byId("grGestureSelect"),
        grRecordingList: byId("grRecordingList"),
        grRefreshButton: byId("grRefreshButton"),
        grViewButton: byId("grViewButton"),
        grDeleteButton: byId("grDeleteButton"),
        grStatus: byId("grStatus"),
        grStats: byId("grStats"),
        grCharts: byId("grCharts"),
        gaRecordingCount: byId("gaRecordingCount"),
        gaRecordingState: byId("gaRecordingState"),
        gaGestureSelect: byId("gaGestureSelect"),
        gaStartButton: byId("gaStartButton"),
        gaStopButton: byId("gaStopButton"),
        gaSaveButton: byId("gaSaveButton"),
        gaCancelButton: byId("gaCancelButton"),
        gaMetricLabel: byId("gaMetricLabel"),
        gaMetricSamples: byId("gaMetricSamples"),
        gaMetricDuration: byId("gaMetricDuration"),
        gaLiveStatus: byId("gaLiveStatus"),
        gaFilterSelect: byId("gaFilterSelect"),
        gaRecordingList: byId("gaRecordingList"),
        gaRefreshButton: byId("gaRefreshButton"),
        gaViewButton: byId("gaViewButton"),
        gaCompareButton: byId("gaCompareButton"),
        gaDeleteButton: byId("gaDeleteButton"),
        gaStatus: byId("gaStatus"),
        gaStats: byId("gaStats"),
        gaCharts: byId("gaCharts")
    };

    const LANGUAGE_CODES = {
        English: "en-IN",
        Malayalam: "ml-IN",
        Hindi: "hi-IN",
        Tamil: "ta-IN"
    };

    // The dashboard interface is always English. The selected communication
    // language only changes the recognised message and the voice used to
    // speak it.
    const UI_LANGUAGE = "en";
    const UI_LOCALE = "en-IN";

    const DEFAULT_PREFERENCES = {
        language: "en",
        theme: "light",
        speechEnabled: true,
        textEnabled: true,
        rate: 0.95,
        voiceName: ""
    };

    function getLocalStorage() {
        try {
            return window.localStorage;
        } catch (error) {
            return null;
        }
    }

    const preferenceStorage = getLocalStorage();
    const preferenceStore = preferencesModule
        ? preferencesModule.createStore(preferenceStorage)
        : null;
    const historyStore = historyModule
        ? historyModule.createHistory(preferenceStorage)
        : null;

    // Custom gesture messages are keyed by the canonical IDs the classifier
    // already supports. This never adds a movement to recognition.
    const supportedGestures = classifier && classifier.MESSAGES
        ? Object.keys(classifier.MESSAGES)
        : undefined;
    const gestureLibrary = gestureLibraryModule
        ? gestureLibraryModule.createGestureLibrary(preferenceStorage, {
            supportedGestures: supportedGestures
        })
        : null;

    let preferences = preferenceStore
        ? preferenceStore.get()
        : Object.assign({}, DEFAULT_PREFERENCES);

    // First run: adopt the language already saved in the user profile without
    // overwriting an explicit communication preference.
    if (preferenceStore && !preferenceStore.hasStored() && ui.userLanguage && ui.userLanguage.value) {
        preferences = preferenceStore.set({ language: ui.userLanguage.value });
    }

    function languageCode(value) {
        if (messagesModule && typeof messagesModule.normaliseLanguage === "function") {
            return messagesModule.normaliseLanguage(value);
        }
        const name = String(value || "").trim();
        if (name === "Malayalam" || name === "ml" || name === "ml-IN") return "ml";
        if (name === "Hindi" || name === "hi" || name === "hi-IN") return "hi";
        if (name === "Tamil" || name === "ta" || name === "ta-IN") return "ta";
        return "en";
    }

    function languageMeta(value) {
        if (messagesModule && typeof messagesModule.getLanguage === "function") {
            return messagesModule.getLanguage(languageCode(value));
        }
        const code = languageCode(value);
        const names = {
            en: { name: "English", nativeName: "English" },
            ml: { name: "Malayalam", nativeName: "മലയാളം" },
            hi: { name: "Hindi", nativeName: "हिन्दी" },
            ta: { name: "Tamil", nativeName: "தமிழ்" }
        };
        return {
            code,
            name: names[code].name,
            nativeName: names[code].nativeName,
            bcp47: LANGUAGE_CODES[names[code].name]
        };
    }

    function translatedMessage(gestureId) {
        if (!messagesModule || typeof messagesModule.getMessage !== "function") return "";
        return messagesModule.getMessage(gestureId, preferences.language);
    }

    function builtinMessage(gestureId, language) {
        if (!messagesModule || typeof messagesModule.getMessage !== "function") return "";
        return messagesModule.getMessage(gestureId, language || preferences.language);
    }

    /**
     * The sentence Live Communication, Speak, Copy and history use. A
     * caregiver-authored message wins; otherwise the translated built-in
     * message is used.
     */
    function resolvedMessage(gestureId, language) {
        const custom = gestureLibrary ? gestureLibrary.assignment(gestureId) : "";
        return custom || builtinMessage(gestureId, language);
    }

    function translatedDescription(gestureId) {
        if (!messagesModule || typeof messagesModule.getDescription !== "function") return "";
        return messagesModule.getDescription(gestureId, UI_LANGUAGE);
    }

    function translatedStatus(key, fallback) {
        if (!messagesModule || typeof messagesModule.getStatus !== "function") {
            return fallback || "";
        }
        return messagesModule.getStatus(key, UI_LANGUAGE) || fallback || "";
    }

    function uiText(key, fallback) {
        if (messagesModule && typeof messagesModule.getUiText === "function") {
            return messagesModule.getUiText(key, UI_LANGUAGE) || fallback || key;
        }
        return fallback || key;
    }

    function formatText(template, values) {
        if (!template) return "";
        const source = values || {};
        return String(template).replace(/\{(\w+)\}/g, (match, name) =>
            Object.prototype.hasOwnProperty.call(source, name)
                ? String(source[name])
                : match
        );
    }

    /**
     * Fill every element that declares a data-ui key. Interface labels always
     * stay English; only generated communication messages use the selected
     * language.
     */
    function applyUiText() {
        document.documentElement.lang = UI_LANGUAGE;
        document.querySelectorAll("[data-ui]").forEach((element) => {
            const key = element.getAttribute("data-ui");
            const value = uiText(key, element.textContent);
            if (value) element.textContent = value;
            element.lang = UI_LANGUAGE;
        });
        document.querySelectorAll("[data-ui-placeholder]").forEach((element) => {
            const key = element.getAttribute("data-ui-placeholder");
            const value = uiText(key, element.getAttribute("placeholder") || "");
            if (value) element.setAttribute("placeholder", value);
            element.lang = UI_LANGUAGE;
        });
        if (ui.historyCloseButton) {
            ui.historyCloseButton.setAttribute("aria-label", uiText("HISTORY_CLOSE", "Close"));
        }
    }

    function formatTimestamp(at) {
        const value = Number(at);
        if (!Number.isFinite(value)) return "";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return "";
        const now = new Date();
        const sameDay = date.getFullYear() === now.getFullYear() &&
            date.getMonth() === now.getMonth() &&
            date.getDate() === now.getDate();
        const time = date.toLocaleTimeString(UI_LOCALE, {
            hour: "2-digit",
            minute: "2-digit",
            second: "2-digit",
            hour12: false
        });
        if (sameDay) return time;
        const day = date.toLocaleDateString(UI_LOCALE, {
            day: "numeric",
            month: "short"
        });
        return `${day} · ${time}`;
    }

    function eventStatusKey(status) {
        if (status === "recognized") return "HISTORY_STATUS_RECOGNISED";
        if (status === "ignored") return "HISTORY_STATUS_IGNORED";
        return "HISTORY_STATUS_NOT_RECOGNISED";
    }

    function eventGestureLabel(event) {
        if (!event || event.status !== "recognized" || !event.gesture) return "—";
        return displayGestureLabel(event.gesture);
    }

    function eventMessage(event) {
        if (!event) return "";
        if (event.status === "recognized") {
            if (event.gesture && messagesModule && typeof messagesModule.hasMessage === "function" &&
                messagesModule.hasMessage(event.gesture)) {
                return resolvedMessage(event.gesture);
            }
            return event.message || uiText("HISTORY_STATUS_RECOGNISED", "Recognised");
        }
        if (event.status === "ignored") {
            return translatedStatus("IGNORED", uiText("HISTORY_STATUS_IGNORED", "Ignored"));
        }
        return translatedStatus("NOT_RECOGNISED", uiText("HISTORY_STATUS_NOT_RECOGNISED", "Not recognised"));
    }

    const speechSynthesis = ("speechSynthesis" in window) ? window.speechSynthesis : null;
    const SpeechUtterance = (typeof window.SpeechSynthesisUtterance === "function")
        ? window.SpeechSynthesisUtterance
        : null;

    const speechController = (speechModule && typeof speechModule.createSpeechController === "function")
        ? speechModule.createSpeechController({
            synthesis: speechSynthesis,
            Utterance: SpeechUtterance
        })
        : null;

    let connectionState = receiver.getState();
    let recorderState = recorder.getState();
    let lastResult = null;
    let lastResultAt = null;
    let lastSensorPaint = 0;
    let lastSensorAt = 0;
    let lastSensorStampPaint = 0;
    let copyFeedbackTimer = null;
    let historyFeedbackTimer = null;
    let historyReturnFocus = null;

    let labRecording = null;
    let pendingLabRecording = null;
    let labLastPaint = 0;
    let gaRecording = null;
    let pendingGaRecording = null;
    let gaLastPaint = 0;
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

    const CONNECTION_ERROR_DETAIL_KEYS = {
        DEVICE_UNREACHABLE: "DEVICE_DETAIL_ERROR",
        HEALTH_ENDPOINT_FAILED: "DEVICE_DETAIL_ERROR",
        HEALTH_TIMEOUT: "DEVICE_DETAIL_ERROR",
        SENSOR_ENDPOINT_FAILED: "DEVICE_DETAIL_ERROR_SENSOR",
        SENSOR_TIMEOUT: "DEVICE_DETAIL_ERROR_SENSOR",
        INVALID_SENSOR_DATA: "DEVICE_DETAIL_ERROR_DATA",
        CONNECTION_LOST: "DEVICE_DETAIL_ERROR_LOST",
        INVALID_ENDPOINT: "DEVICE_DETAIL_ERROR_ENDPOINT"
    };

    function connectionText(state) {
        if (state.status === "connected") return uiText("CONNECTED", "Connected");
        if (state.status === "connecting") return uiText("CONNECTING", "Connecting");
        if (state.status === "error") return uiText("CONNECTION_ERROR", "Connection error");
        return uiText("DISCONNECTED", "Disconnected");
    }

    function connectionDetail(state) {
        if (state.status === "connected") {
            return formatText(
                uiText("DEVICE_DETAIL_CONNECTED", "Receiving live readings from {host}."),
                { host: endpointHost(state) || "the wristband" }
            );
        }
        if (state.status === "connecting") {
            if (state.phase === "health") {
                return uiText(
                    "DEVICE_DETAIL_CONNECTING_HEALTH",
                    "Checking the wristband before polling sensor data…"
                );
            }
            return uiText("DEVICE_DETAIL_CONNECTING_SENSOR", "Waiting for the first sensor sample…");
        }
        if (state.status === "error") {
            const key = CONNECTION_ERROR_DETAIL_KEYS[state.errorCode] || "DEVICE_DETAIL_ERROR";
            return uiText(key, "Could not reach the wristband. Check the IP address and network connection.");
        }
        return uiText(
            "DEVICE_DETAIL_DISCONNECTED",
            "Enter the wristband IP address and connect to begin receiving data."
        );
    }

    function isStreamActive() {
        return connectionState.status === "connected";
    }

    function liveRecognitionState() {
        if (recorderState.status === "RECORDING") {
            return { key: "PROCESSING", dot: "recording" };
        }
        // The status belongs to the last recognition event, so a recognised
        // message keeps its "Recognised" label even if the device then drops.
        // Connection health is reported separately in System Status.
        if (lastResult) {
            return lastResult.recognized
                ? { key: "RECOGNISED", dot: "connected" }
                : { key: "NO_GESTURE", dot: "connected" };
        }
        if (connectionState.status === "error") {
            return { key: "NO_GESTURE", dot: "error" };
        }
        if (connectionState.status === "connecting") {
            return { key: "NO_GESTURE", dot: "connecting" };
        }
        if (connectionState.status !== "connected") {
            return { key: "NO_GESTURE", dot: "" };
        }
        return { key: "LISTENING", dot: "connected" };
    }

    function renderLive() {
        const state = liveRecognitionState();
        if (ui.liveStatusText) {
            ui.liveStatusText.textContent = uiText(state.key, state.key);
            ui.liveStatusText.lang = UI_LANGUAGE;
        }
        setDot(ui.liveStatusDot, state.dot);
    }

    function systemRecognitionState() {
        if (connectionState.status === "error") {
            return { key: "UNAVAILABLE", detailKey: "RECOGNITION_DETAIL_UNAVAILABLE", dot: "error" };
        }
        if (connectionState.status === "connecting") {
            return { key: "UNAVAILABLE", detailKey: "RECOGNITION_DETAIL_UNAVAILABLE", dot: "connecting" };
        }
        if (connectionState.status !== "connected") {
            return { key: "UNAVAILABLE", detailKey: "RECOGNITION_DETAIL_UNAVAILABLE", dot: "" };
        }
        if (recorderState.status === "RECORDING") {
            return { key: "PROCESSING", detailKey: "RECOGNITION_DETAIL_PROCESSING", dot: "recording" };
        }
        if (recorderState.status === "READY") {
            return { key: "READY", detailKey: "RECOGNITION_DETAIL_READY", dot: "connected" };
        }
        return { key: "LISTENING", detailKey: "RECOGNITION_DETAIL_LISTENING", dot: "connected" };
    }

    function ttsState() {
        const meta = currentLanguageMeta();

        if (!speechController) {
            return {
                key: "NOT_CONFIGURED",
                detail: uiText("TTS_DETAIL_NOT_CONFIGURED", "Speech output is not available in this environment."),
                dot: "error"
            };
        }

        if (!preferences.speechEnabled) {
            return {
                key: "NOT_CONFIGURED",
                detail: uiText("TTS_DETAIL_DISABLED", "Speech output is turned off. Text output remains available."),
                dot: "warning"
            };
        }

        const voices = speechController.getVoices();
        if (voices.length === 0) {
            return {
                key: "VOICE_UNAVAILABLE",
                detail: formatText(
                    uiText(
                        "TTS_DETAIL_VOICE_UNAVAILABLE",
                        "No matching voice for {language}. Text output remains available."
                    ),
                    { language: meta.name }
                ),
                dot: "warning"
            };
        }

        const matching = (speechModule && typeof speechModule.voiceMatchesLanguage === "function")
            ? voices.filter((voice) => speechModule.voiceMatchesLanguage(voice, meta.bcp47))
            : [];

        if (matching.length === 0) {
            return {
                key: "VOICE_UNAVAILABLE",
                detail: formatText(
                    uiText(
                        "TTS_DETAIL_VOICE_UNAVAILABLE",
                        "No matching voice for {language}. Text output remains available."
                    ),
                    { language: meta.name }
                ),
                dot: "warning"
            };
        }

        const selected = (speechModule && typeof speechModule.selectVoice === "function")
            ? speechModule.selectVoice(voices, meta.bcp47, preferences.voiceName)
            : matching[0];

        return {
            key: "AVAILABLE",
            detail: formatText(
                uiText("TTS_DETAIL_AVAILABLE", "Using {voice} at {rate}×."),
                {
                    voice: selected ? selected.name : meta.name,
                    rate: preferences.rate.toFixed(2)
                }
            ),
            dot: "connected"
        };
    }

    function renderSystemStatus() {
        const meta = currentLanguageMeta();
        const write = (element, value) => {
            if (!element) return;
            element.textContent = value;
            element.lang = UI_LANGUAGE;
        };

        const deviceLabel = connectionText(connectionState);
        write(ui.overviewConnectionText, deviceLabel);
        write(ui.overviewConnectionDetail, connectionDetail(connectionState));
        setDot(
            ui.overviewStatusDot,
            connectionState.status === "disconnected" ? "" :
                (connectionState.status === "error" ? "error" :
                    (connectionState.status === "connected" ? "connected" : "connecting"))
        );

        const recognition = systemRecognitionState();
        write(ui.systemRecognitionText, uiText(recognition.key, recognition.key));
        write(ui.systemRecognitionDetail, uiText(recognition.detailKey, ""));
        setDot(ui.systemRecognitionDot, recognition.dot);

        const speech = ttsState();
        write(ui.systemSpeechText, uiText(speech.key, speech.key));
        write(ui.systemSpeechDetail, speech.detail);
        setDot(ui.systemSpeechDot, speech.dot);

        const languageLabel = meta.name;
        write(ui.systemLanguageText, languageLabel);
        write(ui.systemLanguageDetail, uiText("LANGUAGE_DETAIL", "Used for communication messages and speech. The interface stays in English."));

        renderSensorTimestamp();
    }

    function renderSensorTimestamp() {
        if (!ui.overviewLastUpdate || !lastSensorAt) return;
        const seconds = Math.max(0, Math.round((Date.now() - lastSensorAt) / 1000));
        let relative;
        if (seconds < 5) {
            relative = uiText("JUST_NOW", "just now");
        } else if (seconds < 60) {
            relative = formatText(uiText("SENSOR_SECONDS_AGO", "{count} s ago"), { count: seconds });
        } else {
            relative = formatText(
                uiText("SENSOR_MINUTES_AGO", "{count} min ago"),
                { count: Math.max(1, Math.round(seconds / 60)) }
            );
        }
        ui.overviewLastUpdate.hidden = false;
        ui.overviewLastUpdate.textContent =
            `${uiText("LAST_SENSOR_UPDATE", "Last sensor update")}: ${relative}`;
        ui.overviewLastUpdate.lang = UI_LANGUAGE;
    }

    function renderConnection(state) {
        connectionState = state;
        if (state.status !== "connected") {
            // No live sample is arriving, so a "last update" line would go
            // stale and eventually mislead. Show it only for a live session.
            lastSensorAt = 0;
            if (ui.overviewLastUpdate) ui.overviewLastUpdate.hidden = true;
        }
        const label = connectionText(state);
        const detail = connectionDetail(state);
        const dotName = state.status === "error"
            ? "error"
            : (state.status === "connected" ? "connected" : "connecting");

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
        renderGaControls();
        renderRandomProgress();

        renderSystemStatus();
        renderLive();
    }

    function renderRecorderStatus(state) {
        recorderState = state;
        renderSystemStatus();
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
        lastSensorAt = now;
        if (now - lastSensorStampPaint >= 1000) {
            lastSensorStampPaint = now;
            renderSensorTimestamp();
        }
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

    function currentLanguageMeta() {
        return languageMeta(preferences.language);
    }

    function normaliseTheme(value) {
        if (preferencesModule && typeof preferencesModule.normaliseTheme === "function") {
            return preferencesModule.normaliseTheme(value);
        }
        return String(value || "").trim().toLowerCase() === "dark" ? "dark" : "light";
    }

    function applyTheme(value) {
        const theme = normaliseTheme(value);
        document.documentElement.setAttribute("data-theme", theme);
        document.documentElement.style.colorScheme = theme;
        return theme;
    }

    function setVoiceStatus(message, tone) {
        if (!ui.voiceStatus) return;
        ui.voiceStatus.textContent = message;
        ui.voiceStatus.lang = UI_LANGUAGE;
        ui.voiceStatus.classList.toggle("warning", tone === "warning");
        ui.voiceStatus.classList.toggle("success", tone === "success");
    }

    function voiceWarningText(meta) {
        return formatText(
            uiText(
                "VOICE_WARNING",
                "No {language} ({code}) voice is installed on this computer. Add one in Windows Settings → Time & Language → Speech, then restart THUNA. Text output still works."
            ),
            { language: meta.name, code: meta.bcp47 }
        );
    }

    function refreshVoiceOptions() {
        const meta = currentLanguageMeta();
        const voices = speechController ? speechController.getVoices() : [];
        const matching = (speechModule && typeof speechModule.voiceMatchesLanguage === "function")
            ? voices.filter((voice) => speechModule.voiceMatchesLanguage(voice, meta.bcp47))
            : [];

        if (ui.voiceSelect) {
            const previous = preferences.voiceName || "";
            while (ui.voiceSelect.options.length > 1) {
                ui.voiceSelect.remove(1);
            }

            matching.forEach((voice) => {
                const option = document.createElement("option");
                option.value = voice.name;
                option.textContent = `${voice.name} (${voice.lang})`;
                if (voice.default) option.textContent += " · system default";
                ui.voiceSelect.appendChild(option);
            });

            const stillAvailable = matching.some((voice) => voice.name === previous);
            ui.voiceSelect.value = stillAvailable ? previous : "";

            if (previous && !stillAvailable) {
                preferences = preferenceStore
                    ? preferenceStore.set({ voiceName: "" })
                    : Object.assign({}, preferences, { voiceName: "" });
            }
        }

        if (!speechController) {
            setVoiceStatus(
                translatedStatus(
                    "SPEECH_UNAVAILABLE",
                    "Speech output is not available in this environment. Text output will still work."
                ),
                "warning"
            );
            return;
        }

        if (voices.length === 0) {
            setVoiceStatus(uiText("TTS_DETAIL_CHECKING", "Checking installed voices…"), "warning");
            return;
        }

        if (matching.length === 0) {
            setVoiceStatus(voiceWarningText(meta), "warning");
            return;
        }

        const selected = (speechModule && typeof speechModule.selectVoice === "function")
            ? speechModule.selectVoice(voices, meta.bcp47, preferences.voiceName)
            : matching[0];

        if (selected) {
            setVoiceStatus(
                formatText(
                    uiText("TTS_DETAIL_AVAILABLE", "Using {voice} at {rate}x."),
                    {
                        voice: `${selected.name} (${selected.lang})`,
                        rate: preferences.rate.toFixed(2)
                    }
                ),
                "success"
            );
        }
    }

    function updateLanguagePreview() {
        if (!ui.languagePreview) return;
        const meta = currentLanguageMeta();
        ui.languagePreview.textContent = resolvedMessage("FOOD") || "I NEED FOOD";
        ui.languagePreview.lang = meta.bcp47;
        if (ui.previewGestureLabel) {
            ui.previewGestureLabel.textContent = `${uiText("PREVIEW", "PREVIEW")} · ${displayGestureLabel("FOOD")}`;
            ui.previewGestureLabel.lang = meta.bcp47;
        }
    }

    function updateGestureLibrary() {
        const meta = currentLanguageMeta();
        document.querySelectorAll("[data-gesture-label]").forEach((element) => {
            const gesture = element.getAttribute("data-gesture-label");
            element.textContent = displayGestureLabel(gesture);
            element.lang = meta.bcp47;
        });
        document.querySelectorAll("[data-gesture-message]").forEach((element) => {
            const gesture = element.getAttribute("data-gesture-message");
            element.textContent = resolvedMessage(gesture) || gesture;
            element.lang = meta.bcp47;
        });
        document.querySelectorAll("[data-gesture-description]").forEach((element) => {
            const gesture = element.getAttribute("data-gesture-description");
            element.textContent = translatedDescription(gesture) || element.textContent;
            element.lang = meta.bcp47;
        });
    }

    function gestureDisplayName(gestureId) {
        return displayGestureLabel(gestureId) || gestureId;
    }

    function setGestureFeedback(message, tone) {
        if (!ui.gestureAssignmentFeedback) return;
        ui.gestureAssignmentFeedback.textContent = message || "";
        ui.gestureAssignmentFeedback.lang = UI_LANGUAGE;
        ui.gestureAssignmentFeedback.classList.toggle("warning", tone === "warning");
        ui.gestureAssignmentFeedback.classList.toggle("success", tone === "success");
    }

    function createAssignmentRow(item) {
        const meta = currentLanguageMeta();
        const row = document.createElement("li");
        row.className = "gesture-assignment-row";
        row.setAttribute("data-gesture", item.gesture);

        const info = document.createElement("div");
        info.className = "gesture-assignment-info";

        const name = document.createElement("strong");
        name.className = "gesture-assignment-name";
        name.textContent = gestureDisplayName(item.gesture);
        name.lang = meta.bcp47;

        const value = document.createElement("span");
        value.className = "gesture-assignment-value";
        value.textContent = item.effective || gestureDisplayName(item.gesture);
        value.lang = meta.bcp47;

        info.appendChild(name);
        info.appendChild(value);

        const badge = document.createElement("span");
        badge.className = "gesture-assignment-badge " +
            (item.isCustom ? "is-custom" : "is-default");
        badge.textContent = item.isCustom
            ? uiText("GESTURE_CUSTOM_BADGE", "Custom")
            : uiText("GESTURE_DEFAULT_BADGE", "Default");
        badge.lang = UI_LANGUAGE;

        const actions = document.createElement("div");
        actions.className = "gesture-assignment-row-actions";

        const edit = document.createElement("button");
        edit.type = "button";
        edit.className = "gesture-row-button";
        edit.setAttribute("data-assignment-action", "edit");
        edit.setAttribute("data-gesture", item.gesture);
        edit.textContent = uiText("GESTURE_EDIT", "Edit");
        edit.lang = UI_LANGUAGE;

        const remove = document.createElement("button");
        remove.type = "button";
        remove.className = "gesture-row-button";
        remove.setAttribute("data-assignment-action", "remove");
        remove.setAttribute("data-gesture", item.gesture);
        remove.textContent = uiText("GESTURE_REMOVE_SHORT", "Remove");
        remove.lang = UI_LANGUAGE;
        remove.disabled = !item.isCustom;

        actions.appendChild(edit);
        actions.appendChild(remove);

        row.appendChild(info);
        row.appendChild(badge);
        row.appendChild(actions);
        return row;
    }

    function syncGestureAssignmentInput() {
        if (!ui.gestureAssignmentInput || !gestureLibrary) return;
        const gesture = selectedGestureId();
        if (!gesture) return;

        const custom = gestureLibrary.assignment(gesture);
        ui.gestureAssignmentInput.value = custom;
        ui.gestureAssignmentInput.placeholder = custom
            ? formatText(uiText("GESTURE_DEFAULT_HINT", "Default: {message}"), {
                message: builtinMessage(gesture)
            })
            : uiText("GESTURE_MESSAGE_PLACEHOLDER", "For example, please bring me some water");
        ui.gestureAssignmentInput.lang = currentLanguageMeta().bcp47;

        if (ui.gestureAssignmentRemove) {
            ui.gestureAssignmentRemove.disabled = !custom;
        }
    }

    /**
     * Rebuild the caregiver editor from the persisted assignments. It is
     * called after a save/removal, after a language change and on startup, so
     * the movement names stay English and the assigned outputs stay current.
     */
    function renderGestureEditor() {
        if (!gestureLibrary || !ui.gestureAssignmentSelect) return;
        const meta = currentLanguageMeta();
        const previous = ui.gestureAssignmentSelect.value;
        const supported = gestureLibrary.supported();

        ui.gestureAssignmentSelect.textContent = "";
        supported.forEach((id) => {
            const option = document.createElement("option");
            option.value = id;
            option.textContent = gestureDisplayName(id);
            option.lang = meta.bcp47;
            ui.gestureAssignmentSelect.appendChild(option);
        });
        if (supported.indexOf(previous) !== -1) {
            ui.gestureAssignmentSelect.value = previous;
        }

        if (ui.gestureLibraryCount) {
            ui.gestureLibraryCount.textContent = formatText(
                uiText("GESTURE_COUNT_LABEL", "{count} gestures"),
                { count: supported.length }
            );
            ui.gestureLibraryCount.lang = meta.bcp47;
        }

        const items = gestureLibrary.list((id) => builtinMessage(id));
        if (ui.gestureAssignmentList) {
            ui.gestureAssignmentList.textContent = "";
            items.forEach((item) => {
                ui.gestureAssignmentList.appendChild(createAssignmentRow(item));
            });
        }
        if (ui.gestureAssignmentEmpty) {
            ui.gestureAssignmentEmpty.hidden = items.some((item) => item.isCustom);
        }

        syncGestureAssignmentInput();
    }

    function selectedGestureId() {
        return ui.gestureAssignmentSelect ? ui.gestureAssignmentSelect.value : "";
    }

    function refreshAfterGestureChange() {
        updateGestureLibrary();
        renderGestureEditor();
        renderLiveOutput();
        renderRecentActivity();
        renderHistoryDialog();
    }

    function saveGestureAssignment() {
        if (!gestureLibrary || !ui.gestureAssignmentInput) return;

        const result = gestureLibrary.setAssignment(
            selectedGestureId(),
            ui.gestureAssignmentInput.value,
            { builtinFor: (id) => builtinMessage(id) }
        );

        if (!result.ok) {
            const messagesByError = {
                empty: [
                    "GESTURE_EMPTY_ERROR",
                    "Enter a message before saving."
                ],
                duplicate: [
                    "GESTURE_DUPLICATE_ERROR",
                    "This message is already assigned to {gesture}."
                ],
                "too-long": [
                    "GESTURE_TOO_LONG_ERROR",
                    "Keep the message under {count} characters."
                ],
                unsupported: [
                    "GESTURE_UNSUPPORTED_ERROR",
                    "That movement is not supported by recognition."
                ]
            };
            const copy = messagesByError[result.error] || messagesByError.empty;
            const values = {
                gesture: result.duplicateOf ? gestureDisplayName(result.duplicateOf) : "",
                count: gestureLibrary.maxOutputLength
            };
            setGestureFeedback(formatText(uiText(copy[0], copy[1]), values), "warning");
            return;
        }

        refreshAfterGestureChange();
        setGestureFeedback(
            uiText("GESTURE_SAVED", "Message saved. Live communication will use it."),
            "success"
        );
    }

    function removeGestureAssignment(gestureId) {
        if (!gestureLibrary) return;
        const id = gestureId || selectedGestureId();
        const result = gestureLibrary.removeAssignment(id);
        if (!result.removed) return;

        refreshAfterGestureChange();
        setGestureFeedback(
            uiText("GESTURE_REMOVED", "Custom message removed. The default message is used again."),
            "success"
        );
    }

    function applyPreferencesToControls() {
        const theme = applyTheme(preferences.theme);
        if (ui.themeSelect) ui.themeSelect.value = theme;

        applyUiText();

        if (ui.userLanguage) {
            const meta = currentLanguageMeta();
            const matchingOption = Array.from(ui.userLanguage.options)
                .find((option) => option.value && languageCode(option.value) === meta.code);
            if (matchingOption) ui.userLanguage.value = matchingOption.value;
        }

        if (ui.speechEnabled) ui.speechEnabled.checked = preferences.speechEnabled;
        if (ui.voiceEnabled) ui.voiceEnabled.checked = preferences.speechEnabled;
        if (ui.textEnabled) ui.textEnabled.checked = preferences.textEnabled;
        if (ui.speechRate) ui.speechRate.value = String(preferences.rate);
        if (ui.speechRateValue) {
            ui.speechRateValue.textContent = `${preferences.rate.toFixed(2)}×`;
        }

        if (ui.lastGesture) ui.lastGesture.lang = UI_LANGUAGE;

        updateLanguagePreview();
        updateGestureLibrary();
        renderGestureEditor();
        refreshVoiceOptions();
        renderSystemStatus();
        renderRecentActivity();
        renderHistoryDialog();
        renderLive();
    }

    function updatePreferences(patch) {
        preferences = preferenceStore
            ? preferenceStore.set(patch)
            : Object.assign({}, preferences, patch || {});
        applyPreferencesToControls();
        // Always re-render, even before any gesture or after a rejected one:
        // the waiting/status text must follow the newly selected language.
        renderLiveOutput();
    }

    function messageForResult(result) {
        if (liveOutputModule && typeof liveOutputModule.communicationMessage === "function") {
            return liveOutputModule.communicationMessage(
                result,
                preferences.language,
                currentGestureOverrides()
            );
        }
        if (!result) return "";
        if (result.gesture && messagesModule) {
            if (typeof messagesModule.hasMessage === "function" &&
                !messagesModule.hasMessage(result.gesture)) {
                return result.message || "";
            }
            return resolvedMessage(result.gesture);
        }
        return result.message || "";
    }

    function currentGestureOverrides() {
        return gestureLibrary ? gestureLibrary.overrides() : null;
    }

    function currentMessage() {
        if (!lastResult || !lastResult.recognized) return "";
        return messageForResult(lastResult);
    }

    /**
     * On load, show the newest persisted recognised event in the live panel.
     * It is a real past event (never generated), and keeps the caregiver's
     * last message available to repeat via Speak/Copy after a restart.
     */
    function hydrateLastResultFromHistory() {
        if (lastResult || !historyStore) return;
        const entry = historyStore.list().find((item) => item.status === "recognized" && item.gesture);
        if (!entry) return;
        lastResult = {
            recognized: true,
            gesture: entry.gesture,
            message: entry.message,
            timestamp: entry.at
        };
        lastResultAt = entry.at;
    }

    function createActivityItem(event) {
        const meta = currentLanguageMeta();
        const item = document.createElement("li");
        item.className = `activity-item activity-item--${event.status}`;

        const badge = document.createElement("span");
        badge.className = `activity-badge activity-badge--${event.status}`;
        badge.textContent = uiText(
            eventStatusKey(event.status),
            event.status === "recognized" ? "Recognised" :
                (event.status === "ignored" ? "Ignored" : "Not recognised")
        );
        badge.lang = UI_LANGUAGE;

        const main = document.createElement("div");
        main.className = "activity-main";

        const title = document.createElement("div");
        title.className = "activity-title";

        const gesture = document.createElement("strong");
        gesture.textContent = eventGestureLabel(event);
        gesture.lang = event.status === "recognized" ? meta.bcp47 : UI_LANGUAGE;

        const message = document.createElement("span");
        message.textContent = eventMessage(event);
        // Only a recognised gesture's communication sentence follows the
        // selected language; rejected events show an English status notice.
        message.lang = event.status === "recognized" ? meta.bcp47 : UI_LANGUAGE;

        title.appendChild(gesture);
        title.appendChild(message);
        main.appendChild(title);

        const time = document.createElement("time");
        const date = new Date(event.at);
        time.dateTime = Number.isNaN(date.getTime()) ? "" : date.toISOString();
        time.textContent = formatTimestamp(event.at);
        time.lang = UI_LANGUAGE;

        item.appendChild(badge);
        item.appendChild(main);
        item.appendChild(time);
        return item;
    }

    function renderActivityList(listElement, emptyElement, entries) {
        if (!listElement) return;
        listElement.textContent = "";
        entries.forEach((event) => listElement.appendChild(createActivityItem(event)));
        listElement.hidden = entries.length === 0;
        if (emptyElement) emptyElement.hidden = entries.length > 0;
    }

    function renderRecentActivity() {
        if (!ui.recentActivityList) return;
        const entries = historyStore ? historyStore.list().slice(0, 5) : [];
        renderActivityList(ui.recentActivityList, ui.recentActivityEmpty, entries);
    }

    function renderHistoryDialog() {
        if (!ui.historyDialog || ui.historyDialog.hidden) return;
        const entries = historyStore ? historyStore.list() : [];
        renderActivityList(ui.historyList, ui.historyEmpty, entries);
    }

    function openHistoryDialog() {
        if (!ui.historyDialog) return;
        historyReturnFocus = document.activeElement;
        ui.historyDialog.hidden = false;
        document.body.classList.add("modal-open");
        renderHistoryDialog();
        if (ui.historyCloseButton) ui.historyCloseButton.focus();
    }

    function closeHistoryDialog() {
        if (!ui.historyDialog || ui.historyDialog.hidden) return;
        ui.historyDialog.hidden = true;
        document.body.classList.remove("modal-open");
        if (historyReturnFocus && typeof historyReturnFocus.focus === "function") {
            historyReturnFocus.focus();
        }
        historyReturnFocus = null;
    }

    function setCopyFeedback(message) {
        if (!ui.copyFeedback) return;
        ui.copyFeedback.textContent = message;
        ui.copyFeedback.lang = UI_LANGUAGE;
        if (copyFeedbackTimer) clearTimeout(copyFeedbackTimer);
        copyFeedbackTimer = setTimeout(() => {
            if (ui.copyFeedback) ui.copyFeedback.textContent = "";
        }, 2200);
    }

    function setHistoryFeedback(message) {
        if (!ui.historyFeedback) return;
        ui.historyFeedback.textContent = message;
        ui.historyFeedback.lang = UI_LANGUAGE;
        if (historyFeedbackTimer) clearTimeout(historyFeedbackTimer);
        historyFeedbackTimer = setTimeout(() => {
            if (ui.historyFeedback) ui.historyFeedback.textContent = "";
        }, 2200);
    }

    function writeClipboard(text) {
        const legacyCopy = () => new Promise((resolve, reject) => {
            try {
                const area = document.createElement("textarea");
                area.value = text;
                area.setAttribute("readonly", "");
                area.style.position = "fixed";
                area.style.opacity = "0";
                document.body.appendChild(area);
                area.select();
                const ok = document.execCommand && document.execCommand("copy");
                document.body.removeChild(area);
                if (ok) resolve();
                else reject(new Error("copy unavailable"));
            } catch (error) {
                reject(error);
            }
        });

        if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
            // Permission can be denied even when the API exists (for example
            // in a locked-down Electron window), so keep the legacy path.
            return navigator.clipboard.writeText(text).catch(legacyCopy);
        }
        return legacyCopy();
    }

    async function copyCurrentMessage() {
        const message = currentMessage();
        if (!message) return;
        try {
            await writeClipboard(message);
            setCopyFeedback(uiText("COPIED", "Message copied"));
        } catch (error) {
            setCopyFeedback(uiText("COPY_FAILED", "Could not copy the message"));
        }
    }

    function clearCommunicationHistory() {
        if (!historyStore) return;
        const confirmed = typeof window.confirm !== "function" ||
            window.confirm(uiText(
                "HISTORY_CLEAR_CONFIRM",
                "Clear all communication history? This cannot be undone."
            ));
        if (!confirmed) return;
        historyStore.clear();
        renderRecentActivity();
        renderHistoryDialog();
        setHistoryFeedback(uiText("HISTORY_CLEARED", "History cleared"));
    }

    /**
     * Render the whole live panel from canonical result data and the current
     * preferences. It is called on every language change, including when no
     * gesture has been recognised yet, so nothing is left in a stale language.
     */
    function renderLiveOutput() {
        const fallbackMeta = currentLanguageMeta();
        const view = (liveOutputModule && typeof liveOutputModule.buildLiveOutput === "function")
            ? liveOutputModule.buildLiveOutput({
                result: lastResult,
                language: preferences.language,
                textEnabled: preferences.textEnabled,
                overrides: currentGestureOverrides()
            })
            : null;

        if (ui.lastGesture) {
            let label = "--";
            if (view) {
                label = view.gestureLabel;
            } else if (lastResult) {
                label = lastResult.recognized && lastResult.gesture
                    ? displayGestureLabel(lastResult.gesture)
                    : "—";
            }
            ui.lastGesture.textContent = label;
            ui.lastGesture.lang = view ? view.labelLang : UI_LANGUAGE;
        }

        if (ui.communicationText) {
            let text;
            if (view) {
                text = view.communicationText;
            } else if (!lastResult) {
                text = translatedStatus("WAITING", "Waiting for a gesture...");
            } else if (lastResult.recognized) {
                text = preferences.textEnabled
                    ? messageForResult(lastResult)
                    : translatedStatus("TEXT_DISABLED", "Text output is turned off");
            } else {
                text = lastResult.ignored
                    ? translatedStatus("IGNORED", "Movement ignored")
                    : translatedStatus("NOT_RECOGNISED", "Gesture not clear");
            }
            ui.communicationText.textContent = text;
            const messageInSelectedLanguage = Boolean(
                lastResult && lastResult.recognized && preferences.textEnabled
            );
            ui.communicationText.lang = view
                ? view.textLang
                : (messageInSelectedLanguage ? fallbackMeta.bcp47 : UI_LANGUAGE);
        }

        if (ui.gestureDetail) {
            let detail;
            if (!lastResult) {
                detail = uiText("LIVE_DETAIL_EMPTY", "The identified sentence will appear here.");
            } else if (lastResult.recognized) {
                const stamp = Number.isFinite(Number(lastResult.timestamp))
                    ? Number(lastResult.timestamp)
                    : lastResultAt;
                detail = formatText(
                    uiText("RECOGNISED_AT", "Recognised at {time}"),
                    { time: formatTimestamp(stamp) || new Date().toLocaleTimeString(UI_LOCALE) }
                );
            } else if (lastResult.ignored) {
                detail = translatedStatus("IGNORED", "Movement ignored");
            } else {
                detail = translatedStatus("NOT_RECOGNISED", "Gesture not clear");
            }
            ui.gestureDetail.textContent = detail;
            ui.gestureDetail.lang = UI_LANGUAGE;
            ui.gestureDetail.title = lastResult && !lastResult.recognized
                ? (lastResult.reason || lastResult.debug || "")
                : "";
        }

        const hasRecognisedResult = Boolean(lastResult && lastResult.recognized);
        if (ui.gestureDisplay) {
            ui.gestureDisplay.classList.toggle("has-result", hasRecognisedResult);
            ui.gestureDisplay.classList.toggle("has-event", Boolean(lastResult));
        }
        if (ui.liveEmpty) {
            ui.liveEmpty.hidden = Boolean(lastResult);
        }
        if (ui.speakButton) ui.speakButton.disabled = !hasRecognisedResult;
        if (ui.copyMessageButton) ui.copyMessageButton.disabled = !hasRecognisedResult;

        renderLive();
    }

    function speakText(text, options) {
        const force = Boolean(options && options.force);
        if (!text) return false;
        if (!force && !preferences.speechEnabled) return false;

        if (!speechController) {
            setVoiceStatus(
                translatedStatus(
                    "SPEECH_UNAVAILABLE",
                    "Speech output is not available in this environment. Text output will still work."
                ),
                "warning"
            );
            return false;
        }

        const meta = currentLanguageMeta();
        const outcome = speechController.speak({
            text,
            lang: meta.bcp47,
            rate: preferences.rate,
            voiceName: preferences.voiceName,
            onWarn: (detail) => {
                if (detail && detail.reason === "no-voice") {
                    const warning = voiceWarningText(meta);
                    setVoiceStatus(warning, "warning");
                    console.warn("THUNA:", warning);
                } else if (detail && detail.reason === "unsupported") {
                    setVoiceStatus(
                        translatedStatus(
                            "SPEECH_UNAVAILABLE",
                            "Speech output is not available in this environment. Text output will still work."
                        ),
                        "warning"
                    );
                } else {
                    setVoiceStatus(uiText("SPEECH_START_FAILED", "Speech could not start. Text output is still available."), "warning");
                }
            },
            onEnd: () => {
                refreshVoiceOptions();
            }
        });

        return outcome.spoken;
    }

    function renderResult(result) {
        if (!result || isLabClassifying) return;
        lastResult = result;
        const stamp = Number(result.timestamp);
        lastResultAt = Number.isFinite(stamp) ? stamp : Date.now();

        if (historyStore) {
            historyStore.add(result);
            renderRecentActivity();
            renderHistoryDialog();
        }

        renderLiveOutput();

        if (result.recognized) {
            speakText(messageForResult(result));
        } else {
            console.warn("THUNA: gesture not recognised:", result.reason || result.debug, result.diagnostics || "");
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
            lastResult = null;
            lastResultAt = null;
            lastSensorAt = 0;
            if (ui.overviewLastUpdate) ui.overviewLastUpdate.hidden = true;
            renderLiveOutput();
            if (ui.gestureDetail) {
                ui.gestureDetail.textContent = "The identified sentence will appear here.";
            }
            if (ui.gestureDisplay) ui.gestureDisplay.classList.remove("has-result");
        });
    }

    if (ui.calibrateButton) {
        ui.calibrateButton.addEventListener("click", () => {
            processor.startCalibration(50);
        });
    }

    if (ui.speakButton) {
        ui.speakButton.addEventListener("click", () => {
            // Forced speech lets a caregiver repeat the current message even
            // when automatic speech output is switched off.
            speakText(messageForResult(lastResult), { force: true });
        });
    }

    if (ui.copyMessageButton) {
        ui.copyMessageButton.addEventListener("click", () => {
            copyCurrentMessage();
        });
    }

    if (ui.viewHistoryButton) {
        ui.viewHistoryButton.addEventListener("click", openHistoryDialog);
    }

    if (ui.quickHistoryButton) {
        ui.quickHistoryButton.addEventListener("click", openHistoryDialog);
    }

    if (ui.historyCloseButton) {
        ui.historyCloseButton.addEventListener("click", closeHistoryDialog);
    }

    if (ui.historyClearButton) {
        ui.historyClearButton.addEventListener("click", clearCommunicationHistory);
    }

    if (ui.historyDialog) {
        ui.historyDialog.addEventListener("click", (event) => {
            if (event.target === ui.historyDialog) closeHistoryDialog();
        });
    }

    document.addEventListener("keydown", (event) => {
        if (event.key === "Escape") closeHistoryDialog();
    });

    function setSpeechEnabled(enabled) {
        updatePreferences({ speechEnabled: Boolean(enabled) });
        if (!enabled && speechController) speechController.stop();
    }

    if (ui.voiceEnabled) {
        ui.voiceEnabled.addEventListener("change", () => {
            setSpeechEnabled(ui.voiceEnabled.checked);
        });
    }

    if (ui.speechEnabled) {
        ui.speechEnabled.addEventListener("change", () => {
            setSpeechEnabled(ui.speechEnabled.checked);
        });
    }

    if (ui.textEnabled) {
        ui.textEnabled.addEventListener("change", () => {
            updatePreferences({ textEnabled: ui.textEnabled.checked });
        });
    }

    if (ui.speechRate) {
        ui.speechRate.addEventListener("input", () => {
            updatePreferences({ rate: ui.speechRate.value });
        });
    }

    if (ui.voiceSelect) {
        ui.voiceSelect.addEventListener("change", () => {
            updatePreferences({ voiceName: ui.voiceSelect.value });
        });
    }

    if (ui.testSpeechButton) {
        ui.testSpeechButton.addEventListener("click", () => {
            const text = (messagesModule && typeof messagesModule.getTestSpeech === "function")
                ? messagesModule.getTestSpeech(preferences.language)
                : translatedMessage("FOOD");
            speakText(text, { force: true });
        });
    }

    if (ui.themeSelect) {
        ui.themeSelect.addEventListener("change", () => {
            updatePreferences({ theme: normaliseTheme(ui.themeSelect.value) });
        });
    }

    if (ui.userLanguage) {
        ui.userLanguage.addEventListener("change", () => {
            if (speechController) speechController.stop();
            updatePreferences({ language: languageCode(ui.userLanguage.value) });
        });
    }

    if (ui.gestureAssignmentSelect) {
        ui.gestureAssignmentSelect.addEventListener("change", () => {
            syncGestureAssignmentInput();
            setGestureFeedback("", "");
        });
    }

    if (ui.gestureAssignmentForm) {
        ui.gestureAssignmentForm.addEventListener("submit", (event) => {
            event.preventDefault();
            saveGestureAssignment();
        });
    }

    if (ui.gestureAssignmentRemove) {
        ui.gestureAssignmentRemove.addEventListener("click", () => {
            removeGestureAssignment(selectedGestureId());
        });
    }

    if (ui.gestureAssignmentList) {
        ui.gestureAssignmentList.addEventListener("click", (event) => {
            const button = event.target.closest("[data-assignment-action]");
            if (!button) return;

            const gesture = button.getAttribute("data-gesture");
            const action = button.getAttribute("data-assignment-action");

            if (action === "edit") {
                if (ui.gestureAssignmentSelect) ui.gestureAssignmentSelect.value = gesture;
                syncGestureAssignmentInput();
                setGestureFeedback("", "");
                if (ui.gestureAssignmentInput) {
                    ui.gestureAssignmentInput.focus();
                    ui.gestureAssignmentInput.select();
                }
            } else if (action === "remove") {
                removeGestureAssignment(gesture);
            }
        });
    }

    document.addEventListener("thuna:profile-saved", (event) => {
        const profile = event && event.detail ? event.detail : null;
        const language = profile ? profile.language : "";
        if (language) updatePreferences({ language: languageCode(language) });
        if (profile) applyProfileAvatar(profile.name);
    });

    if (speechSynthesis && speechModule && typeof speechModule.bindVoicesChanged === "function") {
        // Voices often arrive after first paint. Refresh both the voice list and
        // the TTS status tile so "Voice unavailable" does not stay stale.
        speechModule.bindVoicesChanged(speechSynthesis, () => {
            refreshVoiceOptions();
            renderSystemStatus();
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
    applyPreferencesToControls();
    hydrateLastResultFromHistory();
    renderLiveOutput();
    // Keep the relative "last sensor update" honest if frames pause while the
    // connection still reports as live.
    setInterval(() => {
        if (connectionState.status === "connected" && lastSensorAt && ui.overviewLastUpdate) {
            renderSensorTimestamp();
        }
    }, 10000);
    // Chromium sometimes populates getVoices() just after load; voiceschanged
    // handles most engines, this is a harmless second pass for the rest.
    setTimeout(() => {
        if (!speechController) return;
        refreshVoiceOptions();
        renderSystemStatus();
    }, 250);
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
        if (currentGaRecording()) {
            labSetStatus("Finish the Gesture Analytics recording before starting a new one.");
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

        try {
            const recording = storage.buildRecording(label, stopped.samples, {
                source: stopped.source,
                endpoint: stopped.endpoint,
                startedAt: stopped.startedAt,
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
                labSetStatus(
                    `Saved ${displayGestureLabel(label)} — ` +
                    `${recording.sampleCount} samples, ` +
                    `${formatDuration(recording.durationMs)}.`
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
                option.textContent = `${displayGestureLabel(label)} - ${formatBytes(file.bytes)} - ${new Date(file.modifiedAt).toLocaleString()}`;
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

    // ============================================
    // Gesture recordings & graphs (new feature)
    // ============================================
    function grSetStatus(text) {
        if (ui.grStatus) ui.grStatus.textContent = text;
    }

    function grSetStatsHtml(html) {
        if (!ui.grStats) return;
        ui.grStats.innerHTML = html || "";
    }

    function grSetChartsHtml(html) {
        if (!ui.grCharts) return;
        ui.grCharts.innerHTML = html || "";
    }

    function computeRecordingStats(recording) {
        const samples = (recording && Array.isArray(recording.samples)) ? recording.samples : [];
        if (!samples.length) return null;
        const fields = ["ax", "ay", "az", "gx", "gy", "gz"];
        const stats = {};
        fields.forEach((f) => {
            let min = Infinity, max = -Infinity, sum = 0;
            samples.forEach((s) => {
                const v = Number(s[f]) || 0;
                if (v < min) min = v;
                if (v > max) max = v;
                sum += v;
            });
            const avg = sum / samples.length;
            // peak as max absolute deviation from 0? use peak magnitude = max(abs)
            let peakAbs = 0;
            samples.forEach((s) => {
                const v = Math.abs(Number(s[f]) || 0);
                if (v > peakAbs) peakAbs = v;
            });
            stats[f] = { min, max, avg, peak: peakAbs };
        });
        const firstTs = Number(samples[0].timestamp) || 0;
        const lastTs = Number(samples[samples.length - 1].timestamp) || firstTs;
        const durationMs = Math.max(0, Number(recording.durationMs) || (lastTs - firstTs));
        return { stats, durationMs, sampleCount: samples.length };
    }

    function renderGrStats(rec, statsObj) {
        if (!statsObj) {
            grSetStatsHtml("<div class=\"gr-empty\">No data available.</div>");
            return;
        }
        const s = statsObj.stats;
        const parts = [];
        parts.push(`<div class="gr-stat"><span>Samples</span><strong>${statsObj.sampleCount}</strong></div>`);
        parts.push(`<div class="gr-stat"><span>Duration</span><strong>${formatDuration(statsObj.durationMs)}</strong></div>`);
        const fields = ["ax", "ay", "az", "gx", "gy", "gz"];
        fields.forEach((f) => {
            const st = s[f];
            parts.push(`<div class="gr-stat"><span>${f.toUpperCase()} min/max/avg</span><strong>${st.min.toFixed(3)}/${st.max.toFixed(3)}/${st.avg.toFixed(3)}</strong></div>`);
            parts.push(`<div class="gr-stat"><span>${f.toUpperCase()} peak (|v|)</span><strong>${st.peak.toFixed(3)}</strong></div>`);
        });
        grSetStatsHtml(parts.join(""));
    }

    function renderGrCharts(rec) {
        if (!window.thunaGestureCharts || !rec || !Array.isArray(rec.samples) || rec.samples.length === 0) {
            grSetChartsHtml("<div class=\"gr-empty\">No samples to plot.</div>");
            return;
        }
        const samples = rec.samples;
        const xValues = samples.map((s) => Number(s.elapsedMs) || 0);
        const accelSeries = [
            { name: "ax", color: "#0ea5e9", values: samples.map((s) => Number(s.ax) || 0) },
            { name: "ay", color: "#14b8a6", values: samples.map((s) => Number(s.ay) || 0) },
            { name: "az", color: "#6366f1", values: samples.map((s) => Number(s.az) || 0) }
        ];
        const gyroSeries = [
            { name: "gx", color: "#f59e0b", values: samples.map((s) => Number(s.gx) || 0) },
            { name: "gy", color: "#8b5cf6", values: samples.map((s) => Number(s.gy) || 0) },
            { name: "gz", color: "#ec4899", values: samples.map((s) => Number(s.gz) || 0) }
        ];
        const accHtml = window.thunaGestureCharts.lineChart({
            title: "Accelerometer (g) vs time",
            series: accelSeries,
            xValues,
            xUnit: "ms",
            width: 680,
            height: 180
        });
        const gyrHtml = window.thunaGestureCharts.lineChart({
            title: "Gyroscope (°/s) vs time",
            series: gyroSeries,
            xValues,
            xUnit: "ms",
            width: 680,
            height: 180
        });
        grSetChartsHtml(`<div class="gr-chart-title">Accelerometer (g)</div>${accHtml}<div class="gr-chart-title" style="margin-top:10px;">Gyroscope (°/s)</div>${gyrHtml}`);
    }

    async function refreshGestureRecordingsView() {
        if (!labApi || !ui.grRecordingList || !ui.grGestureSelect) return;
        const selectedGesture = ui.grGestureSelect.value;
        try {
            const files = await labApi.listRecordings();
            const filtered = files.filter((f) => {
                const lbl = f.label || String(f.name || "").split("_")[0];
                return lbl === selectedGesture;
            });
            const prev = new Set(Array.from(ui.grRecordingList.selectedOptions).map((o) => o.value));
            ui.grRecordingList.innerHTML = "";
            filtered.forEach((file) => {
                const option = document.createElement("option");
                option.value = file.name;
                option.title = file.name;
                option.textContent = `${new Date(file.modifiedAt).toLocaleString()} - ${formatBytes(file.bytes)}`;
                option.selected = prev.has(file.name);
                ui.grRecordingList.appendChild(option);
            });
            if (ui.grStatus) grSetStatus(`Found ${filtered.length} recording(s) for ${selectedGesture}.`);
        } catch (err) {
            grSetStatus(`Could not load recordings: ${err && err.message ? err.message : err}`);
        }
    }

    async function viewSelectedGestureRecordings() {
        if (!labApi || !ui.grRecordingList) return;
        const opts = Array.from(ui.grRecordingList.selectedOptions);
        const names = opts.map((o) => o.value);
        if (!names.length) {
            grSetStatus("Select at least one recording to view.");
            grSetStatsHtml("");
            grSetChartsHtml("");
            return;
        }
        try {
            const recs = [];
            for (const name of names) {
                const rec = await labApi.loadRecording(name);
                rec.name = name;
                recs.push(rec);
            }
            // Show stats/charts for the first selected (or combine note). Keep it simple: show first.
            const first = recs[0];
            const statsObj = computeRecordingStats(first);
            renderGrStats(first, statsObj);
            renderGrCharts(first);
            grSetStatus(names.length > 1
                ? `Showing first of ${names.length} selected: ${first.name}`
                : `Showing: ${first.name}`);
        } catch (err) {
            grSetStatus(`Could not load recording: ${err && err.message ? err.message : err}`);
            grSetStatsHtml("");
            grSetChartsHtml("");
        }
    }

    async function deleteSelectedGestureRecordings() {
        if (!labApi || !ui.grRecordingList) return;
        const opts = Array.from(ui.grRecordingList.selectedOptions);
        const names = opts.map((o) => o.value);
        if (!names.length) {
            grSetStatus("Select at least one recording to delete.");
            return;
        }
        if (!confirm(`Delete ${names.length} recording(s)? This cannot be undone.`)) return;
        try {
            if (typeof labApi.deleteRecording !== "function") {
                grSetStatus("Delete is not available in this app build.");
                return;
            }
            for (const name of names) {
                await labApi.deleteRecording(name);
            }
            grSetStatus(`Deleted ${names.length} recording(s).`);
            await refreshGestureRecordingsView();
            grSetStatsHtml("");
            grSetChartsHtml("");
        } catch (err) {
            grSetStatus(`Could not delete: ${err && err.message ? err.message : err}`);
        }
    }

    if (ui.grRefreshButton) ui.grRefreshButton.addEventListener("click", refreshGestureRecordingsView);
    if (ui.grViewButton) ui.grViewButton.addEventListener("click", viewSelectedGestureRecordings);
    if (ui.grDeleteButton) ui.grDeleteButton.addEventListener("click", deleteSelectedGestureRecordings);
    if (ui.grGestureSelect) ui.grGestureSelect.addEventListener("change", refreshGestureRecordingsView);

    // ============================================
    // GESTURE ANALYTICS — dedicated visualisation page.
    // Captures real ESP32 frames through the existing processed-sensor event,
    // stores them with the existing gestureLab persistence, and renders
    // descriptive statistics/charts without touching recognition logic.
    // ============================================

    function gaSetStatus(text) {
        if (ui.gaStatus) ui.gaStatus.textContent = text;
    }

    function gaSetLiveStatus(text) {
        if (ui.gaLiveStatus) ui.gaLiveStatus.textContent = text;
    }

    function currentGaRecording() {
        return gaRecording || pendingGaRecording;
    }

    function updateGaMetrics() {
        const current = currentGaRecording();
        const samples = current ? current.samples : [];
        const count = samples.length;
        const duration = count > 1 ? samples[count - 1].elapsedMs : 0;
        const label = current
            ? (pendingGaRecording && ui.gaGestureSelect
                ? ui.gaGestureSelect.value
                : current.label)
            : "-";

        setText(ui.gaMetricLabel, current ? displayGestureLabel(label) : label);
        setText(ui.gaMetricSamples, String(count));
        setText(ui.gaMetricDuration, formatDuration(duration));
    }

    function setGaBadge() {
        if (!ui.gaRecordingState) return;
        let text = "Idle";
        let stateClass = "";
        if (gaRecording) {
            text = "Recording";
            stateClass = "is-recording";
        } else if (pendingGaRecording) {
            text = "Ready to save";
            stateClass = "is-pending";
        }
        ui.gaRecordingState.textContent = text;
        ui.gaRecordingState.classList.remove("is-recording", "is-pending");
        if (stateClass) ui.gaRecordingState.classList.add(stateClass);
    }

    function renderGaControls() {
        const active = Boolean(gaRecording);
        const pending = Boolean(pendingGaRecording);
        const canStart = isStreamActive()
            && connectionState.source === "esp32"
            && !active
            && !pending
            && !currentLabRecording()
            && Boolean(labApi);

        if (ui.gaStartButton) ui.gaStartButton.disabled = !canStart;
        if (ui.gaStopButton) ui.gaStopButton.disabled = !active;
        if (ui.gaSaveButton) ui.gaSaveButton.disabled = active || !pending;
        if (ui.gaCancelButton) ui.gaCancelButton.disabled = !active && !pending;
        if (ui.gaGestureSelect) ui.gaGestureSelect.disabled = active;
        if (ui.gaFilterSelect) ui.gaFilterSelect.disabled = active || pending;

        setGaBadge();
        updateGaMetrics();
    }

    function collectGaFrame(event) {
        if (!gaRecording || !storage) return;
        const frame = event.detail || {};
        const raw = frame.raw || {};
        const timestamp = Number(frame.timestamp);
        if (!Number.isFinite(timestamp)) return;

        if (gaRecording.firstTimestamp === null) {
            gaRecording.firstTimestamp = timestamp;
        }
        if (gaRecording.samples.length >= 10000) return;

        // Store the complete raw time-series. This copy is only used by the
        // analytics page; the recognition pipeline keeps its own processing.
        gaRecording.samples.push({
            timestamp,
            elapsedMs: timestamp - gaRecording.firstTimestamp,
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
        gaRecording.lastTimestamp = timestamp;

        const now = Date.now();
        if (now - gaLastPaint > 200) {
            gaLastPaint = now;
            updateGaMetrics();
            const count = gaRecording.samples.length;
            const duration = count > 1 ? gaRecording.samples[count - 1].elapsedMs : 0;
            gaSetLiveStatus(
                `Recording ${displayGestureLabel(gaRecording.label)} — ` +
                `${count} samples, ${formatDuration(duration)}.`
            );
        }
    }

    window.addEventListener("thuna:sensor-processed", collectGaFrame);

    function startGaRecording() {
        if (!labApi || !storage) {
            gaSetLiveStatus("Recording storage is unavailable in this window.");
            return;
        }
        if (!isStreamActive() || connectionState.source !== "esp32") {
            gaSetLiveStatus("Connect the real ESP32 wristband on the Device Connection page first.");
            return;
        }
        if (currentLabRecording()) {
            gaSetLiveStatus("Save or discard the active Device recording before starting a new one.");
            return;
        }
        if (pendingGaRecording) {
            gaSetLiveStatus("Save or discard the stopped recording before starting a new one.");
            return;
        }

        const label = ui.gaGestureSelect ? ui.gaGestureSelect.value : "UNCLEAR";
        gaRecording = {
            label,
            format: "json",
            source: connectionState.source,
            endpoint: connectionState.endpoint,
            recordingMode: "intended",
            startedAt: new Date().toISOString(),
            firstTimestamp: null,
            lastTimestamp: null,
            samples: []
        };
        gaLastPaint = 0;

        renderGaControls();
        gaSetLiveStatus(`Recording ${displayGestureLabel(label)} — perform the gesture now.`);
        renderConnection(connectionState);
    }

    function stopGaRecording() {
        const active = gaRecording;
        if (!active) return;

        gaRecording = null;
        if (!active.samples.length) {
            pendingGaRecording = null;
            gaSetLiveStatus("Stopped before any samples were captured; nothing to save.");
        } else {
            pendingGaRecording = active;
            const count = active.samples.length;
            const duration = count > 1 ? active.samples[count - 1].elapsedMs : 0;
            gaSetLiveStatus(
                `Recording stopped — ${count} samples over ${formatDuration(duration)}. ` +
                "Select Save recording to keep it."
            );
        }
        renderGaControls();
        renderConnection(connectionState);
    }

    async function saveGaRecording() {
        const stopped = pendingGaRecording;
        if (!stopped || !labApi || !storage) return;

        const label = ui.gaGestureSelect ? ui.gaGestureSelect.value : stopped.label;
        try {
            const recording = storage.buildRecording(label, stopped.samples, {
                source: stopped.source,
                endpoint: stopped.endpoint,
                startedAt: stopped.startedAt
            });
            const saved = await labApi.saveRecording({
                format: stopped.format,
                recording
            });
            pendingGaRecording = null;

            gaSetLiveStatus(
                `Saved ${displayGestureLabel(label)} — ` +
                `${recording.sampleCount} samples, ${formatDuration(recording.durationMs)}.`
            );
            gaSetStatus(
                `Saved ${displayGestureLabel(label)}. Graphs and statistics updated.`
            );

            const savedRecording = Object.assign({}, recording, { name: saved && saved.name });
            showGaRecordings([savedRecording], "single");
            if (ui.gaFilterSelect &&
                Array.from(ui.gaFilterSelect.options).some((option) => option.value === label)) {
                ui.gaFilterSelect.value = label;
            }
            await refreshGaRecordings({ quiet: true });
            renderGaControls();
            renderConnection(connectionState);
        } catch (error) {
            gaSetLiveStatus(`Could not save recording: ${error && error.message ? error.message : error}`);
        }
    }

    function discardGaRecording() {
        gaRecording = null;
        pendingGaRecording = null;
        gaSetLiveStatus("Recording discarded; nothing was saved.");
        renderGaControls();
        renderConnection(connectionState);
    }

    async function refreshGaRecordings(options) {
        if (!labApi || !ui.gaRecordingList) return [];
        const quiet = Boolean(options && options.quiet);
        const filter = ui.gaFilterSelect ? ui.gaFilterSelect.value : "ALL";

        try {
            const files = await labApi.listRecordings();
            const filtered = files.filter((file) => {
                const label = file.label || String(file.name || "").split("_")[0];
                return filter === "ALL" || label === filter;
            });
            const previouslySelected = new Set(
                Array.from(ui.gaRecordingList.selectedOptions).map((option) => option.value)
            );

            ui.gaRecordingList.innerHTML = "";
            for (const file of filtered) {
                let meta = {
                    label: file.label || String(file.name || "").split("_")[0],
                    sampleCount: null,
                    durationMs: null,
                    startedAt: null
                };
                try {
                    const loaded = await labApi.loadRecording(file.name);
                    meta = {
                        label: loaded.label || meta.label,
                        sampleCount: loaded.sampleCount,
                        durationMs: loaded.durationMs,
                        startedAt: loaded.startedAt
                    };
                } catch (loadError) {
                    // Keep the file-level metadata if a single file is unreadable.
                }

                const when = meta.startedAt || file.modifiedAt;
                const whenText = new Date(when).toLocaleString();
                const optionsText = [
                    meta.sampleCount === undefined || meta.sampleCount === null
                        ? null
                        : `${meta.sampleCount} samples`,
                    meta.durationMs === undefined || meta.durationMs === null
                        ? null
                        : formatDuration(meta.durationMs)
                ].filter(Boolean).join(" · ");

                const option = document.createElement("option");
                option.value = file.name;
                option.title = `${displayGestureLabel(meta.label)} — ${whenText}`;
                option.textContent = `${displayGestureLabel(meta.label)} | ${whenText}` +
                    (optionsText ? ` | ${optionsText}` : "");
                option.selected = previouslySelected.has(file.name);
                ui.gaRecordingList.appendChild(option);
            }

            setText(
                ui.gaRecordingCount,
                `${filtered.length} recording${filtered.length === 1 ? "" : "s"}`
            );
            if (!quiet) {
                gaSetStatus(
                    filter === "ALL"
                        ? `${filtered.length} saved recording(s) available.`
                        : `Found ${filtered.length} recording(s) for ${filter}.`
                );
            }
            return filtered;
        } catch (error) {
            gaSetStatus(`Could not load recordings: ${error && error.message ? error.message : error}`);
            return [];
        }
    }

    async function loadGaSelectedRecordings() {
        if (!labApi || !ui.gaRecordingList) {
            throw new Error("Recording storage is unavailable in this window.");
        }
        const names = Array.from(ui.gaRecordingList.selectedOptions).map((option) => option.value);
        if (!names.length) {
            throw new Error("Select at least one saved recording.");
        }

        const recordings = [];
        for (const name of names) {
            const recording = await labApi.loadRecording(name);
            recording.name = name;
            recordings.push(recording);
        }
        return recordings;
    }

    function showGaRecordings(recordings, mode) {
        const list = Array.isArray(recordings) ? recordings : [];
        if (!list.length) {
            gaSetStatus("No recordings to display.");
            if (ui.gaStats) ui.gaStats.innerHTML = "";
            if (ui.gaCharts) ui.gaCharts.innerHTML = "";
            return;
        }
        if (!analyticsModule) {
            gaSetStatus("Gesture Analytics module is unavailable.");
            return;
        }

        const compare = mode === "compare" || list.length > 1;
        if (ui.gaStats) {
            ui.gaStats.innerHTML = analyticsModule.renderStats(list, { showHeading: compare });
        }
        if (ui.gaCharts) {
            ui.gaCharts.innerHTML = analyticsModule.renderCharts(list, {
                mode: compare ? "compare" : "single"
            });
        }

        if (compare) {
            gaSetStatus(`Comparing ${list.length} recordings across all six axes.`);
        } else {
            const first = list[0];
            gaSetStatus(
                `Showing ${first.name || "selected recording"} — ` +
                `${(first.label || "UNCLEAR")}, six sensor axes.`
            );
        }
    }

    async function viewGaSelected() {
        try {
            const recordings = await loadGaSelectedRecordings();
            const showAll = recordings.length === 1;
            showGaRecordings(showAll ? recordings : [recordings[0]], "single");
            if (recordings.length > 1) {
                gaSetStatus(
                    `Viewing the first of ${recordings.length} selected recordings. ` +
                    "Use Compare selected to overlay all of them."
                );
            }
        } catch (error) {
            gaSetStatus(`Could not load recording: ${error && error.message ? error.message : error}`);
        }
    }

    async function compareGaSelected() {
        try {
            const recordings = await loadGaSelectedRecordings();
            showGaRecordings(recordings, "compare");
        } catch (error) {
            gaSetStatus(`Could not compare recordings: ${error && error.message ? error.message : error}`);
        }
    }

    async function deleteGaSelected() {
        if (!labApi || !ui.gaRecordingList) return;
        const names = Array.from(ui.gaRecordingList.selectedOptions).map((option) => option.value);
        if (!names.length) {
            gaSetStatus("Select at least one recording to delete.");
            return;
        }
        if (typeof labApi.deleteRecording !== "function") {
            gaSetStatus("Delete is not available in this app build.");
            return;
        }
        if (!confirm(`Delete ${names.length} recording(s)? This cannot be undone.`)) return;

        try {
            for (const name of names) {
                await labApi.deleteRecording(name);
            }
            gaSetStatus(`Deleted ${names.length} recording(s).`);
            if (ui.gaStats) ui.gaStats.innerHTML = "";
            if (ui.gaCharts) ui.gaCharts.innerHTML = "";
            await refreshGaRecordings({ quiet: true });
        } catch (error) {
            gaSetStatus(`Could not delete recording: ${error && error.message ? error.message : error}`);
        }
    }

    if (ui.gaStartButton) ui.gaStartButton.addEventListener("click", startGaRecording);
    if (ui.gaStopButton) ui.gaStopButton.addEventListener("click", stopGaRecording);
    if (ui.gaSaveButton) ui.gaSaveButton.addEventListener("click", saveGaRecording);
    if (ui.gaCancelButton) ui.gaCancelButton.addEventListener("click", discardGaRecording);
    if (ui.gaRefreshButton) ui.gaRefreshButton.addEventListener("click", () => refreshGaRecordings());
    if (ui.gaFilterSelect) ui.gaFilterSelect.addEventListener("change", () => refreshGaRecordings());
    if (ui.gaViewButton) ui.gaViewButton.addEventListener("click", viewGaSelected);
    if (ui.gaCompareButton) ui.gaCompareButton.addEventListener("click", compareGaSelected);
    if (ui.gaDeleteButton) ui.gaDeleteButton.addEventListener("click", deleteGaSelected);
    if (ui.gaGestureSelect) ui.gaGestureSelect.addEventListener("change", updateGaMetrics);

    renderGaControls();
    refreshGaRecordings({ quiet: true });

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
            "labClassifyButton", "labValidateButton", "labRandomSetButton",
            "gaStartButton", "gaStopButton", "gaSaveButton", "gaCancelButton",
            "gaRefreshButton", "gaViewButton", "gaCompareButton", "gaDeleteButton"
        ].forEach((key) => {
            if (ui[key]) ui[key].disabled = true;
        });
    }
})();
