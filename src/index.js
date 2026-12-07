const express = require("express");
const { handleWebhook } = require("./webhookHandler");
const { fridayForward, fridayShadow } = require("./mondayApi");
const { installCrashAlerts, throttled, safeError } = require("./alertWatch");
const { postAlert } = require("./alerts");

// A crash pushes one alert with its error, then exits 1 as before (alertWatch.js).
installCrashAlerts({
  impact: "A Monday webhook being processed was dropped: that doctor-info change is not copied to the Doctor Database.",
  check: "Railway logs for doctor-sync-webhook just before the alert (the stack), then GET /",
});
const alertWebhookFailed = throttled();

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;

// Health check
app.get("/", (req, res) => {
  res.json({ status: "ok", service: "doctor-sync-webhook", timestamp: new Date().toISOString(), friday: fridayForward.status(), friday_shadow: fridayShadow.health() });
});

// Monday.com webhook endpoint
app.post("/webhook", async (req, res) => {
  // Monday webhook challenge verification
  if (req.body.challenge) {
    console.log("[CHALLENGE] Responding to Monday webhook verification");
    return res.json({ challenge: req.body.challenge });
  }

  // Process the webhook asynchronously — respond 200 immediately
  res.status(200).json({ ok: true });

  try {
    await handleWebhook(req.body);
  } catch (err) {
    console.error("[ERROR] Unhandled webhook error:", err.message);
    // Monday was told 200 and does not retry: the change is lost. One alert an hour (Monday down = one alert).
    const event = (req.body && req.body.event) || {};
    alertWebhookFailed("webhook-failed", {
      kind: "webhook-failed", level: "error", what: "webhook failed, doctor change not synced",
      impact: "A doctor-info change on a pipeline board was not copied to the Doctor Database; Monday does not retry.",
      check: "Railway logs for doctor-sync-webhook ([ERROR] Unhandled webhook error); a Monday read error means Monday or MONDAY_API_TOKEN",
      detail: `Column ${event.columnId || "?"}.\nError: ${safeError(err)}`,
      ids: { item: event.pulseId, board: event.boardId },
      tags: ["warning"],
    });
  }
});

app.listen(PORT, () => {
  console.log(`[BOOT] doctor-sync-webhook listening on port ${PORT}`);
  // Without the Monday token every webhook fails (each would alert webhook-failed): say so at startup too.
  if (!process.env.MONDAY_API_TOKEN) {
    postAlert({
      kind: "started-without-config", level: "error", what: "started without MONDAY_API_TOKEN",
      impact: "Every doctor-info change fails to sync to the Doctor Database until it is set.",
      check: "The Railway variables of doctor-sync-webhook (names only; Josh changes them)",
    });
  }
});
