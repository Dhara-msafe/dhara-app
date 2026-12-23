"""
deadline_worker.py — F1: Server-side missed check-in deadline enforcement.

Background asyncio task that runs every 2 minutes inside the FastAPI process.

For each in-progress journey where expected_checkin_at + 2-min grace has elapsed
and missed_checkin_notified_at is not yet set, the worker creates one
missed_checkin alert per eligible accepted Trusted Circle recipient.

Key invariants
--------------
* Heartbeats do NOT affect the check-in deadline.  last_heartbeat_at is stored
  for diagnostics only; this worker never reads it.
* One notification per journey, ever.  An atomic $set on
  missed_checkin_notified_at BEFORE sending alerts guards against concurrent
  runs or a fast-restarting process producing duplicates.
* Revoked (sharing_revoked_at set) or safe journeys are excluded by the DB
  query; they are never processed.
* No live HTTP, no SMS, no push calls are made here.  Side effects are limited
  to in-app DB writes via create_alert_and_notify.
* start(db) / stop() are the only public API; everything else is internal.

B-CONSENT-GUARD (v2.2.1) — SAFETY PATH / PURPOSES.UPDATES EXEMPTION
----------------------------------------------------------------------
This worker sends safety-essential missed-check-in alerts to the OWNER'S
accepted Trusted Circle members.  These are configured by the user at journey
creation and activated by a safety event — they are NOT proactive marketing or
legal-awareness messages.

DO NOT add an is_awareness_updates_consented() check here.  Doing so would
silently suppress the safety escalation the user relies on.  Any future
proactive awareness SMS path (legal tips, bulletins) MUST call
outbound_guard.is_awareness_updates_consented(user) before dispatching.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone, timedelta
from typing import Optional

try:
    from push import send_push
except Exception:   # pragma: no cover — push relay optional in some envs
    async def send_push(*a, **kw):  # type: ignore
        return None

logger = logging.getLogger("deadline_worker")

# 20 Dec 2026 (Callistus): 2 minutes (was 5). Safety alert: quicker is better.
_GRACE_MINUTES: int = 2
# 18 Dec 2026: 30 s (was 2 min) so an unanswered "Are you okay?" reaches
# her circle within about 5.5 minutes. Each pass is a few indexed queries.
_SCAN_SECONDS:  int = 30
_DEVIATION_ANSWER_MINUTES: int = 5

_task: Optional[asyncio.Task] = None   # module-level handle; start() is idempotent


async def _run_once(db) -> int:
    """Single scan pass.  Returns the number of journeys for which missed-checkin
    alerts were created this run (0 most of the time)."""
    now     = datetime.now(timezone.utc)
    cutoff  = (now - timedelta(minutes=_GRACE_MINUTES)).isoformat()

    # Find every open, unrevoked, unnotified journey past its deadline+grace window.
    # The ISO-8601 string comparison works correctly because all timestamps are
    # stored as UTC ISO-8601 (datetime.isoformat()) without fractional seconds.
    cursor = db.safety_journeys.find({
        "status":                     "in_progress",
        "sharing_revoked_at":         None,
        "missed_checkin_notified_at": None,
        "expected_checkin_at":        {"$lt": cutoff},
    })

    count = 0
    async for rec in cursor:
        journey_token = rec.get("token")
        owner_id      = rec.get("user_id")

        # Atomic guard: claim this journey BEFORE sending any alerts.
        # modified_count == 0 ⇒ another concurrent run already claimed it.
        result = await db.safety_journeys.update_one(
            {"token": journey_token, "missed_checkin_notified_at": None},
            {"$set": {"missed_checkin_notified_at": now.isoformat()}},
        )
        if result.modified_count == 0:
            logger.debug("[deadline] journey %s already claimed — skipping", journey_token)
            continue

        # A12: her circle is about to be told she has not checked in. That
        # makes this journey the record that matters if something happened,
        # so it is kept for INCIDENT_RETENTION_DAYS instead of the ordinary
        # window, and counted once, anonymously.
        try:
            from api.journey_router import mark_journey_incident, _record_journey_stat
            await mark_journey_incident(journey_token)
            await _record_journey_stat(rec, "missed_checkin")
        except Exception as e:
            logger.warning("[deadline] retention bookkeeping failed for %s: %s", journey_token, e)

        # Resolve the owner for alert attribution.
        owner = await db.users.find_one(
            {"id": owner_id}, {"_id": 0, "id": 1, "name": 1}
        )
        if not owner:
            logger.warning(
                "[deadline] owner not found for journey %s — alerts skipped", journey_token
            )
            continue

        # Reuse the same fan-out function used by report_missed_checkin and
        # mark_safe.  Deferred import breaks the potential circular import
        # chain (server.py → deadline_worker → journey_router → server-level
        # objects) that would occur at module load time.
        # Owner's "If I don't respond" choice, set at journey creation (circle.tsx).
        # Default True preserves the original always-notify behaviour for journeys
        # created before this field existed (missing key -> True, not False).
        if not rec.get("auto_notify_on_no_response", True):
            logger.info(
                "[deadline] journey %s missed its check-in but owner opted out of "
                "auto-notify — circle not alerted", journey_token,
            )
            count += 1
            continue

        try:
            from api.journey_router import _notify_linked_recipients  # noqa: PLC0415
            pseudo_user = {"id": owner_id, "name": owner.get("name") or "A DHARA user"}
            from api.journey_router import missed_checkin_episode  # noqa: PLC0415
            await _notify_linked_recipients(
                pseudo_user, rec, "missed_checkin",
                idempotency_suffix=missed_checkin_episode(rec),
            )
            logger.info(
                "[deadline] missed-checkin alerts sent for journey %s", journey_token
            )
            # 20 Dec 2026 (Callistus, "one clean notification"): no separate
            # push to her here; her phone's one trip card changes to "Your
            # trusted circle was told" (headOutLiveText.checkinStageText).
        except Exception as exc:
            logger.error(
                "[deadline] fan-out failed for journey %s: %s", journey_token, exc
            )

        count += 1

    return count


TRIP_CARD_FRESH_S = 120


def _trip_card_live(rec: dict, now: datetime) -> bool:
    """True when her phone runs the new pocket service (sends heartbeats) and
    sent a location in the last TRIP_CARD_FRESH_S seconds."""
    if not rec.get("heartbeat_capable"):
        return False
    got = (rec.get("last_location") or {}).get("received_at")
    try:
        at = datetime.fromisoformat(got) if isinstance(got, str) else got
        if at is None:
            return False
        if at.tzinfo is None:
            at = at.replace(tzinfo=timezone.utc)
        return (now - at).total_seconds() <= TRIP_CARD_FRESH_S
    except Exception:
        return False


async def _run_reminders(db) -> int:
    """Single scan pass for the OWNER's own "remind me before alerting" setting
    (distinct from the missed-checkin circle-notification pass above — this
    never touches the trusted circle, only pings the traveller themselves).

    Fires once per journey, `remind_before_mins` minutes ahead of
    expected_checkin_at, strictly before that deadline passes — a journey
    already past its deadline is left to the missed-checkin pass instead.
    """
    now = datetime.now(timezone.utc)

    cursor = db.safety_journeys.find({
        "status":                "in_progress",
        "sharing_revoked_at":    None,
        "reminder_sent_at":      None,
        "remind_before_mins":    {"$ne": None},
    })

    count = 0
    async for rec in cursor:
        journey_token = rec.get("token")
        remind_before = rec.get("remind_before_mins")
        try:
            expected_at = datetime.fromisoformat(rec["expected_checkin_at"])
        except Exception:
            continue
        remind_at = expected_at - timedelta(minutes=remind_before)
        if now < remind_at or now >= expected_at:
            continue   # not yet time, or already past the deadline

        # Atomic guard — same claim-before-send pattern as the missed-checkin pass.
        result = await db.safety_journeys.update_one(
            {"token": journey_token, "reminder_sent_at": None},
            {"$set": {"reminder_sent_at": now.isoformat()}},
        )
        if result.modified_count == 0:
            continue

        if rec.get("kind") != "family" and _trip_card_live(rec, now):
            # 22 Dec 2026 (test report #7): the phone's pinned trip card now
            # turns into "Check in by T" with an I'm safe button at this same
            # time, so a second, button-less push is skipped while that phone
            # is clearly alive (new app, location in the last 2 minutes).
            logger.info("[deadline] reminder shown on trip card for journey %s", journey_token)
            count += 1
            continue

        if rec.get("kind") == "family":
            # Family Journey (16 Dec 2026): name who will be told.
            names = rec.get("missed_names") or []
            who = " and ".join(names[:2]) if names else "your family"
            push_data = {
                "title": f"Check in now or {who} will be told",
                "message": (f"If you don't check in within {remind_before} minutes, {who} "
                            f"{'gets' if len(names) == 1 else 'get'} a missed check-in message."),
                "action_url": "/family-journey/active",
            }
        else:
            push_data = {
                # 20 Dec 2026: no place name on the lock screen (privacy rule).
                "title": f"Check-in in {remind_before} minutes",
                "message": ("You haven't tapped I'm safe yet. Open DHARA to check in, "
                            "or add more time."),
                "action_url": "/women/head-out",
            }
        try:
            await send_push(
                recipients=[rec["user_id"]],
                data=push_data,
                # One reminder per deadline: "Extend time" sets a new deadline,
                # which gets its own reminder (7 Dec 2026).
                idempotency_key=f"{journey_token}:reminder:{rec.get('expected_checkin_at')}",
            )
            logger.info("[deadline] reminder sent for journey %s", journey_token)
        except Exception as exc:
            logger.warning("[deadline] reminder push failed for journey %s: %s", journey_token, exc)

        count += 1

    return count


async def _run_stops(db, now: Optional[datetime] = None) -> int:
    """21 Dec 2026 (Callistus): "a notification when they are ... giving no
    movement, and on the live map". Two checks on every open, shared journey:

    * Not moving: still within STOP_MOVE_M of one spot for STOP_ASK_MIN min,
      away from where she started and from the destination -> she gets an
      "Are you okay?" push. No answer within STOP_ANSWER_MIN (moving again,
      I'm okay, Need help, ending the journey all answer) -> her circle is
      told ("not_moving"), unless she chose "Do nothing".
    * Phone went silent: a phone that sends a 15 s heartbeat has sent nothing
      for SILENT_ALERT_MIN min -> her circle is told at once
      ("location_unavailable"): she can't be asked. Only while her phone
      still shares (until 3 h after the check-in time).
    Each fires once per spot / per silence. Returns how many it acted on."""
    from api import journey_router as jr  # noqa: PLC0415
    now = now or datetime.now(timezone.utc)
    count = 0
    cursor = db.safety_journeys.find({
        "status": "in_progress", "sharing_revoked_at": None, "safe_at": None,
        "last_location": {"$ne": None},
    })
    async for rec in cursor:
        token = rec.get("token")
        try:
            if rec.get("help_alert_at"):
                continue                       # help already sent: nothing to add
            try:
                exp = datetime.fromisoformat(rec.get("expires_at"))
                if now > exp:
                    continue
            except (TypeError, ValueError):
                pass
            sharing_until = None
            try:
                sharing_until = datetime.fromisoformat(rec["expected_checkin_at"]) + timedelta(hours=3)
            except (KeyError, TypeError, ValueError):
                pass
            if sharing_until and now > sharing_until:
                continue
            last = rec.get("last_location") or {}
            owner_id = rec.get("user_id")
            # Nobody chosen for this trip = nobody will be told, so don't say so.
            auto = rec.get("auto_notify_on_no_response", True) and bool(rec.get("recipient_link_ids"))

            # ── Phone went silent ───────────────────────────────────────
            got = last.get("received_at") or last.get("updated_at")
            if rec.get("heartbeat_capable") and got and rec.get("silent_alerted_for") != got:
                try:
                    quiet_s = (now - datetime.fromisoformat(got)).total_seconds()
                except (TypeError, ValueError):
                    quiet_s = 0
                if quiet_s >= jr.SILENT_ALERT_MIN * 60:
                    claim = await db.safety_journeys.update_one(
                        {"token": token, "silent_alerted_for": {"$ne": got}},
                        {"$set": {"silent_alerted_for": got}},
                    )
                    if claim.modified_count and auto:
                        owner = await db.users.find_one({"id": owner_id}, {"_id": 0, "id": 1, "name": 1})
                        if owner:
                            await jr.mark_journey_incident(token)
                            await jr._notify_linked_recipients(
                                {"id": owner["id"], "name": owner.get("name") or "A DHARA user"},
                                rec, "location_unavailable", idempotency_suffix=got,
                            )
                            count += 1
                    continue

            # ── Not moving ──────────────────────────────────────────────
            # Only for the app that can answer it ("I'm okay" on the trip
            # card); older APKs have no such button.
            if not rec.get("heartbeat_capable"):
                continue
            anchor = rec.get("still_anchor") or {}
            since = anchor.get("since")
            if not since or anchor.get("lat") is None:
                continue
            try:
                still_s = (now - datetime.fromisoformat(since)).total_seconds()
            except (TypeError, ValueError):
                continue
            asked = rec.get("stop_asked_at")
            if not asked:
                if still_s < jr.STOP_ASK_MIN * 60:
                    continue
                pt = [[anchor["lat"], anchor["lng"]]]
                if rec.get("destination_lat") is not None and rec.get("destination_lng") is not None:
                    near_dest = max(150.0, float(rec.get("radius_meters") or 0))
                    if jr._meters_to_route(rec["destination_lat"], rec["destination_lng"], pt) <= near_dest:
                        continue               # waiting at the destination is normal
                start = rec.get("first_location") or {}
                if start.get("lat") is not None and \
                        jr._meters_to_route(start["lat"], start["lng"], pt) <= jr.STOP_IGNORE_NEAR_START_M:
                    continue                   # hasn't left yet
                if rec.get("stop_asked_for") == since:
                    continue                   # already asked about this spot
                ask_at = now.isoformat()
                claim = await db.safety_journeys.update_one(
                    {"token": token, "stop_asked_at": None, "stop_asked_for": {"$ne": since}},
                    {"$set": {"stop_asked_at": ask_at, "stop_asked_for": since}},
                )
                if not claim.modified_count:
                    continue
                count += 1
                try:
                    await send_push(
                        recipients=[owner_id],
                        data={
                            "title": "Are you okay?",
                            "message": (f"You haven't moved for {jr.STOP_ASK_MIN} minutes. Open DHARA and tap "
                                        f"I'm okay, or your trusted circle is told in {jr.STOP_ANSWER_MIN} minutes."
                                        if auto else
                                        f"You haven't moved for {jr.STOP_ASK_MIN} minutes. Open DHARA if you need help."),
                            "action_url": "/women/head-out",
                        },
                        idempotency_key=f"{token}:stop-ask:{since}",
                    )
                except Exception as exc:
                    logger.warning("[deadline] stop ask push failed for %s: %s", token, exc)
                continue
            # Asked: no answer in time -> her circle is told, once.
            if rec.get("stop_alerted_for") == asked:
                continue
            try:
                waited = (now - datetime.fromisoformat(asked)).total_seconds()
            except (TypeError, ValueError):
                continue
            if waited < jr.STOP_ANSWER_MIN * 60:
                continue
            claim = await db.safety_journeys.update_one(
                {"token": token, "stop_asked_at": asked, "stop_alerted_for": {"$ne": asked}},
                {"$set": {"stop_alerted_for": asked}},
            )
            if not claim.modified_count:
                continue
            count += 1
            if not auto:
                logger.info("[deadline] journey %s not moving, unanswered; owner chose Do nothing", token)
                continue
            owner = await db.users.find_one({"id": owner_id}, {"_id": 0, "id": 1, "name": 1})
            if not owner:
                continue
            await jr.mark_journey_incident(token)
            alerted = await jr._notify_linked_recipients(
                {"id": owner["id"], "name": owner.get("name") or "A DHARA user"},
                rec, "not_moving", idempotency_suffix=asked,
            )
            if not alerted:
                continue                       # nobody was told: don't say so
            try:
                await send_push(
                    recipients=[owner_id],
                    data={
                        "title": "Your trusted circle was told",
                        "type": "circle_told",
                        "message": "You hadn't moved and didn't answer, so they have been alerted. "
                                   "Open DHARA to say you're okay.",
                        "action_url": "/women/head-out",
                    },
                    idempotency_key=f"{token}:stop-owner:{asked}",
                )
            except Exception as exc:
                logger.warning("[deadline] stop owner push failed for %s: %s", token, exc)
        except Exception as exc:
            logger.error("[deadline] stop/silent check failed for journey %s: %s", token, exc)
    return count


async def _run_deviation(db) -> int:
    """18 Dec 2026 (Callistus): she went a different way, her phone asked
    "Are you okay?" (POST /journey/status/{token}/deviation state=asked), and
    5 minutes later she still has not answered. Tell her circle: a loud app
    alert ("may be off route") and WhatsApp with the live map. Once per
    question; "I'm okay", "Need help" or closing the journey stop it. Her
    "Do nothing" choice for missed responses is respected."""
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(minutes=_DEVIATION_ANSWER_MINUTES)).isoformat()
    cursor = db.safety_journeys.find({
        "status":             "in_progress",
        "sharing_revoked_at": None,
        "deviation_asked_at": {"$ne": None, "$lt": cutoff},
    })
    count = 0
    async for rec in cursor:
        token = rec.get("token")
        asked = rec.get("deviation_asked_at")
        if rec.get("deviation_alerted_for") == asked:
            continue
        claim = await db.safety_journeys.update_one(
            {"token": token, "deviation_asked_at": asked, "deviation_alerted_for": {"$ne": asked}},
            {"$set": {"deviation_alerted_for": asked}},
        )
        if claim.modified_count == 0:
            continue
        count += 1
        if not rec.get("auto_notify_on_no_response", True):
            logger.info("[deadline] journey %s off route, unanswered; owner chose Do nothing", token)
            continue
        owner = await db.users.find_one({"id": rec.get("user_id")}, {"_id": 0, "id": 1, "name": 1})
        if not owner:
            continue
        try:
            from api.journey_router import _notify_linked_recipients, mark_journey_incident  # noqa: PLC0415
            await mark_journey_incident(token)
            alerted = await _notify_linked_recipients(
                {"id": owner["id"], "name": owner.get("name") or "A DHARA user"},
                rec, "route_deviation", idempotency_suffix=asked,
            )
            logger.info("[deadline] off-route alert for journey %s: %d circle link(s)", token, len(alerted))
        except Exception as exc:
            logger.error("[deadline] off-route fan-out failed for journey %s: %s", token, exc)
            continue
        if not alerted:
            continue                           # nobody was told: don't say so
        # Tell her too, so it is never a surprise.
        try:
            await send_push(
                recipients=[owner["id"]],
                data={
                    "title": "Your trusted circle was told",
                    "type": "circle_told",
                    "message": ("You didn't answer \"Are you okay?\" for 5 minutes, so they were "
                                "told you may be off route. Open DHARA to say you're okay."),
                    "action_url": "/women/head-out",
                },
                idempotency_key=f"{token}:offroute-owner:{asked}",
            )
        except Exception as exc:
            logger.warning("[deadline] off-route owner push failed for %s: %s", token, exc)
    return count


async def _loop(db) -> None:
    """Long-running coroutine: calls _run_once every _SCAN_SECONDS until cancelled."""
    logger.info(
        "[deadline] worker started — scan_interval=%ds grace_period=%dmin",
        _SCAN_SECONDS, _GRACE_MINUTES,
    )
    while True:
        try:
            n = await _run_once(db)
            if n:
                logger.info("[deadline] scan complete: notified %d journey(s)", n)
        except asyncio.CancelledError:
            raise          # propagate so the task terminates cleanly
        except Exception as exc:
            logger.error("[deadline] unexpected scan error: %s", exc)
        try:
            d = await _run_deviation(db)
            if d:
                logger.info("[deadline] off-route scan: %d journey(s)", d)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error("[deadline] unexpected off-route scan error: %s", exc)
        try:
            st = await _run_stops(db)
            if st:
                logger.info("[deadline] not-moving/silent scan: %d journey(s)", st)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error("[deadline] unexpected not-moving scan error: %s", exc)
        try:
            r = await _run_reminders(db)
            if r:
                logger.info("[deadline] reminder scan complete: reminded %d journey(s)", r)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.error("[deadline] unexpected reminder scan error: %s", exc)
        await asyncio.sleep(_SCAN_SECONDS)


def start(db) -> None:
    """Schedule the worker as a background asyncio task.

    Idempotent — safe to call more than once (only one task runs at a time).
    Must be called from inside a running event loop (e.g. FastAPI startup hook).
    """
    global _task
    if _task and not _task.done():
        return
    _task = asyncio.ensure_future(_loop(db))
    logger.info("[deadline] worker task scheduled")


async def stop() -> None:
    """Cancel the worker and await its clean shutdown.
    Call from the FastAPI shutdown hook.
    """
    global _task
    if _task and not _task.done():
        _task.cancel()
        try:
            await _task
        except asyncio.CancelledError:
            pass
    logger.info("[deadline] worker stopped")