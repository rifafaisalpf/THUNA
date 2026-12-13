# FOOD gesture recordings — removal record

Date: 2026-12-10

The FOOD gesture remains in THUNA with its existing meaning and message
("I NEED FOOD"), but its physical movement has changed from two complete
circles to exactly three repeated quick up-and-down wrist movements. The old
circular FOOD recordings were **not** relabelled as the new FOOD movement and
were **not** converted into training data. They were removed so the dataset
does not mix the old and new movement patterns.

## What was removed

### Active dataset

Location: `%APPDATA%\thuna\gesture-recordings`
(expanded: `C:\Users\USER\AppData\Roaming\thuna\gesture-recordings`)

18 FOOD JSON recordings were deleted:

- `FOOD_2026-12-09T06-10-08-951Z.json`
- `FOOD_2026-12-09T06-10-14-766Z.json`
- `FOOD_2026-12-09T06-10-20-139Z.json`
- `FOOD_2026-12-09T06-10-25-537Z.json`
- `FOOD_2026-12-09T06-10-31-325Z.json`
- `FOOD_2026-12-09T06-10-35-998Z.json`
- `FOOD_2026-12-09T06-10-41-077Z.json`
- `FOOD_2026-12-09T06-10-47-757Z.json`
- `FOOD_2026-12-09T07-06-12-292Z.json`
- `FOOD_2026-12-09T07-06-18-549Z.json`
- `FOOD_2026-12-09T07-06-24-692Z.json`
- `FOOD_2026-12-09T07-06-32-902Z.json`
- `FOOD_2026-12-09T07-06-38-370Z.json`
- `FOOD_2026-12-09T07-16-50-168Z.json`
- `FOOD_2026-12-09T07-17-04-807Z.json`
- `FOOD_2026-12-09T07-31-26-789Z.json`
- `FOOD_2026-12-09T07-31-32-923Z.json`
- `FOOD_2026-12-09T07-31-38-597Z.json`

Preserved in the same directory: 29 recordings labelled YES (10), NO (3),
WASHROOM (10) and HELP (6).

### Obsolete FOOD metadata

The old storage schema wrote `foodDirection` and `foodCircleCount` into every
new recording, including non-FOOD labels. Those keys were removed from the 17
affected JSON files that were kept:

- 6 HELP recordings (`HELP_*.json`)
- 10 WASHROOM recordings (`WASHROOM_*.json`)
- 1 YES recording (`YES_2026-12-09T07-16-27-407Z.json`)

Sample time-series, labels, timestamps and durations were left unchanged.

## Other locations checked

- `%APPDATA%\Electron\gesture-recordings` (legacy path): contains one YES
  recording only; no FOOD files and no FOOD metadata were present.
- `C:\Users\USER\Documents\Codex\2026-11-27\v\work\thuna-premerge-backup-2026-11-27`:
  recognition source and `node_modules` only; no recordings.
- `C:\Users\USER\Desktop\THUNA-github-backup`: missing/empty.
- Recursive scans of `Documents`, `Desktop` and `%APPDATA%` found no other
  `FOOD_*` recording files or `gesture-recordings` directories.

## Verification after removal

- None of the 18 removed circular FOOD filenames exist in the active dataset.
- No remaining recording file contains `foodDirection` or `foodCircleCount`.
- `gestureStorage.LABELS` still includes `FOOD`, because new three-repeat FOOD
  trials must be saved under that label.
- `SHAKE` is not a storage label, simulator profile or user-facing gesture.
- The automated tests read `FOOD-RECORDING-REMOVAL.json` and fail if any removed
  file reappears.
- No old FOOD recording has been relabelled or reused as new FOOD training data.

## Machine-readable manifest

`FOOD-RECORDING-REMOVAL.json` lists the removed filenames, the scrubbed metadata
files and the reason for removal. The validation test uses it as an audit check.

## Consequence

There are currently **zero** recordings of the new three-repeat FOOD movement.
The production `FOOD_*` thresholds in `recognition/config.js` are provisional
and were chosen from the existing YES recordings plus the simulator. Reliable
FOOD recognition is not claimed until fresh FOOD recordings are captured through
the Live Recording Session from a real ESP32/MPU6050 wristband.
