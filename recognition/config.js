(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.thunaConfig = factory();
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /**
     * THUNA recognition tuning — single source of truth.
     *
     * All gesture thresholds live here so they can be adjusted after testing
     * with the actual wristband. Individual modules still accept overrides:
     *   createSensorProcessor(options)
     *   createGestureRecorder(userConfig)
     *   createClassifier(customThresholds)
     *
     * Units:
     *   angles/ranges/swings -> degrees
     *   gyro/motion/noise    -> degrees per second
     *   durations/timestamps -> milliseconds
     */
    const THUNA_CONFIG = {
        classifier: {
            // Shared guards
            STILL_DPS: 18,              // Stillness used when trimming recording ends
            MIN_RANGE_DEG: 10,          // Minimum movement on the dominant axis
            MIN_ACTIVE_SAMPLES: 12,     // Minimum active samples (~0.24 s at 50 Hz)

            // Relative oscillation detection
            RELATIVE_SWING_RATIO: 0.28, // Swing must exceed 28% of the axis range
            MIN_SWING_DEG: 5,           // Absolute swing floor (noise guard)
            DOMINANCE_RATIO: 1.25,      // Primary axis vs. the next largest axis

            // Cycle / rhythm tolerance
            MIN_CYCLES: 2,              // YES and NO require at least 2 cycles
            MAX_CYCLES: 3.5,            // Allow a slightly extra half cycle
            SWING_CONSISTENCY: 0.20,    // Middle swings: min >= 20% of max
            RHYTHM_RATIO: 3.5,          // Slowest peak gap <= 3.5x fastest
            CYCLE_SEC_MIN: 0.30,        // Reject impossibly fast twitches
            CYCLE_SEC_MAX: 4.0,         // Allow slower natural gestures

            // YES — predominantly vertical (pitch)
            PITCH_SWING_DEG: 12,         // Absolute floor only; relative rule dominates
            UD_MIN_RANGE: 15,

            // NO — predominantly horizontal (yaw)
            YAW_SWING_DEG: 12,
            LR_MIN_RANGE: 15,

            // FOOD — repeated up-and-down wrist movement (pitch axis).
            //
            // Natural performance varies, so the cycle count is a tolerant band
            // rather than an exact value. The movement is recognised from the
            // whole pattern: cycle count inside an allowed band, speed, rhythm,
            // amplitude consistency, pitch dominance, duration, strength and a
            // combined confidence score. A slightly low or high count is not a
            // reason to reject on its own.
            //
            // FOOD and YES both move vertically. They are separated mainly by
            // pitch dominance and speed: the real FOOD trials are pitch-dominant
            // and faster (0.45-0.73 s/cycle), while the real YES trials are
            // roll-dominant and slower (mostly >=1.0 s/cycle). The FOOD cycle
            // band deliberately overlaps YES so genuine 2-cycle FOOD is not
            // lost; the dominance and speed gates keep YES out.
            //
            // PROVISIONAL: derived from 23 real FOOD trials recorded 2026-12-10
            // plus the existing YES recordings. The eight earliest FOOD trials
            // (17:04) were inspected and rejected as references (low pitch
            // dominance / too fast / too short); they are not used to set these
            // values. Re-tune with more people and hardware before claiming
            // real-world accuracy.
            FOOD_TARGET_CYCLES: 3,              // Nominal target, not a rigid rule
            FOOD_MIN_CYCLES: 2.0,               // Allowed lower bound (configurable)
            FOOD_MAX_CYCLES: 4.0,               // Allowed upper bound (configurable)
            FOOD_CENTRAL_MIN_CYCLES: 2.5,       // Full-confidence central band
            FOOD_CENTRAL_MAX_CYCLES: 3.5,       // Full-confidence central band
            FOOD_CYCLE_SEC_MIN: 0.35,           // Reject impossibly fast twitches
            FOOD_CYCLE_SEC_MAX: 0.78,           // Stay faster than a slow YES nod
            FOOD_CYCLE_SEC_SWEET_MIN: 0.40,     // Best-confidence cycle duration
            FOOD_CYCLE_SEC_SWEET_MAX: 0.75,     // Best-confidence cycle duration
            FOOD_MIN_RANGE_DEG: 8,              // Minimum up/down amplitude
            FOOD_PITCH_DOMINANCE_RATIO: 0.95,   // Pitch must lead or nearly lead roll/yaw
            FOOD_SWING_RATIO: 0.28,             // Peak gate relative to observed range
            FOOD_MIN_SWING_DEG: 4,              // Absolute noise floor
            FOOD_SWING_CONSISTENCY: 0.18,       // Middle swings: min >= 18% of max
            FOOD_RHYTHM_RATIO: 4.0,             // Slowest peak gap <= 4x fastest
            FOOD_MIN_DURATION_MS: 700,          // Enough time for at least 2 cycles
            FOOD_MAX_DURATION_MS: 4500,         // Reject long ambiguous movement
            FOOD_DURATION_SWEET_MIN_MS: 1000,   // Best-confidence duration band
            FOOD_DURATION_SWEET_MAX_MS: 3600,   // Best-confidence duration band
            FOOD_AMPLITUDE_SWEET_DEG: 22,       // Amplitude that scores full strength
            FOOD_MIN_CONFIDENCE: 0.55,          // Accept only above this score
            FOOD_CONFIDENCE_WEIGHTS: {
                count: 0.30,
                frequency: 0.20,
                rhythm: 0.15,
                consistency: 0.10,
                dominance: 0.15,
                duration: 0.05,
                amplitude: 0.05
            },

            // WASHROOM — exactly one complete roll/pitch circle in one direction.
            // Geometry/sampling rules only; not derived from any legacy circular set.
            CIRCLE_MIN_AXIS_RANGE_DEG: 18,      // Both roll and pitch must move
            CIRCLE_MIN_ROUNDNESS: 0.35,         // Circle must use both axes
            CIRCLE_MIN_RADIUS_DEG: 2,           // Absolute radius noise floor
            CIRCLE_RADIUS_FRACTION: 0.05,       // Radius gate relative to loop size
            CIRCLE_MAX_RADIUS_CV: 0.45,         // Loose geometry guard
            CIRCLE_MAX_PHASE_STEP_DEG: 180,     // Sampling discontinuity guard
            CIRCLE_REVERSAL_TOLERANCE_DEG: 45,  // Allow small corrections, not a reverse circle
            CIRCLE_TURN_CLOSURE_TOLERANCE_DEG: 20, // Sampling/trim tolerance for a closed loop
            CIRCLE_MAX_PHASE_GAP_MS: 250,       // Pause allowed inside the circle
            CIRCLE_MAX_PARTIAL_TURN: 0.25,      // Reject a significant extra arc
            CIRCLE_MIN_PHASE_COVERAGE: 0.60,    // Enough valid circle samples
            CIRCLE_MIN_QUADRANTS: 3,            // Line-like motion is not a circle
            CIRCLE_CANDIDATE_MIN_ABS_TURNS: 0.75, // Route circular-looking motion to circle checks
            CIRCLE_TURN_SEC_MIN: 0.50,          // Same plausibility floor as CYCLE_SEC_MIN
            CIRCLE_TURN_SEC_MAX: 3.0,           // Same plausibility ceiling as CYCLE_SEC_MAX
            WASHROOM_REQUIRED_TURNS: 1,         // Exactly one completed revolution

            // HELP — two distinct gentle taps. A tap is a short burst of raw
            // gyro activity separated from the next burst by a quiet gap.
            // These values are deliberately conservative and still require
            // validation with real wristband recordings.
            HELP_TAP_DPS: 70,                   // Raw gyro magnitude needed for a tap
            HELP_TAP_RELEASE_DPS: 35,           // Hysteresis release level
            HELP_TAP_MIN_MS: 20,                // Ignore a single-sample noise blip
            HELP_TAP_MAX_MS: 300,               // A tap is brief, not a sustained swing
            HELP_TAP_GAP_MIN_MS: 120,           // Keep a rebound inside the same tap
            HELP_TAP_GAP_MAX_MS: 650,           // Both taps must fit before recorder idle
            HELP_TAP_BALANCE_MIN: 0.35,         // Weaker tap peak vs stronger tap peak
            HELP_MAX_ORIENTATION_RANGE_DEG: 35, // Taps should not swing the wrist far
            HELP_MAX_COMPLETED_TURNS: 0         // A circle is not a tap gesture
        },

        recorder: {
            START_DPS: 30,              // Motion needed to start a recording (upper bound)
            ADAPTIVE_START: true,       // Derive start level from calibrated noise
            START_NOISE_MULTIPLIER: 3.5,
            MIN_START_DPS: 20,          // Adaptive level never goes below this (> STILL_DPS)

            STILL_DPS: 18,              // Below this counts as "still" for arming/ending
            PRE_STILL_MS: 800,          // Hold still this long to arm
            IDLE_MS: 900,               // Stillness that ends a recording
            MIN_GESTURE_MS: 400,        // Reject shorter movements
            MAX_GESTURE_MS: 10000,
            COOLDOWN_MS: 500,
            MAX_SAMPLES: 500,           // 10 s at 50 Hz
            PRE_ROLL_SAMPLES: 15,
            MIN_SAMPLE_INTERVAL_MS: 15
        },

        processor: {
            ALPHA: 0.98,                // Complementary filter weight
            CALIBRATION_SAMPLES: 50     // ~1 s at 50 Hz
        },

        // Analysis-stage margins only. These do not change recognition; they
        // turn recorded wristband data into proposed ranges for later tuning.
        analysis: {
            PEAK_RATIO: 0.25,           // Swing must exceed 25% of axis range
            MIN_SAMPLES: 6,
            STILL_DPS: 18,              // Trim still ends before measuring gestures
            ACTIVE_MARGIN_SAMPLES: 2,
            CIRCLE_CENTRE: 'median',    // Median is robust to drift and partial loops
            CIRCLE_RADIUS_FRACTION: 0.05,
            CIRCLE_MIN_RAD_DEG: 0.5,
            CIRCLE_MAX_STEP_DEG: 150,
            GESTURE_CYCLE_AXIS: {
                YES: 'roll',
                NO: 'yaw',
                FOOD: 'pitch'
            },
            INTENTIONAL_MARGIN: 0.80,   // p10 * 0.8 / p90 / 0.8 -> broad range
            UNCLEAR_GUARD: 1.15,        // Reserved until real UNCLEAR recordings exist
            DURATION_MARGIN: 0.20,
            CYCLE_TOLERANCE: 0.5,
            TURN_TOLERANCE: 0.3,
            CROSS_AXIS_MARGIN: 0.25,
            MAX_RECORDINGS: 200
        },

        // Candidate recognition ranges for the validation stage only.
        // These are NOT loaded by recognition/classifier.js.
        validation: {
            VERSION: 'candidate-v3',
            STILL_DPS: 18,
            MIN_ACTIVE_SAMPLES: 12,
            PEAK_RATIO: 0.25,

            YES: {
                axis: 'roll',
                rangeDeg: { min: 39, max: 91 },
                cycles: { min: 1.35, max: 4.19 },
                maxCrossAxisRatio: 0.90,
                minDominance: 1.10,
                maxRhythmRatio: 7.0
            },

            NO: {
                axis: 'yaw',
                rangeDeg: { min: 57, max: 109 },
                cycles: { min: 1.5, max: 4.5 },
                maxCrossAxisRatio: 0.90,
                minDominance: 1.10,
                maxRhythmRatio: 7.0
            },

            // Informational candidate model. The cycle band is wider than the
            // production classifier because this model counts cycles as
            // swings / 2 (no start-at-rest correction), which reads about half
            // a cycle high. It still demonstrates the tolerant 2-4 cycle range.
            FOOD: {
                axis: 'pitch',
                rangeDeg: { min: 8, max: 120 },
                cycles: { min: 1.5, max: 4.5 },
                cycleSec: { min: 0.35, max: 0.78 },
                maxCrossAxisRatio: 1.05,
                minDominance: 0.95,
                maxRhythmRatio: 4.0
            },

            UNCLEAR: {
                requiredSamples: 5,
                guardEnabled: false,
                note: 'No real UNCLEAR recordings are available; rejection is not claimed yet.'
            }
        }
    };

    return {
        THUNA_CONFIG,
        DEFAULT_CLASSIFIER_THRESHOLDS: THUNA_CONFIG.classifier,
        DEFAULT_RECORDER_CONFIG: THUNA_CONFIG.recorder,
        DEFAULT_PROCESSOR_CONFIG: THUNA_CONFIG.processor,
        DEFAULT_ANALYSIS_CONFIG: THUNA_CONFIG.analysis,
        DEFAULT_VALIDATION_CONFIG: THUNA_CONFIG.validation
    };
}));
