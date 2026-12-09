import { useEffect, useRef } from "react";
import { log } from "../logging";
import { useShallow } from "zustand/react/shallow";
import { ReacherWebSocket } from "../api/websocket";
import { useSessionStore } from "../store/useSessionStore";
import { useMachineStore } from "../store/useMachineStore";
import { useTutorialStore } from "../store/useTutorialStore";
import { useLogStore } from "../store/useLogStore";
import { useAppStore } from "../store/useAppStore";
import { getClientForSession } from "../api/sessionClient";
import { auxStateFromEvent } from "../lib/auxEvents";
import { laserEchoPatch } from "../lib/laserMode";
import { cardSyncKey, useCardSyncStore } from "../store/useCardSyncStore";

/** The board lost the shock settings (reflash, reconnect): its upload buttons must ask again. */
const forgetAuxUploads = (sessionId: string) => useCardSyncStore.getState().forget(`${cardSyncKey(sessionId, "aux")}:`);
import type { LogLevel } from "../store/useLogStore";
import type { WSMessage, BehaviorEvent, FirmwareConfig, SessionState, HardwareUiState } from "../types";
import type { ConfigDevice } from "../generated/deviceNames";

function normalizeLevel(level: string): LogLevel {
  if (level === "warn" || level === "warning") return "warn";
  if (level === "error") return "error";
  return "info";
}

/** Map firmware config device names to hardwareUi keys for arm-state sync. */
const DEVICE_TO_UI_KEY: Partial<Record<ConfigDevice, keyof HardwareUiState>> = {
  CUE: "primaryCue",
  CUE2: "secondaryCue",
  PUMP: "primaryPump",
  PUMP2: "secondaryPump",
  LASER: "laser",
  LICK: "lickCircuit",
  MICROSCOPE: "microscope",
  LEVER_RH: "rhLever",
  LEVER_LH: "lhLever",
  SLM: "slm",
  AUX: "aux",
};

export async function triggerAutoExport(sessionId: string) {
  const sess = useSessionStore.getState().sessions.get(sessionId);
  if (!sess || !sess.behaviorData.length) return;
  if (sess.exportState?.result || sess.exportState?.exporting) return;
  const client = getClientForSession(sessionId);
  if (!client) return;

  const { setExportState } = useSessionStore.getState();
  const { pushLog } = useLogStore.getState();
  // Capture the current program's start time so that if a new program starts mid-export,
  // the resolved Promise can't clobber the new program's clean exportState.
  const startedAt = sess.programStartTime;
  setExportState(sessionId, { exporting: true, result: null, error: null });
  try {
    const micro = sess.hardwareUi.microscope;
    const result = await client.exportZip(sessionId, {
      session_name: sess.name || undefined,
      notes: sess.notes || undefined,
      infusion_count: sess.infusionCount,
      press_count: sess.pressCount,
      trial_count: sess.trialCount,
      program_start_time: sess.programStartTime,
      ...(micro.armed && micro.frameRate != null && { microscope_frame_rate: micro.frameRate }),
      ...(micro.armed && micro.frameAveraging != null && { microscope_frame_averaging: micro.frameAveraging }),
    });
    if (result?.file_path && client.isRemote) {
      try { await client.downloadExportZip(sessionId, result.file_path); } catch { /* log already surfaces remote errors */ }
    }
    if (useSessionStore.getState().sessions.get(sessionId)?.programStartTime !== startedAt) {
      pushLog("warn", "Export completed but session was reset mid-export — result discarded", sessionId);
      return;
    }
    setExportState(sessionId, { exporting: false, result: result?.file_path ?? null });
    pushLog("info", `Session data saved: ${result?.file_path}`, sessionId);
  } catch (e) {
    if (useSessionStore.getState().sessions.get(sessionId)?.programStartTime !== startedAt) return;
    setExportState(sessionId, {
      exporting: false,
      error: e instanceof DOMException && e.name === "AbortError"
        ? "Auto-export timed out after 60 s — retry manually"
        : e instanceof Error ? e.message : "Auto-export failed",
    });
  }
}

/** Min gap between event-triggered resyncs, so a phantom-event stream can't storm the backend. */
const EVENT_RESYNC_MIN_INTERVAL_MS = 2000;
const resyncInFlight = new Set<string>();
const lastResyncStart = new Map<string, number>();
/** Ids whose in-flight resync may have returned a pre-start snapshot while a START arrived. */
const resyncRerun = new Set<string>();

