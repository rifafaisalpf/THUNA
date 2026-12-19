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

            // FOOD — repeated up-and-down wrist rhythm, rebuilt from all 21 real
            // FOOD recordings captured on 2026-12-17 plus the real YES/NO/
            // WASHROOM recordings in the same folder. No synthetic FOOD data was
            // used to set these values.
            //
            // The filtered `pitch` stream in the sparse FOOD logs is unreliable:
            // sensor gaps re-anchor the complementary filter and make the old
            // pitch-cycle counter miss every real FOOD recording. The real logs
            // instead show a repeatable raw-sensor signature:
            //   - accelerometer-derived pitch (tilt) moves more than raw roll,
            //     median tilt dominance 2.14x (YES median 0.32x);
            //   - gyroscope Y dominates X/Z, median 2.40x (YES 0.27x, NO 0.33x);
            //   - gyro-Y reaches the sensor's 250 dps limit and changes direction
            //     repeatedly; 2-4 up/down cycles is the target band;
            //   - duration varies from 0.54 s to 4.33 s and sample spacing from
            //     40 ms to over 600 ms, so detection uses timestamps and tolerates
            //     one longer pause.
            //
            // First 11 FOOD files are the reference split; the last 10 are a
            // held-out validation split. Sparse/incomplete files are rejected
            // rather than guessed. HELP has no real recordings yet and is not
            // part of this FOOD tuning. Re-tune with more people and hardware
            // before claiming real-world accuracy.
            FOOD_TARGET_CYCLES: 3,              // Nominal target, not a rigid rule
            FOOD_MIN_CYCLES: 1.5,               // Two half-turns = one complete cycle
            FOOD_MAX_CYCLES: 4.5,               // Reject excessive/chattering cycles
            FOOD_CENTRAL_MIN_CYCLES: 2.5,       // Full-confidence central band
            FOOD_CENTRAL_MAX_CYCLES: 3.5,       // Full-confidence central band
            FOOD_MIN_SAMPLES: 5,                // Too few samples cannot prove a rhythm
            FOOD_MIN_DURATION_MS: 500,
            FOOD_MAX_DURATION_MS: 5000,
            FOOD_MIN_TILT_DEG: 12,              // Raw accelerometer pitch range
            FOOD_MIN_GYRO_PEAK_DPS: 240,        // Observed FOOD gyro-Y saturation level
            FOOD_TILT_SWING_RATIO: 0.18,        // Hysteresis vs observed tilt range
            FOOD_TILT_SWING_MIN_DEG: 3,
            FOOD_MIN_HALF_MS: 50,               // Ignore sub-50 ms direction chatter
            FOOD_GYRO_RUN_RATIO: 0.35,          // Gyro run gate vs observed gyro peak
            FOOD_GYRO_RUN_MIN_DPS: 100,
            FOOD_MIN_TURNS: 3,                  // At least two half-turns of tilt
            FOOD_MIN_GYRO_RUNS: 3,              // Or three sustained gyro-Y directions
            FOOD_MIN_TILT_DOMINANCE: 1.0,       // Tilt at least as strong as raw roll
            FOOD_STRONG_TILT_DOMINANCE: 2.5,    // Allows lower gyro dominance
            FOOD_MIN_GYRO_DOMINANCE: 1.0,       // Gyro-Y must lead X/Z
            FOOD_PREFERRED_GYRO_DOMINANCE: 1.2, // Normal FOOD gyro-Y signature
            FOOD_MAX_PAUSE_MS: 1600,            // One longer pause is allowed
            FOOD_MAX_LONG_PAUSES: 1,
            FOOD_DENSE_SAMPLE_MS: 60,           // Below this, gaps reflect movement, not dropouts
            FOOD_MAX_RHYTHM_RATIO: 4.0,         // Reject rush-then-pause dense movements
            FOOD_CIRCULAR_MIN_ROUNDNESS: 0.60,  // Strong two-axis loop, not just coupled FOOD
            FOOD_CIRCULAR_MIN_ABS_TURNS: 1.0,
            FOOD_CIRCULAR_MIN_QUADRANTS: 4,
            FOOD_CYCLE_SEC_SWEET_MIN: 0.40,     // Best-confidence half-turn interval
            FOOD_CYCLE_SEC_SWEET_MAX: 1.60,
            FOOD_MIN_CONFIDENCE: 0.55,          // Accept only above this score
            FOOD_CONFIDENCE_WEIGHTS: {
                count: 0.25,
                frequency: 0.20,
                rhythm: 0.15,
                consistency: 0.15,
                dominance: 0.15,
                duration: 0.05,
                amplitude: 0.05
            },

            // WASHROOM - real-recording reference (2026-12-17 WASHROOM logs,
            // active window, still threshold 18 dps). 13 recordings total:
            // reference = first 7 by name, validation = last 6. Observed pattern:
            // a single hand wash/rub circular arc (not always a closed loop by
            // strict phase closure). Roll and pitch both move with comparable
            // scale; yaw is not dominant. Observed duration 1.72-2.40s, active
            // samples 18-50. Rejected as ambiguous: 10-40-20 (arc too small),
            // 10-40-31 (no continuous arc), 10-41-24 (only 2 quadrants),
            // 10-42-06 (too short/incomplete). The 10-40-35 arc is accepted
            // after lowering the arc floor from 0.45 to 0.40 turns.
            // Parameters are derived from observed ranges with margin; they do not
            // claim real-world accuracy.
            CIRCLE_MIN_AXIS_RANGE_DEG: 15,      // Both roll and pitch must move (obs min ~18/16 deg)
            CIRCLE_MIN_ROUNDNESS: 0.32,         // Both axes participate (obs min 0.34, max 0.93)
            CIRCLE_MIN_RADIUS_DEG: 2,           // Absolute radius noise floor
            CIRCLE_RADIUS_FRACTION: 0.05,       // Radius gate relative to loop size
            CIRCLE_MAX_RADIUS_CV: 1.15,         // Real arcs are less even than synthetic circles (obs 0.68-1.08)
            CIRCLE_MAX_PHASE_STEP_DEG: 180,     // Sampling discontinuity guard
            CIRCLE_REVERSAL_TOLERANCE_DEG: 45,  // Allow small corrections, not a reverse circle
            CIRCLE_TURN_CLOSURE_TOLERANCE_DEG: 20, // Sampling/trim tolerance for a closed loop
            CIRCLE_MAX_PHASE_GAP_MS: 250,       // Pause allowed inside the circle
            CIRCLE_MAX_PARTIAL_TURN: 0.25,      // Reject a significant extra arc beyond counted arc
            CIRCLE_MIN_PHASE_COVERAGE: 0.48,    // Enough valid circle samples (obs min 0.50)
            CIRCLE_MIN_QUADRANTS: 3,            // Line-like motion is not a circle
            CIRCLE_CANDIDATE_MIN_ABS_TURNS: 0.70, // Route circular-looking motion to circle checks
            CIRCLE_TURN_SEC_MIN: 0.50,          // Same plausibility floor as CYCLE_SEC_MIN
            CIRCLE_TURN_SEC_MAX: 3.5,           // Real wash arcs can be slightly slower (obs up to ~3.0s)
            WASHROOM_MIN_ARC_TURNS: 0.40,       // One meaningful arc/loop (accepted 0.44-0.77; rejects 0/0.35)
            WASHROOM_MAX_ARC_TURNS: 1.30,       // One gesture, not repeated circles (accepted max 0.77)
            WASHROOM_MAX_COMPLETED_TURNS: 1,    // Allow one closed loop; reject multiple circles
            WASHROOM_MAX_ABS_TURNS: 1.80,       // Total travel cap (obs pass max 1.46)
            WASHROOM_MIN_SAMPLES: 10,           // Real wash recordings have >=18 active samples
            WASHROOM_MIN_DURATION_MS: 1000,     // Real wash recordings 1724-2398ms; 1000ms keeps margin
            WASHROOM_MAX_DURATION_MS: 7000,     // Real wash recordings stay under 3s
            WASHROOM_MAX_YAW_DOMINANCE: 1.25,   // NO is yaw-dominant; wash uses roll/pitch
            WASHROOM_MAX_AXIS_DOMINANCE: 2.20,  // Reject strongly one-axis nod/shake-like motion
            WASHROOM_MIN_AXIS_RATIO: 0.25,      // Minor/major roll-pitch range ratio (obs min 0.33)

            // HELP — two distinct gentle taps. A tap is a short burst of raw
            // gyro activity separated from the next burst by a quiet gap.
            // These values are deliberately conservative and still require
            // validation with real wristband recordings.
            HELP_TAP_DPS: 70,                   // Raw gyro magnitude needed for a tap
            HELP_TAP_RELEASE_DPS: 45,           // Hysteresis release level
            HELP_TAP_MIN_MS: 20,                // Ignore a single-sample noise blip
            HELP_TAP_MAX_MS: 600,               // A tap is brief, not a sustained swing
            HELP_TAP_GAP_MIN_MS: 200,           // Keep a rebound inside the same tap
            HELP_TAP_GAP_MAX_MS: 1300,           // Both taps must fit before recorder idle
            HELP_TAP_BALANCE_MIN: 0.35,         // Weaker tap peak vs stronger tap peak
            HELP_MAX_ORIENTATION_RANGE_DEG: 45, // Taps should not swing the wrist far
            HELP_MAX_COMPLETED_TURNS: 2,        // A circle is not a tap gesture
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

            // Informational candidate model kept for comparison only. It is
            // not used by recognition/classifier.js. The production FOOD rule
            // above is the rebuilt raw-sensor rhythm detector.
            FOOD: {
                axis: 'raw accel pitch + gyro Y',
                rangeDeg: { min: 12, max: 120 },
                cycles: { min: 1.5, max: 4.5 },
                cycleSec: { min: 0.35, max: 1.60 },
                maxCrossAxisRatio: 1.00,
                minDominance: 1.00,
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
