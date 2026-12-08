import { useState, useEffect, useCallback } from "react";
import { createPortal } from "react-dom";
import { useSessionStore } from "../../store/useSessionStore";
import { useLogStore } from "../../store/useLogStore";
import { useNavigationStore } from "../../store/useNavigationStore";
import { getClientForSession } from "../../api/sessionClient";
import { PRESET_COMMAND_MAP, LASER_MODE_COMMANDS, canDispatchParam, isSharedLeverParam, isOperantParadigm, activeLeverOf, leverSchedulerCommands, rewardPump2, filterContradictions } from "../program/devicePresets";
import { ParadigmFlowDiagram } from "./ParadigmFlowDiagram";
import { useRewardPump } from "../../hooks/useRewardPump";
import { ValidationWarningPanel } from "./ValidationWarningPanel";
import { DEVICE_LABELS, auxParts, formatDeviceParams } from "./hardwareSummary";
import { pavLaserCommands } from "../../lib/laserMode";
import { SHOCK_LABEL, auxStatusText, isShockVisible } from "../../lib/auxOutput";
import { useFirmwareCommands } from "../../hooks/useFirmwareCommands";
import { Zap } from "lucide-react";
import type { ValidationResult } from "../../api/client";
import type { Session } from "../../types";

// Shared with PavlovianSettings: labels, groups, ranges and the pre-send check.
import { PAV_FIELDS, groupOfCode, pavLabel, pavOwnsDeviceParam, pavStartCommands, pavStartProblems } from "../../lib/pavParams";
import { isParadigm } from "../../lib/paradigm";
import { getDevicesNeedingSettings } from "../../lib/hardwareReadiness";
import { describeMissingFields } from "../../lib/cardSet";
import { LIMIT_DEFAULTS, buildLimitPayload, getMissingLimitFields } from "../../lib/limits";