// `force` (CONTROLLER/START) bypasses the throttle: a lost session_state means
// START is the only signal the run began, and dropping it would strand the UI
// at "connected" until some later event clears the window.
function resyncOnEvent(sessionId: string, force = false) {
  if (resyncInFlight.has(sessionId)) {
    if (force) resyncRerun.add(sessionId);
    return;
  }
  const now = Date.now();
  if (!force && now - (lastResyncStart.get(sessionId) ?? 0) < EVENT_RESYNC_MIN_INTERVAL_MS) return;
  resyncInFlight.add(sessionId);
  lastResyncStart.set(sessionId, now);
  void recoverMissedEvents(sessionId).finally(() => {
    resyncInFlight.delete(sessionId);
    if (resyncRerun.delete(sessionId)) resyncOnEvent(sessionId, true);
  });
}

function handleMessage(msg: WSMessage) {
  const { updateState, pushEvent, pushFrame, setFirmwareInfo, pushHardwareSetting, setUploadProgress, updateHardwareUi } =
    useSessionStore.getState();
  const { pushLog } = useLogStore.getState();

  switch (msg.type) {
    case "event": {
      const eventData = msg.data as BehaviorEvent;
      // In proxy mode the session can read a pre-running state here
      // because the Pi's earlier transitions were broadcast before the WS relay
      // connected and were lost. Events are emitted pre-run too (lick circuit,
      // lever presses), so an event proves nothing about the run: ask the
      // backend instead of inferring "running". If it really is running, the
      // resync syncs state and backfills this event from behavior_data.
      const curState = useSessionStore.getState().sessions.get(msg.session_id)?.state;
      if (
        curState === "idle" ||
        curState === "uploading" ||
        curState === "connected"
      ) {
        resyncOnEvent(msg.session_id, eventData.device === "CONTROLLER" && eventData.event === "START");
      }
      pushEvent(msg.session_id, eventData);
      if (eventData.device === "CONTROLLER" && eventData.event === "END") {
        updateState(msg.session_id, "stopped");
        triggerAutoExport(msg.session_id);
      }
      break;
    }
    case "frame":
      pushFrame(msg.session_id, (msg.data as { timestamp: number }).timestamp);
      break;
    case "config": {
      const configData = msg.data as FirmwareConfig;
      const raw = configData as Record<string, unknown>;
      // CONTROLLER scopes two unrelated records. Only SendIdentification's carries
      // identity (sketch/version/baud_rate, the fields FirmwareConfig models); the
      // rest are param changes — firmware logParamChange, the session-start
      // paradigm/timeout dump, and the backend's optimistic echo of cmd 201 — and
      // routing those here replaced firmwareInfo wholesale, blanking the identity
      // until the next *IDN?.
      if (raw.device === "CONTROLLER" && (typeof raw.sketch === "string" || typeof raw.version === "string")) {
        setFirmwareInfo(msg.session_id, configData);
        updateHardwareUi(msg.session_id, (prev) => ({
          aux: auxStateFromEvent(prev.aux, { kind: "config", data: raw }),
        }));
        forgetAuxUploads(msg.session_id);
      } else {
        pushHardwareSetting(msg.session_id, configData);

        // Timeout and timeout mode are scheduler-wide in firmware, so a record for either lever
        // (fw ack) or the controller (backend echo / START dump) moves both lever cards together.
        if (raw.device === "LEVER_RH" || raw.device === "LEVER_LH" || raw.device === "CONTROLLER") {
          const shared: { timeout?: number; timeoutMode?: number } = {};
          if (typeof raw.timeout === "number") shared.timeout = raw.timeout;
          if (typeof raw.timeout_mode === "number") shared.timeoutMode = raw.timeout_mode;
          if (Object.keys(shared).length > 0) {
            updateHardwareUi(msg.session_id, (prev) => ({
              rhLever: { ...prev.rhLever, ...shared },
              lhLever: { ...prev.lhLever, ...shared },
            }));
          }
        }

        // Sync arm state (and available params) from firmware config into hardwareUi
        const uiKey = DEVICE_TO_UI_KEY[raw.device as ConfigDevice];
        if (uiKey) {
          updateHardwareUi(msg.session_id, (prev) => {
            const current = (prev as unknown as Record<string, Record<string, unknown>>)[uiKey];
            if (!current) return {};
            const patch: Record<string, unknown> = {};
            if (typeof raw.armed === "boolean") patch.armed = raw.armed;
            if (typeof raw.frequency === "number") patch.frequency = raw.frequency;
            if (typeof raw.duration === "number") patch.duration = raw.duration;
            if (typeof raw.reinforced === "boolean") patch.reinforced = raw.reinforced;
            if (typeof raw.timeout === "number") patch.timeout = raw.timeout;
            if (raw.device === "LASER") {
              // The board answers in uppercase and the backend's own rows in lowercase; map both,
              // never copy, or an Independent pick flips the card back to Trial-Paired.
              const echo = laserEchoPatch(raw as unknown as Record<string, unknown>, prev.laser ?? {});
              Object.assign(patch, echo.patch);
              if (echo.unknown.length > 0) {
                log("ws.laser_echo_unknown", { unknown: echo.unknown }, "warn",
                    { msg: "Laser config word not understood; card left as is", src: "hooks/useSessionWebSockets", sessionId: msg.session_id });
              }
            } else if (typeof raw.mode === "string") patch.mode = raw.mode;
            if (typeof raw.pin === "number") patch.pin = raw.pin;
            if (raw.device === "AUX") {
              // Firmware snake_case -> UI camelCase; AUX mode is numeric (0/1), unlike the laser's string mode.
              if (raw.mode === 0 || raw.mode === 1) patch.mode = raw.mode;
              if (typeof raw.onset_delay === "number") patch.onsetDelay = raw.onset_delay;
              if (typeof raw.probability === "number") patch.probability = raw.probability;
              if (typeof raw.block_k === "number") patch.blockK = raw.block_k;
              if (typeof raw.block_n === "number") patch.blockN = raw.block_n;
              // raw.seed is the *effective* seed; syncing it would turn "auto" (0) into a pinned seed.
              if (typeof raw.test_fire === "boolean") patch.testFire = raw.test_fire;
            }
            if (raw.device === "AUX") {
              const guarded = auxStateFromEvent(prev.aux, { kind: "config", data: raw });
              return { aux: { ...prev.aux, ...patch, armed: guarded.armed, configSent: guarded.configSent, armPending: guarded.armPending } } as Partial<typeof prev>;
            }
            return { [uiKey]: { ...current, ...patch } } as Partial<typeof prev>;
          });
        }
      }
      break;
    }
    case "log": {
      const { level, message } = msg.data as { level: string; message: string };
      pushLog(normalizeLevel(level), message, msg.session_id);
      break;
    }
    case "error": {
      const { desc, device } = msg.data as { desc: string; device: string };
      pushLog("error", `[${device}] ${desc}`, msg.session_id);
      if (device === "AUX") {
        updateHardwareUi(msg.session_id, (prev) => ({
          aux: auxStateFromEvent(prev.aux, { kind: "error", data: msg.data as unknown as Record<string, unknown> }),
        }));
      }
      break;
    }
    case "upload_progress": {
      const { percent, stage } = msg.data as { percent: number; stage: string };
      setUploadProgress(msg.session_id, percent, stage);
      pushLog("info", `Upload: ${stage} (${percent}%)`, msg.session_id);
      break;
    }
    case "session_state": {
      const { state } = msg.data as { state: SessionState };
      updateState(msg.session_id, state);
      pushLog("info", `Session ${state}`, msg.session_id);
      break;
    }
    // Handle serial disconnect event
    case "disconnect": {
      const { reason, reconnecting } = msg.data as { reason: string; reconnecting?: boolean };
      updateState(msg.session_id, "disconnected");
      updateHardwareUi(msg.session_id, (prev) => ({ aux: auxStateFromEvent(prev.aux, { kind: "disconnect" }) }));
      forgetAuxUploads(msg.session_id);
      pushLog(
        "error",
        reconnecting ? `Serial disconnected: ${reason} (reconnecting...)` : `Serial disconnected: ${reason}`,
        msg.session_id,
      );
      break;
    }
    // The server restores the pre-drop state and broadcasts session_state itself, so no local state change here.
    case "reconnected": {
      const { attempt } = msg.data as { attempt: number };
      updateHardwareUi(msg.session_id, (prev) => ({ aux: auxStateFromEvent(prev.aux, { kind: "reconnected" }) }));
      forgetAuxUploads(msg.session_id);
      pushLog("info", `Serial reconnected (attempt ${attempt})`, msg.session_id);
      break;
    }
    case "warning": {
      const { message, reason, thread, log_type } = msg.data as {
        message?: string; reason?: string; thread?: string; log_type?: string;
      };
      let text = "Kernel warning";
      if (typeof message === "string") {
        text = message;
      } else if (reason) {
        const detail = thread ? ` (thread: ${thread})` : log_type ? ` (log_type: ${log_type})` : "";
        text = `Kernel warning: ${reason}${detail}`;
      }
      pushLog("warn", text, msg.session_id);
      break;
    }
    // Handle export_failed event from backend
    case "export_failed": {
      const { reason } = msg.data as { reason: string };
      pushLog("error", `Auto-export failed: ${reason}`, msg.session_id);
      break;
    }
    // Handle kernel_error event from backend
    case "kernel_error": {
      const { reason } = msg.data as { reason: string };
      pushLog("error", `Kernel error: ${reason}`, msg.session_id);
      break;
    }
    case "infusion_count": {
      const { counted, by_pump } = msg.data as { counted: number; by_pump: Record<string, number> };
      useSessionStore.getState().setServerInfusionCount(msg.session_id, counted, by_pump);
      break;
    }
    case "split": {
      const { segment_number } = msg.data as { segment_number: number };
      useSessionStore.getState().handleSplit(msg.session_id, segment_number);
      pushLog("info", `Segment split — now on segment ${segment_number + 1}`, msg.session_id);
      break;
    }
    case "restart": {
      useSessionStore.getState().handleRestart(msg.session_id);
      pushLog("info", "Program restarted", msg.session_id);
      break;
    }
    case "server_suspended": {
      const { hard_kill_in } = msg.data as { reason: string; hard_kill_in: number };
      const sessState = useSessionStore.getState().sessions.get(msg.session_id)?.state;
      if (sessState !== "running" && sessState !== "paused") {
        useAppStore.getState().setServerSuspended(true, hard_kill_in);
      } else {
        const sess = useSessionStore.getState().sessions.get(msg.session_id);
        if (sess?.behaviorData.length && !sess.exportState?.result && !sess.exportState?.exporting) {
          triggerAutoExport(msg.session_id);
        }
      }
      pushLog("warn", `Server suspended (idle watchdog). Hard kill in ~${Math.round(hard_kill_in / 60)} min.`, msg.session_id);
      break;
    }
    case "server_resumed": {
      useAppStore.getState().setServerSuspended(false);
      break;
    }
    case "session_orphaned": {
      const { hard_kill_in } = msg.data as { reason: string; hard_kill_in: number };
      pushLog("warn", `Session orphaned — server had no connected clients during active session. Hard kill in ~${Math.round(hard_kill_in / 60)} min.`, msg.session_id);
      const sess = useSessionStore.getState().sessions.get(msg.session_id);
      if (sess?.behaviorData.length && !sess.exportState?.result && !sess.exportState?.exporting) {
        triggerAutoExport(msg.session_id);
      }
      break;
    }
    // Log unhandled message types so future protocol changes are visible
    default:
      log("ws.unhandled_message", { type: (msg as { type: string }).type }, "warn",
          { msg: "Unhandled WebSocket message type", src: "hooks/useSessionWebSockets", sessionId: msg.session_id });
      break;
  }
}

