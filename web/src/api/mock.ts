import type { BoardInfo, BoardType, Session } from "../types";
import { useSessionStore } from "../store/useSessionStore";
import { isParadigm } from "../lib/paradigm";
import { hasShockFirmware } from "../lib/auxOutput";
import { randomUUID } from "../lib/uuid";

let simulatorTimer: ReturnType<typeof setTimeout> | null = null;
let frameInterval: ReturnType<typeof setInterval> | null = null;
let simulatedSessionId: string | null = null;
let eventTimestamp = 0;

function randomBetween(min: number, max: number) {
  return Math.floor(Math.random() * (max - min + 1)) + min;
}

type SimEvent = { device: string; event: string; duration: number };

function buildEventPool(session: Session): Array<{ weight: number; entry: SimEvent }> {
  const hw = session.hardwareUi;
  const paradigm = session.paradigm ?? "fr";
  const isPavlovianOrOmission = paradigm === "pavlovian" || paradigm === "omission";

  const leverEvents: string[] = isPavlovianOrOmission
    ? ["ACTIVE_PRESS", "INACTIVE_PRESS"]
    : ["ACTIVE_PRESS", "TIMEOUT_PRESS", "INACTIVE_PRESS"];
  const leverWeights: number[] = isPavlovianOrOmission ? [0.7, 0.3] : [0.6, 0.25, 0.15];

  const pool: Array<{ weight: number; entry: SimEvent }> = [];

  if (hw.rhLever.armed) {
    leverEvents.forEach((ev, i) => {
      pool.push({ weight: leverWeights[i] * (paradigm === "pavlovian" ? 0.3 : 0.5), entry: { device: "LEVER_RH", event: ev, duration: randomBetween(50, 200) } });
    });
  }
  if (hw.lhLever.armed) {
    leverEvents.forEach((ev, i) => {
      pool.push({ weight: leverWeights[i] * 0.2, entry: { device: "LEVER_LH", event: ev, duration: randomBetween(50, 200) } });
    });
  }
  if (hw.primaryPump.armed || hw.secondaryPump.armed) {
    const pumpDevice = hw.primaryPump.armed ? "PUMP_1" : "PUMP_2";
    pool.push({ weight: 0.2, entry: { device: pumpDevice, event: "INFUSION", duration: 3000 } });
  }
  if (hw.primaryCue.armed || hw.secondaryCue.armed) {
    const cueDevice = hw.primaryCue.armed ? "CUE_1" : "CUE_2";
    const cueWeight = paradigm === "pavlovian" ? 0.35 : 0.15;
    pool.push({ weight: cueWeight, entry: { device: cueDevice, event: "TONE_ON", duration: 1000 } });
  }
  if (hw.lickCircuit.armed) {
    pool.push({ weight: 0.1, entry: { device: "LICK", event: "LICK", duration: 50 } });
  }

  // Fallback to generic pool if nothing is armed
  if (pool.length === 0) {
    return [
      { weight: 0.35, entry: { device: "LEVER_RH", event: "ACTIVE_PRESS", duration: randomBetween(50, 200) } },
      { weight: 0.15, entry: { device: "LEVER_RH", event: "TIMEOUT_PRESS", duration: randomBetween(50, 200) } },
      { weight: 0.1, entry: { device: "LEVER_LH", event: "INACTIVE_PRESS", duration: randomBetween(50, 200) } },
      { weight: 0.2, entry: { device: "PUMP_1", event: "INFUSION", duration: 3000 } },
      { weight: 0.15, entry: { device: "CUE_1", event: "TONE_ON", duration: 1000 } },
      { weight: 0.05, entry: { device: "LICK", event: "LICK", duration: 50 } },
    ];
  }

  return pool;
}

function pushSimulatedEvent() {
  if (!simulatedSessionId) return;
  const store = useSessionStore.getState();
  const session = store.sessions.get(simulatedSessionId);
  if (!session || session.state !== "running") return;

  eventTimestamp += randomBetween(100, 500);

  const pool = buildEventPool(session);
  const totalWeight = pool.reduce((sum, p) => sum + p.weight, 0);
  let r = Math.random() * totalWeight;
  let chosen = pool[0].entry;
  for (const p of pool) {
    r -= p.weight;
    if (r <= 0) { chosen = p.entry; break; }
  }

  store.pushEvent(simulatedSessionId, {
    device: chosen.device,
    event: chosen.event,
    start_timestamp: eventTimestamp,
    end_timestamp: eventTimestamp + chosen.duration,
  });
}

