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

            // FOOD — exactly two complete circles in the same direction.
            // Geometry/sampling rules only; not derived from old FOOD recordings.
            FOOD_MIN_AXIS_RANGE_DEG: 18,        // Both roll and pitch must move
            FOOD_MIN_ROUNDNESS: 0.35,           // Circle must use both axes
            FOOD_MIN_RADIUS_DEG: 2,             // Absolute radius noise floor
            FOOD_RADIUS_FRACTION: 0.05,         // Radius gate relative to loop size
            FOOD_MAX_RADIUS_CV: 0.45,           // Loose geometry guard
            FOOD_MAX_PHASE_STEP_DEG: 180,       // Sampling discontinuity guard
            FOOD_REVERSAL_TOLERANCE_DEG: 45,    // Allow small corrections, not a reverse circle
            FOOD_TURN_CLOSURE_TOLERANCE_DEG: 20, // Sampling/trim tolerance for a closed loop
            FOOD_MAX_PHASE_GAP_MS: 250,         // Pause allowed between two circles
            FOOD_MAX_PARTIAL_TURN: 0.25,        // Reject a significant third arc
            FOOD_MIN_PHASE_COVERAGE: 0.60,      // Enough valid circle samples
            FOOD_MIN_QUADRANTS: 3,              // Line-like motion is not a circle
            FOOD_CANDIDATE_MIN_ABS_TURNS: 0.75, // Route circular-looking motion to FOOD checks
            FOOD_REQUIRED_TURNS: 2,             // Exactly two completed revolutions
            FOOD_TURN_SEC_MIN: 0.50,            // Same plausibility floor as CYCLE_SEC_MIN
            FOOD_TURN_SEC_MAX: 3.0,             // Same plausibility ceiling as CYCLE_SEC_MAX

            // WASHROOM — exactly one complete circle in one direction.
            // It reuses the FOOD roll/pitch geometry and turn-speed guards;
            // only the completed-turn count differs.
            WASHROOM_REQUIRED_TURNS: 1,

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
                NO: 'yaw'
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
            VERSION: 'candidate-v1',
            STILL_DPS: 18,
            MIN_ACTIVE_SAMPLES: 12,
            PEAK_RATIO: 0.25,
            FOOD_FIRST: true,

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

            FOOD: {
                axes: ['roll', 'pitch'],
                minCombinedRangeDeg: 25,
                turns: { min: 2, max: 2 },
                requireConsistentDirection: true,
                maxResidualTurns: 0.25,
                minRoundness: 0.35,
                maxRadiusCv: 0.45,
                minSmoothness: 0.85,
                minQuadrants: 3,
                minPhaseCoverage: 0.60,
                candidate: {
                    minRoundness: 0.50,
                    minAbsoluteTurns: 0.60,
                    minQuadrants: 3,
                    minPhaseCoverage: 0.40
                }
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
