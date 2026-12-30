# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

> Labrynth follows semantic versioning with an explicit prerelease ladder for
> beta testers: `X.Y.Z-alpha.N` (lab/internal) → `-beta.N` (external testers) →
> `-rc.N` → stable `X.Y.Z`. The old `-dev` suffix is retired as of v3.0.0.

---

## [Unreleased]

## [3.0.1] - 2026-12-30

### Changed
- CI compiles the Windows installer script (`installer-script` job) on every PR.
- Stable release notes say macOS is built but untested, and describe the 3.0.0 upgrade on Windows.
- Frontend: each hardware card's **Set** button now sits in the card header beside a sync chip
  (*Not sent* / *Unsent changes* / *Synced*). Red input outlines show only on an armed device, and
  Arm stays disabled while a card's values are invalid; a disarmed card can be configured freely.
- Frontend: the Shock Output card no longer shows the Armed/Disarmed text. The pre-session modal
  shows the Shock Output box only when the output is armed, and the Paradigm Flow diagram gains a
  SHOCK lane when it is armed.
- Frontend: the progress mouse reacts to a delivered shock with a bigger jump, a separate shocked
  pose and a cartoon flash (still off under reduced motion).

### Fixed
- Windows in-app update: the update no longer deletes the uninstaller. The uninstaller and the
  shortcut icon are copied into the new version's folder, and Settings > Apps shows the new
  version. Uninstalling removes the whole install folder, including files a later update added.
- Windows installer: installing over Labrynth 3.0.0 (an all-users install) now removes that copy
  first instead of installing a second, per-user copy beside it. Windows asks once for
  administrator permission; if the removal fails, setup stops and says how to remove it by hand.
- Stable releases: the fixed-name `labrynth-<os>` download aliases are made before signing, so
  `SHA256SUMS` lists them. `verify-release-assets.sh` now fails on any file `SHA256SUMS` does not
  list, and `--stable` requires the four aliases.
- Frontend: the Firmware Upload card no longer lists the UNO `_lite` firmware for a Mega. It starts
  on the resolved board and discards stale firmware-list replies.

### Removed
- Frontend + CLI: the **external start trigger** ("Wait for external trigger" start mode,
  External Trigger hardware card, the `armed` session state, `ConfigLock`, and the
  `arm-trigger` / `disarm-trigger` client calls) is removed end to end, along with
  `docs/external-trigger.md`. Sessions start only from the Start button. Old saved
  presets that still carry an `externalTrigger` hardware entry are ignored.

### Added
- Frontend + CLI: **Timeout mode** control on the RH/LH lever cards (FR, PR, VI and
  their lite twins) — choose whether the lever timeout window opens on *every active
  press* or only on the *reward-triggering press*. Sent as command 1077 (RH) / 1377
  (LH); requires the bundled reacher firmware that handles those codes.
  **The default is 0 = every active press, which is exactly how every previous
  version behaved** — existing sessions, built-in presets and saved user presets are
  unchanged. Saved presets from older builds simply lack the key and fall back to 0.
- The new mode matters most at ratio > 1. Under the legacy behavior a press inside an
  open timeout window is classified `TIMEOUT` and does **not** count toward the ratio,
  so FR2 with a 20 s timeout requires the animal to space *every* press by ≥ 20 s to
  earn anything, and a VI availability window can be missed outright because the lever
  is still locked out. Selecting "Reward-triggering press only" removes that coupling.
  Explained in Help → Configuration → Hardware Controls → Levers.
- The mode is carried in the session start summary and captured by newly saved user
  presets, so what was run is recoverable from the session record.
- Frontend: the session start modal shows the shock output as its own red banner
  (armed or disarmed, with its settings spelled out) on boards that have one.
- Frontend: a warning when a Pavlovian session starts with no cue armed.
- Selectable **shock pin** for Shock Output (default 22, sent as command 1476). Mega
  `fr` sketch only; requires reacher 3.4.0-beta.12.
- CI: a check that rejects Windows-reserved file names (`con`, `prn`, `aux`, `nul`,
  `com0`–`com9`, `lpt0`–`lpt9`) anywhere in the tree.
- Frontend: **SHOCKS** (this segment) and **TOTAL SHOCKS** (all segments) counters in the
  session stats, on boards with the shock output. Only delivered shocks count; omitted
  and suppressed draws do not.
- Frontend: the progress-bar mouse jolts when a shock is delivered.
- Frontend: a **Live** button on the Event Timeline that resumes auto-scroll after you
  scroll back.

### Changed
- The shock card is now **Shock Output** everywhere a user sees it.
- Every device card has one **SET** button that sends all of its settings in order.
- Shock Output Block mode fields are **Rewards per block (N)** and **Shocks per block
  (K)**, with a visible description of the mode.
- The shock output defaults to unconfigured (duration 0, N 0). **Arm** stays disabled
  until a configured SET has been sent.
- Shock Output: **Arm** and the **Test-mode pulses** toggle no longer ask for
  confirmation; the one-shot **Test Pulse** still does. Turning test-mode pulses on is
  disabled until a configured SET has been sent, like Arm. Status reads **Armed** /
  **Disarmed**.
- Event Timeline: a fixed time scale (10 px/s) with a gridline every 10 s and a label
  every 30 s, so spacing no longer changes as the session grows; the lanes scroll
  horizontally from the first minute, and lane names stay pinned on the left.

### Fixed
- Frontend: the lever **Timeout** row is no longer rendered on `omission_lite`. Its
  visibility gate compared the paradigm string exactly against `"omission"`, so the
  lite twin fell through and showed a control the firmware has no timeout for.
- Frontend: the preset-apply and session-start dispatch loops now consult a per-param
  paradigm gate (`PARAM_PARADIGMS` / `canDispatchParam` in `devicePresets.ts`) before
  sending a device parameter. The backend rejects a command it does not declare for
  the session's paradigm with a 400, and that rejection throws out of the same block
  that later calls `startProgram()` — so an undeclared code did not degrade a session,
  it stopped it starting. Caught in review before release: as first written, the new
  `timeoutMode` param would have blocked every **omission** session start.