function scheduleNextEvent() {
  simulatorTimer = setTimeout(() => {
    pushSimulatedEvent();
    if (simulatedSessionId) scheduleNextEvent();
  }, randomBetween(3000, 8000));
}

function startSimulator(sessionId: string) {
  stopSimulator();
  simulatedSessionId = sessionId;
  eventTimestamp = 0;
  scheduleNextEvent();
  frameInterval = setInterval(() => {
    if (simulatedSessionId) {
      useSessionStore.getState().pushFrame(simulatedSessionId, Date.now());
    }
  }, 33); // ~30fps
}

function stopSimulator() {
  if (simulatorTimer) {
    clearTimeout(simulatorTimer);
    simulatorTimer = null;
  }
  if (frameInterval) {
    clearInterval(frameInterval);
    frameInterval = null;
  }
  simulatedSessionId = null;
}

// --- Mock API functions ---

export const listSessions = async () => ({ sessions: [] });

export const createSession = async (_port: string, _paradigm?: string) => ({
  session_id: `demo-${randomUUID().slice(0, 8)}`,
});

export const getSession = async (_id: string) => ({});

export const destroySession = async (_id: string) => {};

export const resetSession = async (_id: string) => {};

export const listPorts = async () => ({ ports: ["DEMO-PORT"], portBoards: { "DEMO-PORT": "mega" } as Record<string, string | null> });

export const connectSerial = async (id: string) => {
  const session = useSessionStore.getState().sessions.get(id);
  return {
    status: "ok",
    port: "DEMO-PORT",
    detected_paradigm: session?.paradigm ?? "fr",
    detected_board: session?.board ?? "mega",
  };
};

export const disconnectSerial = async (_id: string) => {};

export const listBoards = async () => ({
  boards: [
    { id: "mega", name: "Arduino Mega" },
  ] as BoardInfo[],
});

export const listParadigms = async (board?: string) => ({
  paradigms:
    board?.toLowerCase() === "uno"
      ? ["fr_lite", "pr_lite", "vi_lite", "omission_lite"]
      : ["fr", "pr", "vi", "omission", "pavlovian"],
});

export const uploadFirmware = async (id: string, paradigm: string, board: string = "mega") => {
  useSessionStore.getState().setParadigm(id, paradigm);
  useSessionStore.getState().setBoard(id, board as BoardType);
  return {
    status: "ok",
    paradigm,
    board,
    firmware_info: {
      sketch: paradigm,
      version: "3.0.1-rc.2",
      baud_rate: 115200,
      desc: `Demo ${paradigm.toUpperCase()} firmware`,
    },
  };
};

export const sendCommand = async (_id: string, _code: number, _value?: number) => ({
  status: "ok",
});

