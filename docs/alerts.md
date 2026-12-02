# Alerts runbook: doctor-sync-webhook

Every ntfy alert this repo sends ends with a `Runbook:` link to one heading below (§5.134 step 2 in
command-center-test). Each entry has the same parts, so a person on alert duty can follow it, or paste its
**Claude Code** line into a Claude Code session that has the `ntfy` skill.

Service: **doctor-sync-webhook** (Railway service `doctor-sync-webhook`, code `src/`). Health: `GET /` (JSON, with
`friday` for the Friday forward and `friday_shadow`). Monday webhooks arrive on `POST /webhook`. Alerts are built by
`src/alerts.js` through `src/alertFormat.js` (a port of the reference in command-center-test).

Today this service's only alerts come from the Friday forward (`src/fridayForward.js`, shared byte for byte with
the other services), which hands Friday every change Monday accepted. Name mismatches and ambiguous offices are
logged (`[NAME MISMATCH]`, `[AMBIGUOUS]`), not alerted.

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
