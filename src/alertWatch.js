/**
 * Failures that used to reach only the log (§5.134 step 4, "fill the silences"; Josh, 2026-12-07:
 * "make sure that any major errors aren't hidden and all notified through this system").
 * A CommonJS port of email-service's src/alertWatch.js.
 *
 *   installCrashAlerts  an uncaught exception or unhandled rejection pushes one alert with the error before the
 *                       process exits, as it always did (exit code 1; Railway restarts it).
 *   throttled           a dedupe for alerts that can repeat per webhook: one per key per hour, and the next one
 *                       says how many were only logged in between (one alert per outage, not one per item).
 *   safeError           an error message safe for a push: no emails, no formatted phone numbers, 200 chars.
 *
 * Nothing here changes what the service does. Alerts carry no patient data: Monday item ids only.
 */
const { postAlert } = require("./alerts");

const HOUR = 60 * 60 * 1000;

/** An error message safe for a push: short, no emails, no formatted phone numbers. */
function safeError(error) {
  return String((error && error.message) ?? error ?? "unknown error")
    .replace(/\S+@\S+\.\S+/g, "<email>")
    // Formatted phones and +1 numbers only: a bare 10/11-digit run is how Monday item ids look.
    .replace(/(?<!\d)(?:\+1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-])\d{3}[\s.-]\d{4}(?!\d)/g, "<phone>")
    .replace(/\+1\d{10}(?!\d)/g, "<phone>")
    .slice(0, 200);
}

/** true the first time a key is seen in each window. */
function onceEvery(windowMs = HOUR, now = Date.now) {
  const last = new Map();
  return (key) => {
    const t = now();
    const prev = last.get(key);
    if (prev != null && t - prev < windowMs) return false;
    last.set(key, t);
    return true;
  };
}

/**
 * One alert per key per window; the ones held back are counted and the next alert says how many.
 * Returns `(key, alert) => boolean` (whether it was sent). Never throws.
 */
function throttled({ send = postAlert, windowMs = HOUR, now = Date.now } = {}) {
  const once = onceEvery(windowMs, now);
  const held = new Map();
  return (key, alert) => {
    if (!once(key)) {
      held.set(key, (held.get(key) || 0) + 1);
      return false;
    }
    const n = held.get(key) || 0;
    held.delete(key);
    const detail = [alert.detail, n ? `${n} more like this in the last hour were only logged.` : ""].filter(Boolean).join("\n");
    Promise.resolve().then(() => send({ ...alert, detail })).catch(() => {});
    return true;
  };
}

/** Push one alert before the process dies; then exit 1, exactly as Node would have. */
function installCrashAlerts({ send = postAlert, exit = (code) => process.exit(code), timeoutMs = 4000, proc = process, impact, check } = {}) {
  let crashing = false;
  const onCrash = (what) => async (error) => {
    try { console.error(`[CRASH] ${what}:`, error && error.stack ? error.stack : error); } catch { /* ignore */ }
    if (crashing) return;
    crashing = true;
    await Promise.race([
      Promise.resolve().then(() => send({
        kind: "process-crashed", level: "error", what: `crashed (${what})`,
        impact: impact || "Work in flight was dropped (a webhook being processed).",
        check: check || "Railway logs just before the alert (the stack), then GET /",
        detail: `The process is exiting; Railway restarts it.\nError: ${safeError(error)}`,
      })).catch(() => {}),
      new Promise((resolve) => { const t = setTimeout(resolve, timeoutMs); if (t.unref) t.unref(); }),
    ]);
    exit(1);
  };
  proc.on("uncaughtException", onCrash("uncaught exception"));
  proc.on("unhandledRejection", onCrash("unhandled promise rejection"));
}

module.exports = { HOUR, safeError, onceEvery, throttled, installCrashAlerts };