// Minimal Pavlovian command set mirroring reacher's registry, so demo mode can
// render the dynamically-sourced Pavlovian panel (real backend returns these via
// get_commands_for_paradigm). Only the settable scalar/pulse params are needed.
const PAVLOVIAN_MOCK_COMMANDS = [
  { code: 206, name: "PAV_CS_PLUS_PROB", description: "CS+ probability (0-100)", payload_key: "probability", payload_type: "int" },
  { code: 207, name: "PAV_CS_MINUS_PROB", description: "CS- probability (0-100)", payload_key: "probability", payload_type: "int" },
  { code: 208, name: "PAV_CS_PLUS_COUNT", description: "Number of CS+ trials", payload_key: "count", payload_type: "int" },
  { code: 209, name: "PAV_CS_MINUS_COUNT", description: "Number of CS- trials", payload_key: "count", payload_type: "int" },
  { code: 212, name: "PAV_COUNTERBALANCE", description: "Enable/disable counterbalancing", payload_key: "enabled", payload_type: "bool" },
  { code: 214, name: "PAV_TRACE_INTERVAL", description: "Trace interval between CS and US (ms)", payload_key: "interval", payload_type: "int" },
  { code: 215, name: "PAV_CONSUMPTION", description: "Consumption window duration (ms)", payload_key: "duration", payload_type: "int" },
  { code: 216, name: "PAV_ITI_MEAN", description: "Mean inter-trial interval (ms)", payload_key: "iti_mean", payload_type: "int" },
  { code: 217, name: "PAV_ITI_MIN", description: "Minimum inter-trial interval (ms)", payload_key: "iti_min", payload_type: "int" },
  { code: 218, name: "PAV_ITI_MAX", description: "Maximum inter-trial interval (ms)", payload_key: "iti_max", payload_type: "int" },
  { code: 219, name: "PAV_PULSE_CONFIG", description: "Pulse configuration for Pavlovian paradigm", payload_key: "config", payload_type: "int" },
  { code: 374, name: "CUE_SET_PULSE_ON", description: "CS+ pulse on (ms)", payload_key: "pulse_on", payload_type: "int" },
  { code: 375, name: "CUE_SET_PULSE_OFF", description: "CS+ pulse off (ms)", payload_key: "pulse_off", payload_type: "int" },
  { code: 384, name: "CUE2_SET_PULSE_ON", description: "CS- pulse on (ms)", payload_key: "pulse_on", payload_type: "int" },
  { code: 385, name: "CUE2_SET_PULSE_OFF", description: "CS- pulse off (ms)", payload_key: "pulse_off", payload_type: "int" },
];

// Two-photon commands, which the backend withholds from "_lite" paradigms. The
// UI gates its Two-Photon section on the presence of 901, so the mock has to
// carry these or that section never renders in mock-backed dev.
const TWO_PHOTON_MOCK_COMMANDS = [
  { code: 900, name: "MICROSCOPE_DISARM", description: "Disarm microscope", payload_key: null, payload_type: null },
  { code: 901, name: "MICROSCOPE_ARM", description: "Arm microscope", payload_key: null, payload_type: null },
  { code: 903, name: "MICROSCOPE_TEST", description: "Fire a test trigger", payload_key: null, payload_type: null },
  { code: 1100, name: "SLM_DISARM", description: "Disarm SLM", payload_key: null, payload_type: null },
  { code: 1101, name: "SLM_ARM", description: "Arm SLM", payload_key: null, payload_type: null },
];

// Lever timeout (fr/pr/vi/omission) and timeout mode (fr/pr/vi), as declared in reacher's registry.
const LEVER_TIMEOUT_MOCK_COMMANDS = [
  { code: 1074, name: "LEVER_RH_SET_TIMEOUT", description: "Post-reward lever timeout (ms)", payload_key: "timeout", payload_type: "int" },
  { code: 1374, name: "LEVER_LH_SET_TIMEOUT", description: "Post-reward lever timeout (ms)", payload_key: "timeout", payload_type: "int" },
];
const TIMEOUT_MODE_MOCK_COMMANDS = [
  { code: 1077, name: "LEVER_RH_SET_TIMEOUT_MODE", description: "0=every active press, 1=reward press only", payload_key: "timeout_mode", payload_type: "int" },
  { code: 1377, name: "LEVER_LH_SET_TIMEOUT_MODE", description: "0=every active press, 1=reward press only", payload_key: "timeout_mode", payload_type: "int" },
];

// TTL shock output — Mega "fr", "vi" and "pr" only (not lite, not Omission, not Pavlovian). The UI gates the AUX card on 1401.
const AUX_MOCK_COMMANDS = [
  { code: 1400, name: "AUX_DISARM", description: "Disarm Shock Output", payload_key: null, payload_type: null },
  { code: 1401, name: "AUX_ARM", description: "Arm Shock Output", payload_key: null, payload_type: null },
  { code: 1403, name: "AUX_TEST", description: "Deliver one test pulse now", payload_key: null, payload_type: null },
  { code: 1472, name: "AUX_SET_DURATION", description: "Pulse duration (ms, 1-5000)", payload_key: "duration", payload_type: "int" },
  { code: 1477, name: "AUX_SET_ONSET_DELAY", description: "Onset delay (ms)", payload_key: "delay", payload_type: "int" },
  { code: 1480, name: "AUX_SET_MODE", description: "0=independent, 1=block", payload_key: "mode", payload_type: "int" },
  { code: 1481, name: "AUX_SET_PROBABILITY", description: "Shock probability (0-100)", payload_key: "probability", payload_type: "int" },
  { code: 1482, name: "AUX_SET_BLOCK_K", description: "Shocks per block (0..n)", payload_key: "k", payload_type: "int" },
  { code: 1483, name: "AUX_SET_BLOCK_N", description: "Block size (1-100)", payload_key: "n", payload_type: "int" },
  { code: 1484, name: "AUX_SET_SEED", description: "RNG seed (0 = auto)", payload_key: "seed", payload_type: "int" },
  { code: 1485, name: "AUX_SET_TEST_FIRE", description: "Allow pulses in test mode", payload_key: "enable", payload_type: "bool" },
];