async function recoverMissedEvents(sessionId: string) {
  const { sessions, replaceEvents } = useSessionStore.getState();
  let sess = sessions.get(sessionId);
  if (!sess) return;

  const client = useMachineStore.getState().getClient(sess.machineId);
  if (!client) return;

  // Pull the authoritative session state from the backend on every
  // (re)connect. In proxy mode the WS relay connects after the Pi has already
  // emitted its idle->connected->running transitions, so the local session can
  // be stranded at "idle" — which the early-return below would treat as "nothing
  // to recover", permanently dropping events. Syncing first un-stalls it. (Belt
  // and suspenders with reacher's snapshot-on-connect; also covers backends without that snapshot.)
  try {
    const stateAtRequest = sess.state;
    const remote = await client.getSession(sessionId);
    // Re-read after the await: the session may be gone, or a live session_state
    // may have already moved it, which makes this reply stale.
    const cur = useSessionStore.getState().sessions.get(sessionId);
    if (!cur) return;
    sess = cur;
    const remoteState = (remote as { state?: SessionState }).state;
    if (remoteState && remoteState !== sess.state && sess.state === stateAtRequest) {
      log("ws.state_sync", { from: sess.state, to: remoteState }, "debug",
          { src: "hooks/useSessionWebSockets", sessionId });
      useSessionStore.getState().updateState(sessionId, remoteState);
      sess = useSessionStore.getState().sessions.get(sessionId) ?? sess;
    }
  } catch (err) {
    log("ws.state_sync_failed", { error: err }, "warn",
        { msg: "Failed to sync session state on reconnect", src: "hooks/useSessionWebSockets", sessionId });
  }

  if (sess.state === "idle" || sess.state === "stopped") return;

  try {
    const stateAtRequest = sess.state;
    const { data, total } = await client.getBehavior(sessionId);
    const cur = useSessionStore.getState().sessions.get(sessionId);
    // A state change during the await means live events own the buffer now
    // (a START wipes it); replacing it with this older snapshot would drop them.
    if (!cur || cur.state !== stateAtRequest) return;
    if (total > cur.behaviorData.length) {
      replaceEvents(sessionId, data as unknown as BehaviorEvent[]);
      useLogStore.getState().pushLog(
        "info",
        `Recovered ${total - cur.behaviorData.length} missed events after reconnect`,
        sessionId,
      );
    }
  } catch (err) {
    log("ws.recover_failed", { error: err }, "warn",
        { msg: "Failed to recover missed events", src: "hooks/useSessionWebSockets", sessionId });
  }
}