### Known issues
- The shock output works on the Arduino Mega with the `fr` sketch only.
- A Pavlovian session started with no cues armed ends immediately. With reacher
  3.4.0-beta.10 or later, Stop returns at once.

---

## [3.0.1-alpha.21] - 2026-09-01

_Corrects the frontend device-name tables against reacher's new machine-readable
schema export, fixes an infusion miscount after WebSocket reconnects, and disables
a laser control that firmware silently ignores on VI/Omission. Bundled reacher
backend/firmware bumped to v3.4.0-alpha.8._

> **Re-flash required.** a8 recompiles all nine firmware sketches so an unhandled
> command is echoed back with its code. Existing boards keep the old firmware
> until re-flashed from this build.

### Fixed
- Frontend: LH-only laser routing is now **disabled with the reason shown** on
  `vi`, `omission` and their lite twins. Those sketches have no
  `LASER_LEVER_FILTER` and ignore command 685, so selecting "LH lever" did not
  switch the laser — it left the *previous* contingency in force. Choosing RH and
  then LH gave a UI showing LH while the rig kept stimulating on RH presses, for a
  whole session, in data that looks normal
- Frontend: infusion counts no longer reset after a WebSocket reconnect on operant
  paradigms. The reconnect recompute counted only the Pavlovian `PUMP` spelling and
  missed the operant `PUMP_1`, so a single reconnect zeroed the count and a
  subsequent segment split folded that zero into the cumulative total permanently.
  Display-only: the kernel counts both spellings and enforces the infusion limit
  from its own counter, so no session ever ran long, and `controller_log.json`
  retains the raw events for recounting any affected export
- Frontend: lick-circuit pin overrides now hydrate into the UI
  (`LICK_CIRCUIT` → `LICK`, matching the level-000 config namespace)
- Frontend: `EventTimeline` device tables reconciled against the namespaces reacher
  actually emits — adds the missing `SLM` lane label, drops `MICROSCOPE` (level 008,
  never a behavior event) and `RH_LEVER`/`LH_LEVER` (never serial names at any
  firmware version)
- CI: `build-prerelease.yml` no longer publishes a release with zero assets
  attached. Platform builds run with `continue-on-error`, so a total build failure
  previously still published a prerelease whose notes named a bundled reacher
  version with nothing attached — indistinguishable from a good release

### Added
- Frontend: `npm run gen:gaps` generates `src/generated/firmwareGaps.ts` from
  reacher's `KNOWN_FIRMWARE_GAPS`, so UI gates for unimplemented firmware commands
  are derived rather than hand-written and lift automatically once the gap closes
- Tooling: `web/eslint.config.js`. `npm run lint` has been broken since the ESLint 9
  upgrade — no flat config existed, and it exited 0 through a pipe, so a broken lint
  read as a passing one. Adds the missing `typescript-eslint` and
  `eslint-plugin-react-hooks` deps; now reports 0 errors, 34 warnings (a triage
  backlog of react-hooks v6 findings, deliberately non-blocking)

### Changed
- Bundled reacher backend/firmware pinned to **v3.4.0-alpha.8**
  (`reacher2p>=3.4.0a8`). That release adds the machine-readable schema export this
  build's gap generator consumes, corrects the kernel's lick-circuit device name,
  and takes exported infusion/press/trial counts from the kernel rather than the
  browser

### Known issues
- Saved presets still store `contingency: "lh"` and re-dispatch it on apply, so a
  preset authored on an FR rig still sends command 685 on a VI rig even though the
  control is now disabled there. Gating the control does not cover the preset path

---

## [3.0.1-alpha.12] - 2026-07-27

_Adds fr_lite session presets; reacher backend pinned to v3.3.0 so fr_lite sessions
are functional end-to-end._

