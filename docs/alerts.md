# Alerts runbook: doctor-sync-webhook

Every ntfy alert this repo sends ends with a `Runbook:` link to one heading below (§5.134 step 2 in
command-center-test). Each entry has the same parts, so a person on alert duty can follow it, or paste its
**Claude Code** line into a Claude Code session that has the `ntfy` skill.

Service: **doctor-sync-webhook** (Railway service `doctor-sync-webhook`, code `src/`). Health: `GET /` (JSON, with
`friday` for the Friday forward and `friday_shadow`). Monday webhooks arrive on `POST /webhook`. Alerts are built by
`src/alerts.js` through `src/alertFormat.js` (a port of the reference in command-center-test).

Alerts come from the Friday forward (`src/fridayForward.js`, shared byte for byte with the other services), which
hands Friday every change Monday accepted, and (since 2026-12-07, `src/alertWatch.js`) from failures that used to be
only logged: a Doctor Database write that failed, a webhook that threw, a crash, a start without the Monday token.
Name mismatches and ambiguous offices are logged (`[NAME MISMATCH]`, `[AMBIGUOUS]`), not alerted: they are a
deliberate skip, not a failure.

**Never, without Josh:** rerun a paid job that failed, write to Monday or production data, or change a Railway variable.

---

## friday-forward-full
- **What it means:** the Friday forward's in-memory queue (changes Monday accepted from this service, waiting to be handed to Friday) is full, so a new one was dropped. Usually Friday is down or slow.
- **Impact:** Friday's copy of the board misses the dropped changes. Monday has every one of them; patients and staff see nothing different.
- **Is it us?** Rarely. Check whether the friday service answers first.
- **Do:** `GET /` → `friday` (queued, dropped, last error). If Friday is down, see the friday repo's alerts runbook. Friday's own sync from Monday picks up what is missing once it is back.
- **Escalate when:** it repeats for more than an hour, or Friday is up and the queue still fills.
- **Claude Code:** "Read the last friday-forward-full alerts from doctor-sync-webhook (ntfy skill), check its GET / friday status and whether friday-mm.up.railway.app answers, and tell me why the queue is full."

## friday-forward-dead
- **What it means:** one change Monday accepted from this service could not be handed to Friday after every retry; the forward gave up on it.
- **Impact:** that one change is missing from Friday's copy until Friday's hourly board check and its Monday load repair it. Monday is fine.
- **Is it us?** Usually Friday (a 5xx, or Friday refusing the write). The error is in the alert.
- **Do:** read the error in the alert and `GET /` → `friday`. Nothing to fix on Monday. If many arrive at once, Friday is down: see the friday repo's runbook.
- **Escalate when:** several in an hour, or the same error keeps coming with Friday healthy (a write Friday can't take is a Friday bug).
- **Claude Code:** "Read the last friday-forward-dead alerts from doctor-sync-webhook (ntfy skill) and its Railway logs, and say whether Friday is down or refusing one kind of write."

## friday-forward-auth
- **What it means:** Friday refused this service's key (401/403).
- **Impact:** no change from this service reaches Friday until the key is fixed; the forward waits and retries. Monday is fine.
- **Is it us?** Yes: the key on this Railway service is wrong or was revoked.
- **Do:** `FRIDAY_API_KEY` on doctor-sync-webhook needs a valid Friday key with write scope. That is Josh's to change; never borrow another service's key.
- **Escalate when:** always; tell Josh.
- **Claude Code:** "Check whether doctor-sync-webhook's FRIDAY_API_KEY is accepted by Friday (variable names only, never print values) and tell me what Josh needs to change."

## friday-forward-problem
- **What it means:** the Friday forward raised an alert this service's format helper does not recognise (a new alert in the shared `fridayForward.js`).
- **Impact:** read the alert's text; Monday is never affected by the forward.
- **Is it us?** Read the title; then add a kind for it in `alerts.js` (`FRIDAY_FORWARD_KINDS`) and a heading here.
- **Do:** `GET /` → `friday`.
- **Escalate when:** it repeats.
- **Claude Code:** "Read the last friday-forward-problem alert from doctor-sync-webhook, find the raise() call in fridayForward.js that sent it, and add a kind for it in alerts.js with a docs/alerts.md entry."

## doctor-db-write-failed
- **What it means:** a doctor-info change on a pipeline board matched a Doctor Database entry, but the write to that entry failed (Monday answered an error, or did not answer). Until 2026-12-07 this was only logged. One alert an hour; the next says how many more were only logged.
- **Impact:** that change is not on the Doctor Database. Monday was already told 200 for the webhook, so nothing retries it.
- **Is it us?** The Error line says. A Monday 5xx or timeout = Monday; "invalid value" or a column error = a value this service built (a bug, or the Doctor Database column changed); 401 = `MONDAY_API_TOKEN`.
- **Do:** open the Doctor Database item in the alert's Ids and copy the change from the source item by hand, or re-save the source column (that sends the webhook again). Fix the cause if it is a bug.
- **Escalate when:** several in a row, or the same column error keeps coming.
- **Claude Code:** "Read the last doctor-db-write-failed alerts from doctor-sync-webhook (ntfy skill), find the [ERROR] lines in its Railway logs, and tell me the cause and which Doctor Database items need the change copied by hand (read-only, no Monday writes)."

## webhook-failed
- **What it means:** handling a Monday webhook threw before it got to a write: usually reading the source item or searching the Doctor Database failed (Monday down, a bad token), or a bug. One alert an hour; the next says how many more were only logged.
- **Impact:** that doctor-info change was not copied to the Doctor Database; Monday was told 200 and does not retry.
- **Is it us?** The Error line says. "Monday API error" or a fetch/JSON error = Monday or `MONDAY_API_TOKEN`; a TypeError = a bug here.
- **Do:** check Monday's status and the token; for a bug, read the stack in the Railway logs and fix it. Re-save the source column on the items in the alert (and the logs) to sync them again.
- **Escalate when:** it repeats for more than an hour.
- **Claude Code:** "Read the last webhook-failed alerts from doctor-sync-webhook (ntfy skill), check its Railway logs for [ERROR] Unhandled webhook error, and tell me whether Monday, the token or our code is at fault."

## process-crashed
- **What it means:** an uncaught exception or unhandled promise rejection; the process exits 1 (as Node always did) and Railway restarts it. This alert carries the error.
- **Impact:** a webhook being processed at that moment was dropped (its change not synced).
- **Is it us?** Yes: a bug, or a dependency throwing outside a try.
- **Do:** read the stack in the Railway logs; check `GET /` answers after the restart.
- **Escalate when:** it repeats (a crash loop).
- **Claude Code:** "Read the last process-crashed alert for doctor-sync-webhook, find the stack in Railway's logs, find the cause in the code and propose a fix."

## started-without-config
- **What it means:** the service started without `MONDAY_API_TOKEN`, so every Monday call fails.
- **Impact:** no doctor-info change syncs to the Doctor Database until it is set (each webhook will also alert `webhook-failed`).
- **Is it us?** Yes: a Railway variable is missing.
- **Do:** tell Josh; only he changes Railway variables.
- **Escalate when:** always.
- **Claude Code:** "Check (names only, never values) which Railway variables doctor-sync-webhook has, and whether MONDAY_API_TOKEN is among them."