export function useSessionWebSockets() {
  const { sessionOrder, sessions } = useSessionStore(
    useShallow((s: { sessionOrder: string[]; sessions: Map<string, { draft?: boolean; machineId?: string }> }) => ({
      sessionOrder: s.sessionOrder,
      sessions: s.sessions,
    }))
  );
  const connectionsRef = useRef<Map<string, ReacherWebSocket>>(new Map());
  /** Session IDs for which an async WS token fetch is in-flight. */
  const pendingRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    const current = connectionsRef.current;
    const demoMode = useTutorialStore.getState().demoMode;
    const realIds = sessionOrder.filter((id: string) => !sessions.get(id)?.draft && !(demoMode && id.startsWith("demo-")));
    const activeIds = new Set(realIds);

    // Close connections for removed or draft sessions
    for (const [id, ws] of current) {
      if (!activeIds.has(id)) {
        ws.close();
        current.delete(id);
        pendingRef.current.delete(id);
        // A recreated same-id session must not inherit the old throttle window.
        lastResyncStart.delete(id);
      }
    }

    // Open connections for new real sessions
    for (const id of realIds) {
      if (current.has(id) || pendingRef.current.has(id)) continue;

      const sess = sessions.get(id);
      const machineClient = sess?.machineId
        ? useMachineStore.getState().getClient(sess.machineId)
        : null;

      if (machineClient?.deviceId) {
        // Proxy client: WS token requires an async fetch from the local server
        pendingRef.current.add(id);
        const machineId = sess!.machineId!;
        const onGiveUp = () => {
          // Mark remote machine offline when WS exhausts reconnect attempts.
          // Buffered event data is preserved: the Pi writes event_log.jsonl regardless of
          // WS state, and the frontend React session state is not cleared on disconnect.
          useMachineStore.getState().setMachineOnline(machineId, false);
          useSessionStore.getState().updateState(id, "disconnected");
          useLogStore.getState().pushLog("error", "Remote host offline — session data preserved", id);
        };
        machineClient.getWsTokenAsync().then((wsInfo) => {
          pendingRef.current.delete(id);
          if (connectionsRef.current.has(id)) return; // already opened by a concurrent update
          if (wsInfo) {
            connectionsRef.current.set(
              id,
              new ReacherWebSocket(id, handleMessage, wsInfo.wsUrl, wsInfo.token, () => recoverMissedEvents(id), onGiveUp),
            );
          }
        });
      } else {
        // Local machine or direct-key remote with synchronous token
        const localOnGiveUp = () => {
          const sessState = useSessionStore.getState().sessions.get(id)?.state;
          if (sessState !== "running" && sessState !== "paused") {
            useAppStore.getState().setServerSuspended(true);
          } else {
            const sess = useSessionStore.getState().sessions.get(id);
            if (sess?.behaviorData.length && !sess.exportState?.result && !sess.exportState?.exporting) {
              triggerAutoExport(id);
            }
          }
          useSessionStore.getState().updateState(id, "disconnected");
          useLogStore.getState().pushLog("warn", "Server unreachable — session timed out", id);
        };
        current.set(id, new ReacherWebSocket(
          id,
          handleMessage,
          machineClient?.wsBaseUrl,
          machineClient?.getWsToken(),
          () => recoverMissedEvents(id),
          localOnGiveUp,
        ));
      }
    }
  }, [sessionOrder, sessions]);

  // Cleanup all on unmount
  useEffect(() => {
    return () => {
      for (const ws of connectionsRef.current.values()) {
        ws.close();
      }
      connectionsRef.current.clear();
    };
  }, []);
}