export const getCommands = async (id: string) => {
  const session = useSessionStore.getState().sessions.get(id);
  const paradigm = session?.paradigm ?? "fr";
  const base = paradigm.toLowerCase().endsWith("_lite") ? [] : TWO_PHOTON_MOCK_COMMANDS;
  const aux = hasShockFirmware(paradigm) ? AUX_MOCK_COMMANDS : [];
  const timeoutMode = isParadigm(paradigm, "fr", "pr", "vi") ? TIMEOUT_MODE_MOCK_COMMANDS : [];
  return {
    paradigm,
    commands: paradigm.toLowerCase() === "pavlovian"
      ? [...PAVLOVIAN_MOCK_COMMANDS, ...base]
      : [...base, ...aux, ...LEVER_TIMEOUT_MOCK_COMMANDS, ...timeoutMode],
  };
};

export const getConfig = async (_id: string) => ({
  firmware_info: {},
  hardware_settings: [],
});

export const setPins = async (_id: string, assignments: Record<string, number>) => ({
  applied: assignments,
  errors: [] as Array<{ component: string; error: string }>,
});

export const startProgram = async (id: string) => {
  useSessionStore.getState().updateState(id, "running");
  startSimulator(id);
  return { status: "ok" };
};

export const stopProgram = async (id: string) => {
  useSessionStore.getState().updateState(id, "stopped");
  stopSimulator();
  return { status: "ok" };
};

export const pauseProgram = async (id: string) => {
  const session = useSessionStore.getState().sessions.get(id);
  if (session?.state === "paused") {
    useSessionStore.getState().updateState(id, "running");
    startSimulator(id);
  } else {
    useSessionStore.getState().updateState(id, "paused");
    stopSimulator();
  }
  return { status: "ok" };
};

export const setLimit = async (_id: string, _body: unknown) => ({
  status: "ok",
});

export const getBehavior = async (_id: string, _since?: number) => ({
  data: [],
  total: 0,
});

export const getFrames = async (_id: string) => ({
  frames: [],
  count: 0,
});

export const exportZip = async (_id: string, _body: unknown) => ({
  file_path: "~/Demo/demo_export.zip",
  folder_path: "~/Demo",
});

export const shutdown = async () => {};

export const setFileConfig = async (_id: string, body: { filename?: string; destination?: string }) => ({
  filename: body.filename ?? "demo_session",
  destination: body.destination ?? "~/Demo",
});

export const splitSegment = async (id: string) => {
  const session = useSessionStore.getState().sessions.get(id);
  if (session) {
    useSessionStore.getState().handleSplit(id, session.segmentNumber + 1);
  }
  return { status: "ok" };
};

export const restartProgram = async (id: string) => {
  stopSimulator();
  useSessionStore.getState().updateState(id, "running");
  startSimulator(id);
  return { status: "ok" };
};

function generateSampleCsv(id: string): string {
  const session = useSessionStore.getState().sessions.get(id);
  if (!session) return "device,event,start_timestamp,end_timestamp\n";
  const header = "device,event,start_timestamp,end_timestamp\n";
  const rows = session.behaviorData
    .map((e) => `${e.device},${e.event},${e.start_timestamp},${e.end_timestamp}`)
    .join("\n");
  return header + rows;
}

export const downloadExportZip = async (id: string, _filePath: string) => {
  const csv = generateSampleCsv(id);
  const blob = new Blob([csv], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "demo_export.csv";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