### Added
- Frontend: Session Preset menu on the Session Configuration page now offers fr_lite
  presets (High/Mid/Low/Extinction — mirrors the existing FR presets, minus
  microscope/SLM, which don't exist on lite firmware). Previously only `fr` and
  `pavlovian` had presets
  ([#107](https://github.com/Otis-Lab-MUSC/labrynth/issues/107))
- Frontend: `ParadigmFlowDiagram.tsx` — fr_lite now renders the same FR trial
  timeline as fr, instead of silently rendering nothing

### Changed
- Bundled reacher backend/firmware pinned to **v3.3.0** (`reacher2p>=3.3.0`). That
  release fixes fr_lite sessions being non-functional server-side (the
  command-dispatch gate rejected fr_lite commands with a 400) — this build's new
  fr_lite presets require it
  ([reacher#53](https://github.com/Otis-Lab-MUSC/reacher/issues/53))
- Frontend: `ParadigmSettings.tsx`, `LeverControl.tsx`, `SessionStartModal.tsx` —
  ratio-visibility/send checks for `paradigm === "fr"` now also match `fr_lite`
- Frontend: `mock.ts` demo-mode `listParadigms` now mirrors the real backend's
  board-aware UNO-to-lite-only filtering instead of a static list

---

## [3.0.1-alpha.11] - 2026-07-24

### Changed
- Frontend: `ConfigurationPanel.tsx` now hides the "Two-Photon Devices" section when
  `session.board === "uno"`, matching the new reacher `fr_lite` firmware, which drops
  Microscope + SLM sync entirely to fit the UNO's flash/RAM budget
  ([reacher#51](https://github.com/Otis-Lab-MUSC/reacher/issues/51))

### Fixed
- Frontend: FR self-administration presets (SA High/Mid/Low, Extinction) encoded
  `primaryPump.contingency.delay: 0`, which under the old cue-chained reward model
  meant "right after the cue" but under the current per-device onset-delay firmware
  model means "simultaneous with the cue." Delay is now 1600ms, matching the primary
  cue's duration, so the pump fires as the tone ends
  ([#104](https://github.com/Otis-Lab-MUSC/labrynth/issues/104))
- Frontend: `defaultHardwareUiState()` — the shared "no preset selected" template
  used by every paradigm — now zeroes all fields, so a freshly-opened session starts
  fully inert (unarmed + zeroed) instead of showing non-zero placeholder values,
  matching the companion firmware fix in reacher#49
  ([#104](https://github.com/Otis-Lab-MUSC/labrynth/issues/104))

---

## [3.0.1-alpha.9] - 2026-07-22

_Ships the reacher v3.1.1 backend and firmware, which fixes SLM SYNC timestamp capture on the Mega 2560._

### Changed
- Bundled reacher backend/firmware pinned to **v3.1.1** (`reacher2p>=3.1.1`). That
  release fixes SLM SYNC never capturing a timestamp on a Mega 2560 — the firmware
  armed the pin-change interrupt on the wrong PORTB bit. **Reflash the board after
  installing this build**; the corrected hex only ships from reacher v3.1.1 onward
  ([reacher#47](https://github.com/Otis-Lab-MUSC/reacher/issues/47))

### Fixed
- Frontend: the SLM timestamp pin selector now mirrors the backend's board-split
  PCINT0 set via `pcint0PinsFor()`. A Mega 2560 previously offered pins 8 and 9,
  which are PORTH on that part and cannot raise `PCINT0_vect` at all — selecting one
  produced a pin the firmware could never capture on. An unknown board now falls back
  to the Mega set rather than the wider UNO set, matching backend `board_sets()`,
  because board detection returns `None` for clone USB IDs on real Mega hardware
  ([#102](https://github.com/Otis-Lab-MUSC/labrynth/issues/102))

### Added
- Frontend: SLM pin overrides wired into the pin-override hydration mapping, so a
  saved SLM pin is restored on reconnect alongside the other components. (Shipped in
  v3.0.1-alpha.8, which went out without a changelog entry; recorded here.)

---

## [3.0.1-alpha.7] - 2026-07-20

### Added
- Frontend: SLM FRAMES stat added to the Session-page live stats, derived from SLM TIMESTAMP events in session.behaviorData
  ([#99](https://github.com/Otis-Lab-MUSC/labrynth/issues/99))
- Frontend: SLM SYNC laser record-keeping fields added to session bookkeeping
  ([#98](https://github.com/Otis-Lab-MUSC/labrynth/pull/98))

### Changed
- Frontend: the "FRAMES" Session-page stat renamed to "2P FRAMES" for clarity alongside the new SLM FRAMES stat
  ([#99](https://github.com/Otis-Lab-MUSC/labrynth/issues/99))
- Frontend: laser contingent-on UI reformatted to match the cue/pump layout;
  paradigm-based laser dispatch adjusted accordingly; removed the
  `traceInterval` paradigm setting
  ([#98](https://github.com/Otis-Lab-MUSC/labrynth/pull/98))

### Fixed
- Frontend: pre-session timeline corrected; added a null-check on param-apply
  for the new SLM laser fields
  ([#98](https://github.com/Otis-Lab-MUSC/labrynth/pull/98))

---

## [3.0.1-alpha.5] - 2026-06-29

_Session export reliability: clear stale export state on program restart/split and guard concurrent exports._

### Fixed
- Frontend: `handleRestart` and `handleSplit` now reset `exportState` so a prior
  program's saved `file_path` can no longer suppress the next program's auto-export
  on abnormal session termination (`server_suspended`, `session_orphaned`, WS
  give-up) — root cause of successive-session data loss
  ([#95](https://github.com/Otis-Lab-MUSC/labrynth/issues/95))
- Frontend: `triggerAutoExport` now has a uniform idempotency guard (`!result &&
  !exporting`) so duplicate END events or back-to-back program runs cannot fire
  two concurrent exports for the same session
  ([#95](https://github.com/Otis-Lab-MUSC/labrynth/issues/95))
- Frontend: a generation guard (`programStartTime` token) prevents a slow
  in-flight export for program 1 from clobbering program 2's clean `exportState`
  after a restart ([#95](https://github.com/Otis-Lab-MUSC/labrynth/issues/95))
- Frontend: `exportZip` API call now times out after 60 s (AbortController) so a
  hung export rejects cleanly and resets `exporting: false` rather than leaving
  the session permanently stuck
  ([#95](https://github.com/Otis-Lab-MUSC/labrynth/issues/95))
- Frontend: `ServerSuspendedOverlay` export button is now hidden while an export
  is already in-flight, preventing a second concurrent trigger
  ([#95](https://github.com/Otis-Lab-MUSC/labrynth/issues/95))

---

## [3.0.1-alpha.4] - 2026-06-26

_FR paradigm device config: active pump selection, contingency label accuracy, and CUE 2 onset-delay suppression._

### Fixed
- Frontend: `PumpControl` now sends `SET_ACTIVE_PUMP` (cmd 221) when arming or
  disarming pumps in operant paradigms, with mutual exclusion (arming one
  auto-disarms the other) and an `Active` badge on the pump currently in the
  reward chain ([#93](https://github.com/Otis-Lab-MUSC/labrynth/issues/93))
- Frontend: `ContingencySection` label `Trigger on:` renamed to `Lever filter:`
  and option buttons renamed to `Any lever / RH lever / LH lever` for
  device-type-agnostic accuracy ([#93](https://github.com/Otis-Lab-MUSC/labrynth/issues/93))
- Frontend: `ConfigurationPanel` now injects `SET_ACTIVE_PUMP` (cmd 221) after
  preset apply in both `applySessionPreset` and `applyDevicePreset` so the
  firmware reward chain tracks the correct pump regardless of which preset path
  is used ([#93](https://github.com/Otis-Lab-MUSC/labrynth/issues/93))
- Frontend: removed dead `delay: 387` from `secondaryCue` `PRESET_COMMAND_MAP`;
  firmware has no `CUE2_SET_ONSET_DELAY` handler and the input is now suppressed
  in the UI ([#93](https://github.com/Otis-Lab-MUSC/labrynth/issues/93))

---

## [3.0.1-alpha.3] - 2026-06-25

_Bug fixes: cue-control paradigm guards and contingency filter initialization._

### Fixed
- Frontend: cue frequency and duration fields in `CueControl` are now hidden for Pavlovian
  sessions — paradigm-level controls (CS+ freq 210, CS- freq 211, cue duration 213) are
  canonical in `PavlovianSettings`; device-level fields (371/381 freq, 372/382 dur) are
  suppressed via `showFreqDur = paradigm !== "pavlovian"` guard
  ([#90](https://github.com/Otis-Lab-MUSC/labrynth/issues/90))
- Frontend: `SessionStartModal` now unconditionally sends the lever-filter command
  (378 CUE1 / 388 CUE2) at every session start — previously only sent when
  `leverFilterActive()` returned true (rh or lh), leaving firmware with stale
  `DeviceType` from prior sessions; now explicitly sends 0=any, 1=rh, 2=lh to reset
  firmware state on each start
  ([#91](https://github.com/Otis-Lab-MUSC/labrynth/issues/91))

---

## [3.0.1-alpha.2] - 2026-06-25

_Re-release of v3.0.1-alpha.1 (CI builds failed on that tag due to misaligned version stamps). All three fixes below were present in alpha.1 code but were never delivered to users._

### Fixed
- Build: avrdude binary integrity is now verified (SHA-256) and zip extraction is guarded before the firmware uploader proceeds, preventing silent corruption on partial downloads ([#84](https://github.com/Otis-Lab-MUSC/labrynth/issues/84))
- Frontend: preset-apply no longer sends laser-phase (694/695) or lever-routing (378/388/478/488) commands unless the corresponding device is actually armed/configured in the current preset — gates now align with session-start sends ([#82](https://github.com/Otis-Lab-MUSC/labrynth/issues/82))
- Frontend: `lh_lever` mode excluded from the `LASER_MODE_CONTINGENT` (681) pre-send guard — selecting LH lever as the laser trigger previously sent both 681 and 685, where only 685 should fire; `LaserUiState.mode` union updated to include `"lh_lever"` ([#87](https://github.com/Otis-Lab-MUSC/labrynth/issues/87))

---

## [3.0.0-beta.11] - 2026-06-25

_Bugfix beta on top of the 3.0.0 line — session-start summary/send reconciliation.
Folds into a re-cut 3.0.0 stable after verification._

### Fixed
- Session start summary now lists every configured/armed device instead of silently
  dropping some — summary renderer made exhaustive against the hardware schema
  ([#78](https://github.com/Otis-Lab-MUSC/labrynth/issues/78))
- Session-start firmware commands (Pavlovian laser phase 694/695; cue/pump lever-routing
  378/388/478/488) are now gated on the same predicates the confirmation summary uses, so
  what is transmitted can no longer diverge from what the operator confirmed
  ([#80](https://github.com/Otis-Lab-MUSC/labrynth/issues/80))

---

## [3.0.0] - 2026-06-24

_Labrynth v3.0.0 stable — first stable release of the v3 line. See each beta section
below for the full incremental change history._

### Added
- Terminal CLI brought to full GUI feature parity, shipped as a standalone `LabrynthCLI`
  bundle — sessions, hardware, program presets, limits, data export, and a live monitor
  ([#31](https://github.com/Otis-Lab-MUSC/labrynth/issues/31))
- In-app updater: update banner and About modal; one-click download streams the
  platform-specific installer from GitHub releases, shows progress, and launches it
  ([#10](https://github.com/Otis-Lab-MUSC/labrynth/issues/10))
- Pre-start config review panel: backend `/api/validate/config` called before session
  start; structured warnings with severity badges surfaced in the Start Modal
- SLM (Spatial Light Modulator) promoted from plugin to first-class native hardware
  control alongside Cue, Pump, Lick Circuit, and Microscope

### Changed
- Firmware now ships inside the `reacher` pip dependency as package data — no git
  submodule; `reacher-firmware` repo archived
- Hardware Controls: per-device RH/LH/Any lever routing with onset-delay fields for
  Cue and Pump; Laser now exposes Contingent-on and onset-delay matching Cue/Pump
  ([#65](https://github.com/Otis-Lab-MUSC/labrynth/issues/65)–[#69](https://github.com/Otis-Lab-MUSC/labrynth/issues/69))
- Proxy-mode remote sessions no longer drop behavioral events — frontend syncs session
  state on WebSocket reconnect ([#15](https://github.com/Otis-Lab-MUSC/labrynth/issues/15))
- Rebranded umbrella project from "REACHER Suite" to "Phoxel Workbench" across
  documentation ([#57](https://github.com/Otis-Lab-MUSC/labrynth/issues/57))
- Bumped reacher backend pin to `reacher2p>=3.0.0` (stable), picking up stable backend
  + firmware; reflash devices after upgrading

### Fixed
- Infusion counter now recognises `PUMP_1` from operant firmware alongside legacy `PUMP`
  ([#45](https://github.com/Otis-Lab-MUSC/labrynth/issues/45))
- Pavlovian presets populate cue-duration and CS+/CS− frequency params; invalid pulse
  codes removed ([#70](https://github.com/Otis-Lab-MUSC/labrynth/issues/70))
- `portBoards` map populated on initial machine load; firmware board auto-detect works
  without a manual port refresh ([#47](https://github.com/Otis-Lab-MUSC/labrynth/issues/47))
- Armed cue/secondaryCue with frequency 0 blocked at pre-flight validation; proxy
  event loss fixed for remote sessions

---

## [3.0.0-beta.10] - 2026-06-19

### Changed
- CI: bumped all stock GitHub Actions to their Node 24 runtime majors (`checkout` v7, `setup-node` v6, `setup-python` v6, `upload-artifact` v7, `download-artifact` v8, `upload-pages-artifact` v5, `deploy-pages` v5), clearing the "Node.js 20 is deprecated" runner warnings. Build/CI tooling only — no change to the shipped application ([#63](https://github.com/Otis-Lab-MUSC/labrynth/issues/63)).

---

## [3.0.0-beta.9] - 2026-06-18

### Changed
- Bumped the reacher backend pin to `reacher2p>=3.0.0b7` (reacher v3.0.0-beta.7), picking up: the armed cue/secondaryCue frequency-0 pre-flight validation **error**, so a 0-Hz armed cue is now blocked before session start instead of surfacing a raw HTTP 400 ("frequency must be between 1 and 65535") mid-start ([reacher#25](https://github.com/Otis-Lab-MUSC/reacher/issues/25)); and the firmware CS+/CS− cue pulse handlers for codes `374`/`375`/`384`/`385` that beta.8 ([#70](https://github.com/Otis-Lab-MUSC/labrynth/issues/70)) had stubbed out pending firmware support ([reacher#24](https://github.com/Otis-Lab-MUSC/reacher/issues/24)). Reflash firmware after upgrading.

---

## [3.0.0-beta.8] - 2026-06-18

### Fixed
- Pavlovian Acquisition and Reversal presets now populate the cue-duration (`213`) and CS+/CS− frequency (`210`/`211`) Pavlovian params, so selecting a preset and pressing START is no longer blocked by "cue duration must be greater than 0"; the firmware-unrecognized pulse codes (`374`/`375`/`384`/`385`) that emitted "command not found" mid-session were removed ([#70](https://github.com/Otis-Lab-MUSC/labrynth/issues/70))

---

## [3.0.0-beta.7] - 2026-06-18

### Changed
- Hardware Controls: the laser now exposes the shared Any/RH/LH/Independent "Contingent on" menu and an onset-delay field, matching cue/pump ([#67](https://github.com/Otis-Lab-MUSC/labrynth/issues/67), [#69](https://github.com/Otis-Lab-MUSC/labrynth/issues/69))
- Firmware upload controls top-align so the "Auto-detected" caption no longer shifts the board/paradigm dropdowns and UPLOAD button ([#65](https://github.com/Otis-Lab-MUSC/labrynth/issues/65))

### Fixed
- Omission and Pavlovian no longer expose invalid press-contingent "Contingent on" options for output devices, nor render a dangling empty "Contingent on" header; a stale RH/LH lever filter is cleared when entering those paradigms ([#66](https://github.com/Otis-Lab-MUSC/labrynth/issues/66), [#68](https://github.com/Otis-Lab-MUSC/labrynth/issues/68))

---

## [3.0.0-beta.6] - 2026-06-17

### Added
- Terminal CLI brought to full GUI feature parity and shipped as a standalone `LabrynthCLI` bundle — sessions, hardware, program presets, limits, data export, and a live monitor; new `console=True` PyInstaller build via `build.py --cli` / `--cli-only` ([labrynth#31](https://github.com/Otis-Lab-MUSC/labrynth/issues/31))
- Multi-host validation checklist documentation ([labrynth#16](https://github.com/Otis-Lab-MUSC/labrynth/issues/16))

### Changed
- Pavlovian command list is now sourced dynamically from the reacher registry, so re-enabled params (counterbalance, consumption window, pulse config) surface automatically in the Pavlovian panel without a frontend change ([labrynth#59](https://github.com/Otis-Lab-MUSC/labrynth/issues/59))
- Refreshed the tutorial tour, in-app help, and demo copy to match the current UI ([labrynth#38](https://github.com/Otis-Lab-MUSC/labrynth/issues/38))
- Rebranded the umbrella project from "REACHER Suite" to "Phoxel Workbench" across documentation; app name, bundle id, and package are unchanged ([labrynth#57](https://github.com/Otis-Lab-MUSC/labrynth/issues/57))
- Bumped the reacher backend pin to `reacher2p>=3.0.0b5`, picking up the re-enabled Pavlovian command params

### Fixed
- Proxy-mode remote sessions no longer drop behavioral events — the frontend now syncs session state on WebSocket (re)connect, so a late-connecting proxy relay catches up to a running session instead of staying stuck at `idle` ([labrynth#15](https://github.com/Otis-Lab-MUSC/labrynth/issues/15))

---

## [3.0.0-beta.5] - 2026-06-16

### Fixed
- `portBoards` map is now populated on initial machine load so the firmware uploader's board auto-detect works without a manual port refresh ([labrynth#47](https://github.com/Otis-Lab-MUSC/labrynth/issues/47))

### Changed
- Hardware device display names standardized to title-case (`Cue 1`, `Pump 1`, `RH Lever`, etc.) across the event timeline legend, session-start modal, preset cards, and hardware controls ([labrynth#48](https://github.com/Otis-Lab-MUSC/labrynth/issues/48))
- Controller lifecycle events (`CONTROLLER START/END`) are now filtered from the event timeline display; they remain in session data for the backend auto-stop trigger ([labrynth#49](https://github.com/Otis-Lab-MUSC/labrynth/issues/49))
- Stats panel stat cards receive improved visual contrast, spacing, and shadow; session progress bar is slightly taller with smoother fill transition ([labrynth#50](https://github.com/Otis-Lab-MUSC/labrynth/issues/50))

---

## [3.0.0-beta.4] - 2026-06-15

### Fixed
- Infusion counter and primary-pump arm-state sync now recognise `PUMP_1` emitted by operant-paradigm firmware (FR/PR/VI/Omission) alongside legacy `PUMP`; real operant sessions silently skipped the counter increment while demo mode (which already used `PUMP_1`) worked correctly ([#45](https://github.com/Otis-Lab-MUSC/labrynth/issues/45))

---

## [3.0.0-alpha.1] - 2026-06-12

_First release of the **v3** line and the first cut under the new semver
prerelease policy. The v2 series shipped only as `-dev` tags; this alpha moves
Labrynth onto a `main`-based release flow with prerelease channels for testers.
Pre-stable, intended for lab/internal testing._

### Changed
- Version bumped to **3.0.0-alpha.1**; retired the `-dev` versioning scheme in favor of the `alpha → beta → rc → stable` ladder.
- Firmware is now sourced from the `reacher` pip dependency (which ships hex as package data) instead of the `reacher-firmware` git submodule. Bumped the `reacher` pin to `>=3.0.0a1` to ship the v3 backend + firmware.

### Removed
- The `firmware/` git submodule and its `.gitmodules` entry. Firmware source moved into the [reacher](https://github.com/otis-lab-musc/reacher) repo (`firmware/`), and the standalone `reacher-firmware` repo was archived.
- `build.py` firmware stage (`compile_firmware`/`fetch_firmware`, `--skip-firmware`/`--fetch-firmware` flags) — hex now comes from the installed reacher package via `resolve_reacher_hex_dir()`.
- `bump-version.py --check-firmware` and the CI `firmware-check` job — firmware version is pinned by the `reacher` dependency.

---

## [2.4.5-dev] - 2026-06-09

### Added
- Firmware upload board selector auto-fills from USB VID/PID detection when a port is selected in the COM Port dropdown; shows an "Auto-detected" hint beneath the selector; manual override available

### Fixed
- Device Setup panel heading was labelled "Session" — now correctly reads "Device Setup"
- Reward Pump toggle removed from Paradigm Settings; pump routing via command 221 was made obsolete by the per-output lever filter introduced in v2.4.1-dev

---

## [2.4.4-dev] - 2026-06-09

### Added
- Per-device onset delay for CUE and PUMP output devices: each device card exposes an onset delay field (ms from trigger to activation); sends firmware commands CUE_SET_ONSET_DELAY (377), PUMP_SET_ONSET_DELAY (477), and cue2/pump2 variants on UI change and at session start via `PRESET_COMMAND_MAP`

### Fixed
- Contingency lever filter (RH/LH) now re-applied at session start via `PRESET_COMMAND_MAP`; previously sent only in the pre-start "connected" state where the backend rejects serial commands
- Event Timeline lever display names standardised to "RH LEVER" / "LH LEVER" (was "Right Lever" / "Left Lever"); tooltip now calls `displayName()` instead of rendering raw firmware device key
- Press counter in `useSessionStore` now accepts both legacy (`RH_LEVER`/`LH_LEVER`) and v2.4.x (`LEVER_RH`/`LEVER_LH`) device name formats — fixes silent zero-count regression for live sessions
- Pin assignment field now shows tooltip hint ("Connect a device to reassign this pin") in pre-connection state so the feature is discoverable

### Changed
- Demo mode device names updated to v2.4.x format: `LEVER_RH`, `LEVER_LH`, `PUMP_1`, `CUE_1`, etc.

### Internal
- Board target changed to Arduino Mega 2560 (MEGA-only); `mock.ts` and `boards.py` default updated to `"mega"`; `hex/uno/` removed from firmware submodule
- Firmware submodule bumped to `5c63fa7` (reacher-firmware develop)

---

## [2.4.3-dev] - 2026-06-09

### Fixed
- Firmware: per-device output filter wiped on every `ReconfigureChain()` call — sketch-level shadow globals (`CUE_SOURCE_FILTER`, `PUMP_SOURCE_FILTER`, `PUMP2_SOURCE_FILTER`) now thread filter state through all chain rebuilds so a mid-session cue/pump duration change no longer silently clears the contingency lever assignment
- Firmware: LH lever presses not counted toward ratio threshold when an LH-contingent output filter was active — contingency lever now promoted to `ACTIVE` via `SetActiveLever(true)` at filter assignment time, allowing both levers to count simultaneously while routing outputs independently
- Firmware: lever routing filter rearchitected from trigger-level to action-level `sourceFilter` on the `Action` struct; `Scheduler` stores `_lastInputSource` in `OnInputEvent()` and filters at enqueue time in `FireChain()`, enabling per-device independent output routing that survives every reconfiguration event

### Internal
- Firmware submodule bumped to `35f6008` (reacher-firmware develop)

---

## [2.4.1-dev] - 2026-06-09

### Added
- Per-device lever routing in output device cards: each CUE and PUMP card independently exposes a compact **Any / RH / LH** toggle ("Trigger on") in its contingency section; selecting RH or LH sends the new firmware filter commands (378/388/478/488) alongside the appropriate `LEVER_SET_ACTIVE` pair (1081/1080, 1381/1380) for ratio counting; conflict indicator (⚠) shown when armed output devices have different non-"any" filters, since current firmware routes all filter commands to `Trigger[0]`
- `ContingencyConfig.leverFilter: "none" | "rh" | "lh"` — replaces the boolean `rhLever / lhLever / lickCircuit` fields with a single discriminated selector; `delay` field retained (UI-only, pending firmware command)
- `leverFilter` param wired into `PRESET_COMMAND_MAP` for all four output devices (command codes 378/388/478/488); both `ProgramPanel` preset-apply paths convert the string value to its firmware numeric before sending (0/1/2)
- `ContingencySection` "Trigger on" toggle hidden entirely when `paradigm === "pavlovian"` (Pavlovian has no lever-based reward routing)

### Changed
- `ContingencyConfig` simplified from `{ rhLever, lhLever, lickCircuit: boolean; delay }` to `{ leverFilter: "none" | "rh" | "lh"; delay }` — cascades through `types/index.ts`, store defaults, preset data, and component state
- `HardwareUiState.activeLever` field removed; per-device `leverFilter` on each output device replaces the global active-lever concept; `Omit` references in `presets/types.ts` and `presets/deviceMetadata.ts` updated accordingly
- Lick Circuit removed from the "Contingent on" section of output device cards; `LickCircuitControl` Arm/Disarm handlers no longer mirror state into output device contingency configs
- SA High/Mid/Low presets updated to new contingency format: `{ leverFilter: "rh", delay: 0 }` for `primaryCue` and `primaryPump`; `"none"` for inactive/optional output devices
- SA Extinction and Pavlovian Acquisition/Reversal presets updated to `{ leverFilter: "none", delay: 0 }` across all cue/pump entries
- Preset popup device labels updated to match current naming convention: "Primary Cue" → **CUE 1**, "Secondary Cue" → **CUE 2**, "Primary Pump" → **PUMP 1**, "Secondary Pump" → **PUMP 2** in all built-in preset device lists and `deviceMetadata.ts`
- Hardware Controls sections separated by horizontal dividers with 24 px clearance (`divide-y divide-theme-text/10`, `pt-6`) for visual breathing room between Input Devices / Output Devices / Two-Photon Devices groups

---

## [2.3.5-dev] - 2026-06-08

### Added
- `ContingencyConfig` type (`{ rhLever, lhLever, lickCircuit: boolean; delay: number }`) embedded in `CueUiState` and `PumpUiState`; `activeLever: "rh" | "lh" | null` added to `HardwareUiState` as global source of truth for which lever is firmware-active
- `ContingencySection` component: "Contingent on" multi-checkbox area (RH Lever, LH Lever, Lick Circuit) + onset delay field rendered under each CUE and PUMP output device card; lever checkboxes mirror across all four output devices to reflect firmware's global active-lever semantics; delay field is UI-stored pending firmware command support
- Laser `RH Only` mode button (command 684) with onset delay input (command 673, 0–60000 ms) in `LaserControl` for non-Pavlovian paradigms
- `rh_lever: 684` entry in `LASER_MODE_COMMANDS` map; `ProgramPanel` preset-apply paths exclude `rh_lever` from Pavlovian trial-paired preamble

### Changed
- Hardware Controls layout restructured into three labeled sections: **Input Devices** (RH Lever → LH Lever → Lick Circuit), **Output Devices** (CUE 1 → CUE 2 → PUMP 1 → PUMP 2 → Laser), **Two-Photon Devices** (Microscope + SLM); numeric device ordering corrected (CUE 1 now left of CUE 2, PUMP 1 left of PUMP 2)
- Lever cards no longer show Active/Inactive toggle buttons; active/inactive lever state is now set by checking the RH Lever or LH Lever checkbox on any output device's Contingent-on section
- `LickCircuitControl` Arm/Disarm now mirrors `lickCircuit.armed` state into all four output device contingency configs for bidirectional sync
- `SA Extinction` preset: Primary Cue and Primary Pump demoted from `required: true` to `required: false` in the device list; only levers are required for extinction
- SA High/Mid/Low presets: `primaryCue` and `primaryPump` hardware defaults now include `contingency: { rhLever: true, ... }` reflecting canonical SA contingency (RH lever drives outputs)
- Pavlovian presets: cue and pump hardware entries include null contingency defaults (`rhLever: false, lhLever: false`)
- `useSessionRecovery` hardcoded `hardwareUi` object replaced with `defaultHardwareUiState()` call

---

## [2.3.4-dev] - 2026-06-03

### Changed
- Hardware grid split into "Behavior Devices" and "Two-Photon Imaging" sections; Microscope and SLM moved under a labeled subsection for visual differentiation from operant behavior devices
- SLM advisory ("Microscope not armed") removed from `SLMControl` — no other device has an equivalent cross-device warning
- SLM added to all built-in presets (SA High/Mid/Low/Extinction, Pavlovian Acquisition/Reversal) as an optional disarmed device at default pin 11

---

## [2.3.3-dev] - 2026-06-03

### Changed
- SLM promoted from plugin system to first-class native hardware control: `SLMControl` component added to Configuration hardware grid alongside Lick Circuit and Microscope; firmware config sync wired via `DEVICE_TO_UI_KEY`; `PRESET_COMMAND_MAP` updated with SLM arm/disarm codes (1101/1100)
- Plugin infrastructure removed: `PluginManager`, `PluginCard`, `usePluginStore`, plugin manifest (`slm-timestamps.json`), and plugin registry deleted — SLM was the sole plugin

---

## [2.3.1-dev] - 2026-06-02

### Added
- SLM (Spatial Light Modulator) plugin system: manifest-based `PluginManifest` type, bundled `PLUGIN_REGISTRY`, `usePluginStore` Zustand store (localStorage-persisted) with install/uninstall actions
- `PluginManager` and `PluginCard` components in Hardware panel for installing optional device plugins
- SLM plugin manifest (`slm-timestamps.json`): arm/disarm/pin commands (1100/1101/1176), PCINT0 pin constraint (pins 8–13), magenta visualization color
- `EventTimeline` SLM swimlane (magenta `#ff00ff` dark / purple `#9333ea` light) with instantaneous-tick rendering via existing behavioral-event path
- `SlmUiState` type (`{ armed: boolean; pin: number }`) added to `HardwareUiState`; `slmData: number[]` added to `Session`
- `getSlmEvents(sessionId)` API client method calling `GET /api/data/{id}/slm`
- SLM component in `pinMeta.ts` (code 1176, default pin 11, PCINT0 group, no PWM requirement); `validPinsFor()` respects `COMPONENT_REQUIRES_PCINT`

---

## [2.2.19-dev] - 2026-06-02

### Fixed
- Update version detection: switch from `/releases/latest` (returns most recently *published* release, not highest semantic version) to `/releases?per_page=10` and reduce by semantic version; fixes false-negative update checks when CI releases are published out of order
- Installer download: `httpx` streaming call now follows redirects (`follow_redirects=True`) — GitHub release asset URLs return a 302 to the CDN; without this the download failed immediately with `302: Failed to download asset` (requires reacher develop)

---

## [2.2.18-dev] - 2026-06-02

### Fixed
- Linux installer download: backend asset suffix patterns corrected to match CI-produced filenames (`_amd64.deb`, `-linux-x64.tar.gz`, `-linux-x64.AppImage`); previous patterns never matched any release asset, causing "No download link available for this platform" on all Linux installs (requires reacher develop)

---

## [2.2.18-test] - 2026-06-02

### Changed
- Smoke-test release to verify in-app updater end-to-end (no functional changes)

---

## [2.2.17-dev] - 2026-06-02

### Added
- In-app installer download and launch: update banner and About modal now offer a "Download" button that streams the platform-specific installer (`.exe` / `.dmg` / `.deb` / `.AppImage`) from GitHub releases, shows download progress as a percentage bar, then launches the installer via the OS and triggers a graceful backend shutdown
- New backend endpoints: `GET /api/update/info`, `POST /api/update/download`, `GET /api/update/status`, `POST /api/update/launch` (added to `reacher` develop)
- `startDownload` / `launchInstaller` actions added to `useUpdateStore`; download state machine drives `UpdateBanner` through idle → downloading → ready → launching → error states

---

## [2.2.15-dev] - 2026-06-02

### Added
- In-app version update notifications: dismissible `UpdateBanner` and `AboutModal` with Labrynth + backend version info, linking to GitHub release notes (closes #10)
- `useUpdateStore` Zustand singleton for update-check polling (4-hour interval, app-lifecycle scoped)

### Fixed
- Version source: update check now compares Labrynth's own `__APP_VERSION__` against the latest GitHub release, not the reacher backend version
- Infinite re-render regression caused by missing `useShallow` in `useUpdateCheck` selector (Zustand v5 `useSyncExternalStore` pattern)

---

## [2.2.14-dev] - 2026-06-01

### Changed
- Config review panel annotation updated to reflect rule-based validation — UI label, comments, and inline annotations that previously referenced "AI" or "Ollama" have been corrected (requires reacher develop)

---

## [2.2.13-dev] - 2026-06-01

### Added
- Config review panel in Session Start Modal: calls the backend `/api/validate/config` endpoint before `start_program()` and surfaces structured warnings with severity badges; researcher can dismiss or acknowledge and proceed
- `ValidationWarningPanel` component for displaying config validation warnings inline inside the modal

### Fixed
- Session Start Modal shows a "config validator unavailable" indicator when the validation endpoint cannot be reached, distinguishing a clean result from a skipped check

---

## [2.2.9-dev] - 2026-05-29

### Added
- Elapsed time display (start time + running elapsed clock) anchored below the animated mouse indicator in the Session monitor header

### Changed
- Connect/Disconnect merged into a single toggle button in the COM Port card (was two separate buttons)
- Session name field promoted to first item in the Active Session card
- "Manage Devices" collapse now uses ChevronDown/Right icons, consistent with Hardware Controls
- Hardware renamed to numerical convention: CUE 1/CUE 2, PUMP 1/PUMP 2 (was Primary/Secondary)
- Session confirmation modal limits and name are now read-only; configure limits in Session Configuration before starting
- Paradigm flow diagram minimum bar width reduced for more accurate proportions; hover tooltips show exact event duration in ms
- Firmware upload progress replaced with `Loader2` spinner + cycling stage text

### Removed
- ELAPSED and TOTAL ELAPSED removed from stats grid; timing now shown in monitor header under the mouse indicator

---

## [2.2.0-dev] - 2026-05-27

### Added
- Watchdog: graceful server suspend with configurable idle timeout (5 min) and shutdown timeout (60 min)
- Idle timer overlay showing countdown to suspend/shutdown; displayed over UI when idle
- Contextual help hints throughout UI panels (Configuration, Hardware, Program); inline placeholders replace `HintIcon` component
- `GET /browse` endpoint with native folder picker dialog (zenity on Linux, tkinter fallback)

### Changed
- Data panel collapsed by default; session data auto-exports on session end
- Sidebar widened; button styles standardized; export alert anchored near controls

### Fixed
- Watchdog no longer triggers shutdown before serial communication is established; idle timeout corrected to 5 min / 60 min
- `isRemoteSession` null guard ordering corrected to satisfy strict-null check
- Browser double-download suppressed for local sessions; destination placeholder text corrected
- PyInstaller bundle now includes `pyserial` hidden imports so packaged app detects serial ports on first launch
- Lever commands skipped for Pavlovian paradigm sessions (no active levers)
- Firmware submodule staleness gate added to CI release workflow

---

## [2.1.0] - 2026-04-07

### Added
- Per-session Arduino pin override UI for all hardware controls (cue, pump, lick, laser, microscope, levers)
- Pump selection toggle in paradigm settings for dual-pump setups
- Save-as-preset to persist researcher hardware and program configurations; edit and delete actions on custom preset cards
- Real-time session progress bars in Monitor view
- Split, Restart, and Play (Resume) controls for session segmentation in Monitor
- Pavlovian trial counter split into CS+ and CS− in Monitor stats
- `--incognito` flag for private browser launch
- macOS x64 builds, Linux AppImage, and version gate in CI distribution pipeline
- Windows `.exe` installer (Inno Setup), macOS `.dmg`, Linux `.deb` + `.tar.gz` built on `v*.*.*` tags
- Monitor tab icon animated while session is running

### Changed
- Program and Hardware pages merged into unified Configuration page; tutorial and web demo realigned
- Distribution artifacts rebranded from REACHER to Labrynth
- `/usr/local/bin` symlink renamed from `reacher` to `labrynth`

### Fixed
- Laser Pavlovian phase command codes corrected (codes were swapped)
- Laser frontend defaults aligned to firmware; phase restored on session recovery
- Trial-Paired laser defaults to CS_BOTH; frequency quantization tooltip added
- Lever stats hidden in Monitor when no levers are armed
- Stop confirmation replaced `window.confirm` with dialog component
- Real package version shown in footer and welcome splash (was hardcoded)
- Auto-restore of paired machines lost from `localStorage`
- avrdude binary detection: auto-downloads when shim or missing; Chocolatey shim resolved to real binary path
- Host-offline state surfaced in UI; proxy event loss resolved for remote sessions
- Monitor stats spacing tightened; elapsed time resets on segment split
- Preset commands sent at session start time; SA Mid, SA Low, SA Extinction presets include optional devices
- Export archive suffix stripped in `sanitizeFilename`
- LH lever rendered in left column, RH lever in right column in hardware grid
- Start Session and Save Preset buttons repositioned in Configuration panel

---

## [2.0.0] - 2026-03-27

_Changelog tracking started at this version. Earlier history not recorded._

### Added
- Initial Labrynth release as application shell for the REACHER ecosystem
- React 19 + TypeScript frontend with Vite and Tailwind CSS; five named themes (`reacher`, `terminal`, `neural`, `midnight`, `ember`)
- Terminal CLI (`cli/`) using prompt_toolkit: MENU, INPUT, SELECT, and MONITOR modes with live WebSocket feed
- PyInstaller build pipeline (`build.py`) with 5-stage orchestration (validate → firmware → frontend → verify → bundle)
- Multi-machine support: local and remote REACHER hosts with proxy mode; mDNS discovery via `useMachineStore`
- Five self-administration presets (SA High, SA Mid, SA Low, SA Extinction, Pavlovian)
- Web demo mode with mock API client for static hosting
- CI/CD pipeline: installer builds on `v*.*.*` tags; demo site deploy workflow
- `useSingleTab` hook enforces single-tab usage (other tabs see a blocked screen)
