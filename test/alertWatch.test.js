// §5.134 step 4: failures that were only logged now alert (src/alertWatch.js and its wiring).
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { EventEmitter } = require("node:events");

// Record every alert instead of posting it: replace src/alerts.js's postAlert before anything loads it.
const sent = [];
const alertsPath = require.resolve(path.join(__dirname, "..", "src", "alerts.js"));
const realAlerts = require(alertsPath);
require.cache[alertsPath].exports = { ...realAlerts, postAlert: async (a) => { sent.push(a); return true; } };

// And src/mondayApi.js by a stand-in whose write fails.
let failWrite = null;
const DOCTOR = { id: "5001", name: "Pat Example", column_values: [{ id: "text_mkwhtqjb", text: "1234567890" }] };
const SOURCE = {
  id: "9001", name: "x",
  column_values: [
    { id: "text_mm1x7d91", text: "1234567890" }, { id: "text_mm1x46et", text: "Pat Example" },
    { id: "color_mm1xw7y5", text: "Fax", value: JSON.stringify({ index: 1 }) },
  ],
};
const apiPath = require.resolve(path.join(__dirname, "..", "src", "mondayApi.js"));
require.cache[apiPath] = {
  id: apiPath, filename: apiPath, loaded: true, children: [], paths: [],
  exports: {
    async getItemColumns() { return SOURCE; },
    async findDoctorsByNPI() { return [DOCTOR]; },
    async findDoctorsByName() { return [DOCTOR]; },
    async updateDoctorColumn() { if (failWrite) throw failWrite; },
    async updateDoctorName() { if (failWrite) throw failWrite; },
    async mondayQuery() { return { boards: [] }; },
  },
};

const { safeError, onceEvery, throttled, installCrashAlerts } = require("../src/alertWatch");
const { WATCHED_BOARDS, DOCTOR_COLUMN_IDS } = require("../src/columnMap");
const tick = () => new Promise((r) => setImmediate(r));

test("a failed Doctor Database write alerts once an hour, with ids and no PHI", async () => {
  const { handleWebhook } = require("../src/webhookHandler");
  sent.length = 0;
  failWrite = new Error("Monday API error: 500 for jane@example.com (718) 555-0142");
  const col = DOCTOR_COLUMN_IDS.find((c) => c === "color_mm1xw7y5") || DOCTOR_COLUMN_IDS[0];
  const body = { event: { boardId: WATCHED_BOARDS[0], pulseId: 9001, columnId: col } };
  await handleWebhook(body);
  await handleWebhook(body);
  await tick();
  const writes = sent.filter((a) => a.kind === "doctor-db-write-failed");
  assert.equal(writes.length, 1, JSON.stringify(sent));
  assert.equal(writes[0].level, "error");
  assert.equal(writes[0].ids.item, "9001");
  assert.equal(writes[0].ids["doctor db item"], "5001");
  assert.doesNotMatch(JSON.stringify(writes[0]), /jane|555-0142|Pat Example/);
  failWrite = null;
});

test("throttled sends one per key per hour and counts the rest in the next", async () => {
  let t = 0;
  const out = [];
  const th = throttled({ send: async (a) => out.push(a), now: () => t });
  assert.equal(th("k", { kind: "x", detail: "d" }), true);
  assert.equal(th("k", { kind: "x", detail: "d" }), false);
  assert.equal(th("k", { kind: "x", detail: "d" }), false);
  assert.equal(th("j", { kind: "y" }), true);
  t += 60 * 60 * 1000;
  assert.equal(th("k", { kind: "x", detail: "d" }), true);
  await tick();
  assert.equal(out.length, 3);
  assert.match(out[2].detail, /2 more like this/);
});

test("throttled never throws when sending throws", async () => {
  const th = throttled({ send: async () => { throw new Error("ntfy down"); } });
  assert.equal(th("k", { kind: "x" }), true);
  await tick();
});

test("a crash alerts once, then exits 1 as Node would", async () => {
  const out = [];
  const proc = new EventEmitter();
  const exits = [];
  installCrashAlerts({ send: async (a) => out.push(a), exit: (c) => exits.push(c), proc, timeoutMs: 50 });
  proc.emit("unhandledRejection", new Error("Cannot read x of undefined"));
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(exits, [1]);
  assert.equal(out.length, 1);
  assert.equal(out[0].kind, "process-crashed");
  proc.emit("uncaughtException", new Error("second"));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(out.length, 1);
});

test("a crash still exits when the alert hangs", async () => {
  const proc = new EventEmitter();
  const exits = [];
  installCrashAlerts({ send: () => new Promise(() => {}), exit: (c) => exits.push(c), proc, timeoutMs: 20 });
  proc.emit("uncaughtException", new Error("x"));
  await new Promise((r) => setTimeout(r, 60));
  assert.deepEqual(exits, [1]);
});

test("onceEvery lets a key through once per window", () => {
  let t = 0;
  const once = onceEvery(1000, () => t);
  assert.equal(once("a"), true);
  assert.equal(once("a"), false);
  t = 1000;
  assert.equal(once("a"), true);
});

test("safeError blanks emails and phone numbers, keeps item ids, cuts the length", () => {
  const s = safeError(new Error(`send to jane.doe@example.com at (718) 555-0142 failed ${"x".repeat(400)}`));
  assert.doesNotMatch(s, /jane|555-0142/);
  assert.ok(s.length <= 200);
  assert.equal(safeError(new Error("item 18406352652 failed")), "item 18406352652 failed");
  assert.equal(safeError(new Error("to +17185550142 and 718-555-0142")), "to <phone> and <phone>");
});