export function SessionStartModal() {
  const startModalOpen = useSessionStore((s) => s.startModalOpen);
  const setStartModalOpen = useSessionStore((s) => s.setStartModalOpen);
  const activeSessionId = useSessionStore((s) => s.activeSessionId);
  const session = useSessionStore((s) =>
    s.activeSessionId ? s.sessions.get(s.activeSessionId) : null
  );
  const setSessionName = useSessionStore((s) => s.setSessionName);
  const setLimitSettings = useSessionStore((s) => s.setLimitSettings);

  const hostPump = useRewardPump(startModalOpen ? activeSessionId : null);
  const { hasAux } = useFirmwareCommands(activeSessionId);

  const [starting, setStarting] = useState(false);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null);
  const [validationAcknowledged, setValidationAcknowledged] = useState(false);
  const [validatorUnavailable, setValidatorUnavailable] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Inline-editable limit fields
  const [limitType, setLimitType] = useState("");
  const [timeLimit, setTimeLimit] = useState(LIMIT_DEFAULTS.timeLimit);
  const [infusionLimit, setInfusionLimit] = useState(LIMIT_DEFAULTS.infusionLimit);
  const [delay, setDelay] = useState(LIMIT_DEFAULTS.delay);
  const [countedPumps, setCountedPumps] = useState<string[] | null>(null);
  const [name, setName] = useState("");

  const paradigm = session?.paradigm?.toLowerCase();
  const isPavlovian = paradigm === "pavlovian";
  // Press-contingent (operant, non-omission) gates lever-routing display, mirroring
  // ContingencySection's `showLevers` so the summary matches where it's configurable.
  const pressContingent = !isPavlovian && paradigm !== "omission";

  // Sync local state when modal opens or session changes
  useEffect(() => {
    if (!startModalOpen || !session) return;
    setLimitType(session.limitSettings?.limitType ?? (isPavlovian ? "Trials" : "Time"));
    setTimeLimit(session.limitSettings?.timeLimit ?? LIMIT_DEFAULTS.timeLimit);
    setInfusionLimit(session.limitSettings?.infusionLimit ?? LIMIT_DEFAULTS.infusionLimit);
    setDelay(session.limitSettings?.delay ?? LIMIT_DEFAULTS.delay);
    setCountedPumps(session.limitSettings?.countedPumps ?? null);
    // Auto-generate name if empty
    const autoName = session.name || `${(session.paradigm ?? "Session").toUpperCase()} ${session.port}`;
    setName(autoName);
    // Reset validation state on each modal open
    setValidationResult(null);
    setValidationAcknowledged(false);
    setValidatorUnavailable(false);
    setStartError(null);
  }, [startModalOpen, session?.id]);

  // `acknowledged` comes in as an argument: the warning panel's Proceed calls this in the same tick
  // it sets validationAcknowledged, so the state would still read false and re-run validation.
  const handleStart = useCallback(async (acknowledged = false) => {
    if (!activeSessionId || !session) return;
    if (getDevicesNeedingSettings(session.hardwareUi, { isPavlovian }).length > 0) return;
    if (getMissingLimitFields({ limitType, timeLimit, infusionLimit, delay }).length > 0) return;
    // Every Pavlovian value is checked before the first send: the backend refuses an out-of-range
    // command, and the ones already sent would leave the board half set up.
    if (isPavlovian && pavProblemsFor(session).length > 0) return;
    // A laser mode with no command must stop Start before any command goes out.
    const pavLaserPlan = isPavlovian ? pavLaserCommands(session.hardwareUi.laser) : { codes: [] as number[] };
    if (pavLaserPlan.error) {
      useLogStore.getState().pushLog("error", pavLaserPlan.error);
      useLogStore.getState().setOpen(true);
      return;
    }

    // Config validation — non-blocking; falls through on error
    if (!validationAcknowledged && !acknowledged) {
      setValidating(true);
      try {
        const result = await getClientForSession(activeSessionId)?.validateConfig({
          paradigm: session.paradigm ?? undefined,
          paradigmSettings: session.paradigmSettings ?? undefined,
          hardwareUi: session.hardwareUi as unknown as Record<string, unknown>,
          pavlovianParams: session.pavlovianParams ?? undefined,
          limitSettings: { limitType, timeLimit, infusionLimit, delay },
        });
        setValidating(false);
        if (result && result.warnings.length > 0) {
          setValidationResult(result);
          return;
        }
      } catch {
        setValidating(false);
        setValidatorUnavailable(true);
        // Validator unavailable — proceed without validation
      }
    }

    setStarting(true);
    try {
      // Start always sends the saved limits: a type or counted-pumps choice is saved without being
      // sent, and the backend's limits do not survive a server restart.
      const limitPayload = buildLimitPayload({ limitType, timeLimit, infusionLimit, delay, countedPumps });
      if (!limitPayload) throw new Error("The limits are incomplete");
      await getClientForSession(activeSessionId)?.setLimit(activeSessionId, limitPayload);
      setLimitSettings(activeSessionId, { limitType, timeLimit, infusionLimit, delay, countedPumps });

      // Persist name
      if (name !== session.name) {
        setSessionName(activeSessionId, name);
      }

      // Send Pavlovian params before starting
      if (session.paradigm === "pavlovian" && session.pavlovianParams) {
        for (const [code, value] of pavStartCommands(session.pavlovianParams)) {
          await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, code, value);
        }
      }

      // Send paradigm settings to ensure they reach the firmware even if
      // applySessionPreset's command block was skipped (e.g. state-sync delay
      // on remote sessions).  Mirrors the codes used in ConfigurationPanel.tsx.
      if (session.paradigmSettings && paradigm !== "pavlovian") {
        const client = getClientForSession(activeSessionId);
        if (isParadigm(paradigm, "fr", "pr")) {
          await client?.sendCommand(activeSessionId, 201, session.paradigmSettings.ratio);
        }
        if (isParadigm(paradigm, "pr")) {
          await client?.sendCommand(activeSessionId, 205, session.paradigmSettings.step);
        }
        if (isParadigm(paradigm, "vi")) {
          await client?.sendCommand(activeSessionId, 204, session.paradigmSettings.interval);
        }
        if (isParadigm(paradigm, "omission")) {
          await client?.sendCommand(activeSessionId, 203, session.paradigmSettings.interval);
        }
      }

      // Send hardware state to firmware — only for armed devices.
      // Unarmed devices are left at firmware defaults (already disarmed).
      const hw = session.hardwareUi;
      for (const [deviceKey, deviceState] of Object.entries(hw)) {
        const mapping = PRESET_COMMAND_MAP[deviceKey];
        if (!mapping || deviceKey === "testMode") continue;
        const state = deviceState as { armed?: boolean; [k: string]: unknown };
        if (!state.armed) continue;
        if ((deviceKey === "rhLever" || deviceKey === "lhLever") && isPavlovian) continue;

        await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, mapping.arm);
        // Send device params (frequency, duration, timeout, timeout mode). The
        // scheduler-wide ratio is not among them — it goes out as 201 above.
        if (mapping.params) {
          for (const [paramKey, code] of Object.entries(mapping.params)) {
            // A command the backend does not declare for this paradigm 400s, and that
            // throw aborts this try before startProgram() — see PARAM_PARADIGMS.
            if (!canDispatchParam(paramKey, paradigm)) continue;
            if (pavOwnsDeviceParam(deviceKey, paramKey, paradigm)) continue;
            // Scheduler-wide in firmware: sent once after this loop, not per lever.
            if (isSharedLeverParam(deviceKey, paramKey)) continue;
            if (state[paramKey] !== undefined && state[paramKey] !== null) {
              await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, code, state[paramKey] as number);
            }
          }
          // leverFilter and delay are nested at state.contingency.* — flat lookup above skips them.
          const contingency = (state as { contingency?: { leverFilter?: "none" | "rh" | "lh"; delay?: number } }).contingency;
          // Always send filter (including 0=any) so firmware is explicitly reset at each session start,
          // preventing stale RH/LH filters from a prior session from persisting.
          if (pressContingent && contingency?.leverFilter !== undefined && mapping.params.leverFilter !== undefined) {
            const numVal = contingency.leverFilter === "rh" ? 1 : contingency.leverFilter === "lh" ? 2 : 0;
            await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, mapping.params.leverFilter, numVal);
          }
          if (contingency?.delay && contingency.delay > 0 && mapping.params.delay !== undefined) {
            await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, mapping.params.delay, contingency.delay);
          }
        }
      }

      // Send laser mode + Pavlovian-specific commands
      const laserState = hw.laser;
      if (isPavlovian) {
        // Pavlovian: `mode` (+ `phase`) is authoritative — its UI never touches `contingency`.
        // The plan was checked before anything was sent (pavLaserPlan above).
        for (const code of pavLaserPlan.codes) {
          await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, code);
        }
      } else if (laserState?.contingency) {
        // Operant: `contingency` is authoritative routing — `mode` is Pavlovian-only and can be
        // stale here, so it must NOT drive this dispatch (mirrors hardwareSummary.ts's laserParts).
        const contingencyCommand = {
          any: LASER_MODE_COMMANDS.contingent,
          rh: LASER_MODE_COMMANDS.rh_lever,
          lh: LASER_MODE_COMMANDS.lh_lever,
          independent: LASER_MODE_COMMANDS.independent,
        }[laserState.contingency];
        await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, contingencyCommand);
      }

      // After every per-device command, so they win over the lever-filter commands that only
      // ever set reinforced and over the other lever's stale timeout.
      if (isOperantParadigm(paradigm)) {
        for (const [code, value] of leverSchedulerCommands(paradigm, activeLeverOf(session.paradigmSettings), hw)) {
          await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, code, value);
        }
        // Always resolved from what is armed now, so a stale persisted/replayed target never survives a Start.
        await getClientForSession(activeSessionId)?.sendCommand(activeSessionId, 221, rewardPump2(hw) ? 1 : 0);
      }

      await getClientForSession(activeSessionId)?.startProgram(activeSessionId);
      useNavigationStore.getState().setActivePanel("monitor");
      setStartModalOpen(false);
    } catch (e) {
      const message = e instanceof Error ? e.message : "Failed to start program";
      setStartError(message);
      useLogStore.getState().pushLog("error", message);
    } finally {
      setStarting(false);
    }
  }, [activeSessionId, session, isPavlovian, limitType, timeLimit, infusionLimit, delay, name, validationAcknowledged, setValidatorUnavailable]);

  if (!startModalOpen || !session) return null;

  const hw = session.hardwareUi;
  const devices = Object.entries(hw)
    .filter(([key]) => key !== "testMode")
    .filter(([key]) => key !== "aux")
    .filter(([key]) => !isPavlovian || (key !== "rhLever" && key !== "lhLever")) as [string, { armed: boolean; [k: string]: unknown }][];
  const pavNoCuesArmed = isPavlovian && !hw.primaryCue.armed && !hw.secondaryCue.armed;
  const devicesNeedingSettings = getDevicesNeedingSettings(hw, { isPavlovian });
  const missingLimits = getMissingLimitFields({ limitType, timeLimit, infusionLimit, delay });
  const pavProblems = isPavlovian ? pavProblemsFor(session) : [];
  const isBlockedByMissingSettings = devicesNeedingSettings.length > 0 || missingLimits.length > 0 || pavProblems.length > 0;

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60">
      <div className="bg-panel border border-theme-border rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] overflow-y-auto m-4">
        <div className="p-6 space-y-5">
          <h2 className="text-xl font-semibold text-theme-text">Review Session Configuration</h2>
          {pavNoCuesArmed && (
            <p className="text-sm text-amber-400">No cues armed: the session will end immediately.</p>
          )}
          {isBlockedByMissingSettings && (
            <div className="rounded border border-red-500/60 bg-red-500/10 p-3 text-sm" role="alert">
              <p className="font-medium text-red-400">Some settings are missing. Fix these before starting:</p>
              <ul className="mt-1 list-disc pl-5 text-red-300">
                {devicesNeedingSettings.map(({ device, fields, isUnsynced }) => (
                  <li key={device}>
                    {device}: {isUnsynced ? "Upload every setting on the card to arm it on the board." : describeMissingFields(fields)}
                  </li>
                ))}
                {missingLimits.length > 0 && <li>Limits: {describeMissingFields(missingLimits)}</li>}
                {pavProblems.map((p) => <li key={p}>Pavlovian: {p}</li>)}
              </ul>
            </div>
          )}

          {/* Session Info */}
          <section>
            <h3 className="text-sm font-medium text-theme-text/60 uppercase tracking-wide mb-2">Session</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <span className="text-theme-text/60">Port:</span>
              <span className="font-mono">{session.port}</span>
              <span className="text-theme-text/60">Paradigm:</span>
              <span className="font-mono">{session.paradigm?.toUpperCase() ?? "—"}</span>
              <span className="text-theme-text/60">Board:</span>
              <span className="font-mono">{session.board?.toUpperCase() ?? "—"}</span>
            </div>
            {isOperantParadigm(paradigm) && (() => {
              const active = activeLeverOf(session.paradigmSettings);
              if (session.hardwareUi[active === "lh" ? "lhLever" : "rhLever"].armed) return null;
              const L = active.toUpperCase();
              return (
                <p className="mt-2 text-xs text-amber-400">
                  Reinforced lever ({L}) is not armed: no press can be rewarded.
                </p>
              );
            })()}
            {isOperantParadigm(paradigm) && (() => {
              const clash = filterContradictions(session.hardwareUi, activeLeverOf(session.paradigmSettings));
              if (clash.devices.length === 0) return null;
              const L = clash.lever.toUpperCase();
              return (
                <p className="mt-2 text-xs text-amber-400">
                  Reinforced lever is {L === "LH" ? "RH" : "LH"}, but {clash.devices.join(", ")} only fire{clash.devices.length === 1 ? "s" : ""} on {L} presses
                  — {L} stays reinforced via that filter.
                </p>
              );
            })()}
            {isOperantParadigm(paradigm) && (() => {
              const sending = rewardPump2(session.hardwareUi) ? "PUMP2" : "PUMP";
              const label = (p: string) => (p === "PUMP2" ? "Pump 2" : "Pump 1");
              return (
                <div className="flex items-center gap-2 mt-2 text-sm">
                  <span className="text-theme-text/60">Reward pump:</span>
                  <span className="font-mono">{label(sending)}</span>
                  {hostPump && hostPump !== sending && (
                    <span className="text-amber-400 text-xs">
                      (host currently targets {label(hostPump)} — corrected at start)
                    </span>
                  )}
                </div>
              );
            })()}
            <div className="flex items-center gap-2 mt-2">
              <span className="text-sm text-theme-text/60">Name:</span>
              <span className="flex-1 font-mono text-theme-text">{name || <span className="text-theme-text/40">—</span>}</span>
            </div>
          </section>

          {/* Program Settings (read-only) */}
          <section>
            <h3 className="text-sm font-medium text-theme-text/60 uppercase tracking-wide mb-2">Program Settings</h3>
            {!isPavlovian && session.paradigmSettings ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {isParadigm(paradigm, "fr", "pr") && (
                  <>
                    <span className="text-theme-text/60">Ratio:</span>
                    <span className="font-mono">{session.paradigmSettings.ratio}</span>
                  </>
                )}
                {isParadigm(paradigm, "pr") && (
                  <>
                    <span className="text-theme-text/60">PR Step:</span>
                    <span className="font-mono">{session.paradigmSettings.step}</span>
                  </>
                )}
                {isParadigm(paradigm, "vi", "omission") && (
                  <>
                    <span className="text-theme-text/60">Interval:</span>
                    <span className="font-mono">{session.paradigmSettings.interval} ms</span>
                  </>
                )}
              </div>
            ) : isPavlovian && session.pavlovianParams ? (
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {pavStartCommands(session.pavlovianParams).map(([code, value]) => (
                  <span key={code} className="contents">
                    <span className="text-theme-text/60">{pavSummaryLabel(code, session.pavlovianParams?.[212] === 1)}:</span>
                    <span className="font-mono">{value}</span>
                  </span>
                ))}
              </div>
            ) : (
              <p className="text-sm text-theme-text/60">Using defaults</p>
            )}
          </section>

          {/* Paradigm Flow */}
          {paradigm && (
            <section>
              <h3 className="text-sm font-medium text-theme-text/60 uppercase tracking-wide mb-2">
                Paradigm Flow
              </h3>
              <div className="border border-theme-border rounded p-3 bg-accent/5">
                <ParadigmFlowDiagram
                  paradigm={paradigm}
                  hardwareUi={session.hardwareUi}
                  paradigmSettings={session.paradigmSettings}
                  pavlovianParams={session.pavlovianParams}
                />
              </div>
            </section>
          )}

          {/* Limits (read-only) */}
          <section>
            <h3 className="text-sm font-medium text-theme-text/60 uppercase tracking-wide mb-2">Limits</h3>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
              <span className="text-theme-text/60">Type:</span>
              <span className="font-mono text-theme-text">{limitType || "—"}</span>
              {!isPavlovian && (limitType === "Time" || limitType === "Both") && (
                <>
                  <span className="text-theme-text/60">Time Limit:</span>
                  <span className="font-mono text-theme-text">{timeLimit}s</span>
                </>
              )}
              {(limitType === "Infusion" || limitType === "Both" || limitType === "Trials") && (
                <>
                  <span className="text-theme-text/60">{limitType === "Trials" ? "Trial Limit:" : "Infusion Limit:"}</span>
                  <span className="font-mono text-theme-text">{infusionLimit}</span>
                  {limitType !== "Trials" && (
                    <>
                      <span className="text-theme-text/60">Counts Toward Limit:</span>
                      <span className="font-mono text-theme-text">
                        {countedPumps === null ? "Auto (reward pump)" : countedPumps.length > 1 ? "Pump 1 + Pump 2" : countedPumps[0] === "PUMP_2" ? "Pump 2" : "Pump 1"}
                      </span>
                    </>
                  )}
                  <span className="text-theme-text/60">Stop Delay:</span>
                  <span className="font-mono text-theme-text">{delay}s</span>
                </>
              )}
            </div>
          </section>

          {/* Hardware Summary (read-only) */}
          <section>
            <h3 className="text-sm font-medium text-theme-text/60 uppercase tracking-wide mb-2">Hardware</h3>
            {isShockVisible(hasAux, hw.aux.armed) && (
              <div className="border-2 border-[#ff2d2d] bg-[#ff2d2d]/10 rounded p-3 mb-3">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-[#ff2d2d]" />
                  <span className="text-sm font-semibold text-theme-text">{SHOCK_LABEL}</span>
                </div>
                <p className={`text-lg font-bold ${hw.aux.armed ? "text-[#ff2d2d]" : "text-theme-text/60"}`}>
                  {auxStatusText(hw.aux.armed)}
                </p>
                <p className="font-mono text-xs text-theme-text/60">{auxParts(hw.aux).join("  ")}</p>
              </div>
            )}
            <div className="border border-theme-border rounded overflow-hidden">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-accent/5 text-theme-text/60">
                    <th className="text-left px-3 py-1.5 font-medium">Device</th>
                    <th className="text-left px-3 py-1.5 font-medium">Status</th>
                    <th className="text-left px-3 py-1.5 font-medium">Settings</th>
                  </tr>
                </thead>
                <tbody>
                  {devices.map(([key, state]) => (
                    <tr key={key} className="border-t border-theme-border/50">
                      <td className="px-3 py-1.5 text-theme-text">{DEVICE_LABELS[key] ?? key}</td>
                      <td className="px-3 py-1.5">
                        {state.armed ? (
                          <span className="text-green-500 font-mono text-xs">Armed</span>
                        ) : (
                          <span className="text-theme-text/30 font-mono text-xs">—</span>
                        )}
                      </td>
                      <td className="px-3 py-1.5 font-mono text-xs text-theme-text/60">
                        {state.armed ? formatDeviceParams(key, state as Record<string, unknown>, { isPav: isPavlovian, pressContingent, timeoutModeApplies: canDispatchParam("timeoutMode", paradigm), timeoutApplies: !isParadigm(paradigm, "vi") }) : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          {/* AI Validation Warnings */}
          {validationResult && validationResult.warnings.length > 0 && (
            <ValidationWarningPanel
              warnings={validationResult.warnings}
              suggestions={validationResult.suggestions}
              onDismiss={() => setValidationResult(null)}
              onProceed={() => {
                setValidationAcknowledged(true);
                setValidationResult(null);
                handleStart(true);
              }}
            />
          )}

          {startError && (
            <div className="rounded border border-red-500/60 bg-red-500/10 p-3 text-sm text-red-300" role="alert">
              The session did not start: {startError}
            </div>
          )}

          {/* Actions */}
          <div className="flex justify-end gap-3 pt-2">
            {validatorUnavailable && (
              <span className="self-center text-xs font-mono text-theme-text/30">
                config validator unavailable
              </span>
            )}
            <button
              onClick={() => setStartModalOpen(false)}
              className="rounded border border-theme-border px-4 py-2 text-theme-text font-mono hover:bg-accent/10"
            >
              Back to Settings
            </button>
            <button
              onClick={() => handleStart()}
              disabled={starting || validating || session.state === "running" || isBlockedByMissingSettings}
              title={isBlockedByMissingSettings ? "Some settings are missing" : undefined}
              className="rounded bg-green-600 px-6 py-2 text-white font-mono hover:bg-green-700 disabled:opacity-50"
            >
              {validating
                ? "Checking…"
                : starting
                  ? "Starting…"
                  : "Start Session"}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
}

/** Pavlovian problems for the codes this board offers (every known code before the list arrives). */
function pavProblemsFor(session: Session): string[] {
  const known = Object.keys(PAV_FIELDS).map(Number);
  const fw = session.firmwareCommands?.map((c) => c.code);
  const offered = fw ? known.filter((c) => fw.includes(c)) : known;
  const hw = session.hardwareUi;
  return pavStartProblems(session.pavlovianParams ?? {}, { cue1: hw.primaryCue.armed, cue2: hw.secondaryCue.armed }, offered);
}

/** "CS+: Trials" for a trial-type setting; shared timing keeps its plain label. */
function pavSummaryLabel(code: number, counterbalance: boolean): string {
  const g = groupOfCode(code, counterbalance);
  return g === "shared" ? pavLabel(code) : `${g === "cs_plus" ? "CS+" : "CS-"}: ${pavLabel(code)}`;
}
