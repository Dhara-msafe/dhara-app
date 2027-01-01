"""
Account deletion — hard-delete a user and every collection that carries a
user_id, in one place so both the in-app path (POST /api/account/delete)
and the public web OTP path (POST /api/account-deletion/verify) call the
exact same logic and can never drift apart.

Scope verified by a full `list_collection_names()` scan of the database
(June 2026): collections WITHOUT a user_id field — refusal_events (aggregate
refusal analytics, deliberately not user-linked, by design a privacy
feature — logs what got refused without recording who asked) and
push_job_runs (job/day bookkeeping only) — are NOT touched here; there is
nothing to delete from them per-user.

fir_sessions is intentionally NOT in the simple hard-delete list below.
Per the published retention policy (/api/user/my-data →
"fir_drafts: until account deletion + 30 days"), FIR drafts get a 30-day
grace period instead of being wiped the instant the account is deleted —
see hard_delete_user()'s fir_sessions tombstone step and
server.py::run_retention_purge_loop() for the matching 30-day sweep.

usage_daily carries BOTH per-user rows (scope:"user") and app-wide aggregate
rows (scope:"app"); only the former belong to an individual account and are
deleted — the aggregate rows belong to no one and must survive.
"""
import logging
import os
from datetime import datetime, timedelta, timezone

logger = logging.getLogger("account_deletion")

# Collections matched by a plain {"user_id": <id>} filter.
_SIMPLE_USER_ID_COLLECTIONS = [
    "sessions",
    "messages",
    "bookmarks",
    "draft_events",
    "password_resets",
    "terms_acknowledgements",
    "client_error_logs",
    "billing_intents",
    "missing_media",
    "answer_reports",   # 29 Dec 2026: Report under an Ask answer
]


async def hard_delete_user(db, user_id: str, keep_fir_grace: bool = True) -> dict:
    """Deletes the user's own account record plus every row across every
    other user-linked collection. Returns a {collection: deleted_count} map
    for verification/audit logging by the caller — never sent to the client.

    keep_fir_grace=False (the 30-day cool-off sweep, 17 Dec 2026): the person
    already had 30 days, so FIR drafts and every stored file go now too
    instead of waiting a second 30 days.
    """
    counts: dict[str, int] = {}
    # Dhara ID folder on the bucket (users/<Dhara ID>/...) and the Firebase
    # sign-in record — read them now, before the account record is deleted.
    _acct = await db.users.find_one({"id": user_id}, {"_id": 0, "dhara_id": 1, "firebase_uid": 1}) or {}
    dhara_id = _acct.get("dhara_id")

    for name in _SIMPLE_USER_ID_COLLECTIONS:
        result = await db[name].delete_many({"user_id": user_id})
        counts[name] = result.deleted_count

    # usage_daily — only the per-user rows, never the app-wide aggregate rows.
    usage_result = await db.usage_daily.delete_many({"user_id": user_id, "scope": "user"})
    counts["usage_daily"] = usage_result.deleted_count

    # B-19 / GAP-06 (11 Nov 2026): user-linked collections the list above missed.
    # Payment records, grievance tickets, advocate data and consent_log are
    # deliberately NOT here — they wait for owner decisions (retention policy).
    for name, flt in (
        ("safety_journeys",       {"user_id": user_id}),
        ("locker_pin_codes",      {"user_id": user_id}),
        ("safety_alerts",         {"$or": [{"owner_id": user_id}, {"recipient_user_id": user_id}]}),
        ("trusted_circle_links",  {"owner_id": user_id}),
        ("missing_shares",        {"owner_id": user_id}),   # 1 Jan 2027
        ("safety_saved_places",   {"owner_id": user_id}),
        ("scan_history",          {"user_id": user_id}),
        ("data_export_requests",  {"user_id": user_id}),
        ("account_deletion_otps", {"user_id": user_id}),
        ("shield_pins",           {"user_id": user_id}),   # 16 Dec 2026
        ("shield_pin_codes",      {"user_id": user_id}),
        ("account_copies",        {"user_id": user_id}),   # 29 Dec 2026 (its access log expires after a year)
        ("issue_reports",         {"user_id": user_id}),   # B-58
    ):
        counts[name] = (await db[name].delete_many(flt)).deleted_count
    # Advocate Studio: the person's own matter files, and their place as a
    # reviewer on other advocates' files.
    own_files, attached = [], []
    async for w in db.st_workspaces.find({"owner_id": user_id}, {"_id": 0, "matter_id": 1, "documents.file.path": 1}):
        own_files.append(w["matter_id"])
        attached += [d["file"]["path"] for d in w.get("documents", []) if d.get("file")]
    if attached:
        from api.advocate_studio_router import _erase_files
        await _erase_files(attached)
    for name, flt in (
        ("st_passages",   {"owner_id": user_id}),
        ("st_audit",      {"$or": [{"user_id": user_id}, {"matter_id": {"$in": own_files}}]}),
        ("st_workspaces", {"owner_id": user_id}),
    ):
        counts[name] = (await db[name].delete_many(flt)).deleted_count
    await db.st_workspaces.update_many(
        {"reviewers.user_id": user_id}, {"$pull": {"reviewers": {"user_id": user_id}}, "$inc": {"rev": 1}})
    from api.expert_reviews_router import forget_user
    counts.update(await forget_user(db, user_id))
    # Where this user was SOMEONE ELSE's trusted contact: that link belongs to
    # the other person, so keep it but cut the tie to the deleted account.
    unlinked = await db.trusted_circle_links.update_many(
        {"invitee_user_id": user_id},
        {"$set": {"invitee_user_id": None, "status": "revoked",
                  "responded_at": datetime.now(timezone.utc).isoformat()}},
    )
    counts["trusted_circle_links_unlinked"] = unlinked.modified_count

    # fir_sessions — NOT deleted here. Per the published retention policy
    # (/api/user/my-data → "fir_drafts: until account deletion + 30 days"),
    # FIR drafts get a 30-day grace period after account deletion, not an
    # immediate wipe. Stamp them with account_deleted_at so the retention
    # purge job (server.py: run_retention_purge_loop) can find and remove
    # them exactly 30 days from now — see that job for the matching read side.
    now_iso = datetime.now(timezone.utc).isoformat()
    if keep_fir_grace:
        tomb = {"account_deleted_at": now_iso, **({"account_dhara_id": dhara_id} if dhara_id else {})}
        fir_result = await db.fir_sessions.update_many(
            {"user_id": user_id}, {"$set": tomb}
        )
        counts["fir_sessions_tombstoned"] = fir_result.modified_count
        drafts_result = await db.fir_drafts.update_many(
            {"user_id": user_id}, {"$set": tomb}
        )
        counts["fir_drafts_tombstoned"] = drafts_result.modified_count
    else:
        counts["fir_sessions"] = (await db.fir_sessions.delete_many({"user_id": user_id})).deleted_count
        counts["fir_drafts"] = (await db.fir_drafts.delete_many({"user_id": user_id})).deleted_count

    # Evidence Vault (E2/A2) — storage objects first, then rows. Ownership is
    # user_id, or scope for legacy pre-migration rows (scope == user id since E1).
    # Cascade contract (S4 safe-to-rerun):
    #   • 404 from storage = file already gone = success (idempotent).
    #   • Any other storage error = keep the DB row so the cascade can be
    #     retried safely; count the failure, log only the error type.
    import shutil
    from fir_storage import delete_raw_object_strict
    from api.evidence_vault_router import TMP_ROOT
    owner = {"$or": [{"user_id": user_id}, {"scope": user_id}]}
    removed, failed = 0, 0
    async for b in db.evidence_backups.find(owner, {"_id": 1, "storage_path": 1}):
        try:
            await delete_raw_object_strict(b["storage_path"])
        except Exception as _storage_err:
            # Non-404 failure (network, 500, 403, …).  Keep the DB row so the
            # next deletion attempt can find and retry it.  Log only the error
            # type — never the path, item id, or any user content.
            logger.warning(
                "[account_deletion] storage delete non-404 error for user %s: %s — row kept for retry",
                user_id, type(_storage_err).__name__,
            )
            failed += 1
            continue  # Skip row deletion; allow retry
        try:
            await db.evidence_backups.delete_one({"_id": b["_id"]})
            removed += 1
        except Exception:
            failed += 1
    counts["evidence_backups"] = removed
    counts["evidence_backup_files_failed"] = failed
    async for s in db.evidence_upload_sessions.find(owner, {"session_id": 1}):
        shutil.rmtree(TMP_ROOT / s["session_id"], ignore_errors=True)
    counts["evidence_upload_sessions"] = (await db.evidence_upload_sessions.delete_many(owner)).deleted_count
    counts["evidence_anchors"] = (await db.evidence_anchors.delete_many(owner)).deleted_count

    # Profile photos (all versions) live under msafe-legal-aid/uploads/<id>/
    # on the S3 bucket. Delete the whole folder now. FIR evidence / scans /
    # missing-person photos (dhara-legal-aid/uploads/<id>/) follow the FIR
    # 30-day grace period and are removed by the retention purge job.
    try:
        from fir_storage import delete_user_prefix
        counts["profile_photo_files"] = await delete_user_prefix(f"msafe-legal-aid/uploads/{user_id}/")
        # No FIR drafts to keep for the grace period -> remove the rest now.
        if not counts.get("fir_sessions_tombstoned") and not counts.get("fir_drafts_tombstoned"):
            counts["other_upload_files"] = await delete_user_prefix(f"dhara-legal-aid/uploads/{user_id}/")
        if dhara_id:
            # Dhara ID folder: profile photos + scan photos go now; FIR files
            # (users/<id>/fir/) wait for the same 30-day grace period when
            # FIR drafts were kept, otherwise the whole folder goes now.
            from services.dhara_id import folder_for
            base = folder_for(dhara_id)
            if not counts.get("fir_sessions_tombstoned") and not counts.get("fir_drafts_tombstoned"):
                counts["dhara_id_folder_files"] = await delete_user_prefix(f"{base}/")
            else:
                counts["dhara_id_folder_files"] = (
                    await delete_user_prefix(f"{base}/profile/")
                    + await delete_user_prefix(f"{base}/scans/")
                )
    except Exception as _photo_err:
        logger.warning("[account_deletion] profile photo delete failed for user %s: %s",
                       user_id, type(_photo_err).__name__)
        counts["profile_photo_files"] = "failed"

    # users — the account record itself, matched by its own "id" field
    # (this codebase's primary key everywhere, not Mongo's _id).
    user_result = await db.users.delete_one({"id": user_id})
    counts["users"] = user_result.deleted_count

    # The Firebase sign-in record (email + password / Google). Without this
    # the person could not sign up again with the same email after deletion.
    fb = await delete_firebase_sign_in(_acct.get("firebase_uid"))
    if fb != "none":
        counts["firebase_sign_in"] = fb

    logger.info(f"[account_deletion] hard-deleted user {user_id}: {counts}")
    return counts


# ── Firebase sign-in record ──────────────────────────────────────────────────

async def delete_firebase_sign_in(firebase_uid) -> str:
    """Best effort: delete the Firebase Authentication user with the server's
    Firebase service account. Returns deleted | none | not_set_up | failed:<x>.
    Never raises: a Firebase hiccup must not stop the DHARA delete."""
    if not firebase_uid:
        return "none"
    project_id = (os.environ.get("FIREBASE_PROJECT_ID") or "").strip()
    try:
        from push import _service_account_info
        info = _service_account_info()
        if not info or not project_id:
            return "not_set_up"
        import asyncio
        import httpx
        from google.oauth2 import service_account
        from google.auth.transport.requests import Request as _GReq
        creds = service_account.Credentials.from_service_account_info(
            info, scopes=["https://www.googleapis.com/auth/identitytoolkit",
                          "https://www.googleapis.com/auth/cloud-platform"])
        await asyncio.to_thread(creds.refresh, _GReq())
        async with httpx.AsyncClient(timeout=15) as client:
            r = await client.post(
                f"https://identitytoolkit.googleapis.com/v1/projects/{project_id}/accounts:delete",
                headers={"Authorization": f"Bearer {creds.token}"},
                json={"localId": firebase_uid},
            )
        if r.status_code < 400:
            return "deleted"
        if "USER_NOT_FOUND" in r.text:
            return "none"
        logger.warning("[account_deletion] firebase delete failed: HTTP %s", r.status_code)
        return f"failed:{r.status_code}"
    except Exception as e:
        logger.warning("[account_deletion] firebase delete failed: %s", type(e).__name__)
        return f"failed:{type(e).__name__}"


# ── 30-day cool-off (17 Dec 2026, Callistus) ─────────────────────────────────
# "Delete account" no longer erases at once. The account is marked, signed out
# everywhere and the person is told (screen + email) that everything is
# deleted after 30 days. Signing in within those 30 days cancels the deletion
# and the account is active again. After 30 days run_due_deletions() erases
# everything, including FIR drafts, stored files and the Firebase sign-in.

COOL_OFF_DAYS = 30
_PENDING_FIELDS = ("deletion_requested_at", "deletion_due_at", "deletion_source", "deletion_claimed_at")


def delete_on_text(due_iso: str) -> str:
    """'16 January 2027' in India time, for screens and emails."""
    try:
        d = datetime.fromisoformat(due_iso).astimezone(timezone(timedelta(hours=5, minutes=30)))
        return f"{d.day} {d.strftime('%B %Y')}"
    except Exception:
        return "in 30 days"


async def _mail(fn_name: str, to: str, lang: str | None = None, **kw) -> None:
    """Best effort: an email problem must never block the delete or sign-in.
    `lang` is needed only once the account itself is gone."""
    if not to or "@" not in to:
        return
    try:
        import mailer
        if not mailer.email_configured():
            return
        subject, html = getattr(mailer, fn_name)(**kw)
        await mailer.send_email(to=to, subject=subject, html=html, **({"lang": lang} if lang else {}))
    except Exception as e:
        logger.warning("[account_deletion] %s email failed: %s", fn_name, type(e).__name__)


async def schedule_deletion(db, user: dict, source: str) -> dict:
    """Start the 30-day cool-off for this account. Signs it out on every
    device (token_version +1) and emails the person the date."""
    now = datetime.now(timezone.utc)
    if user.get("deletion_due_at"):
        due_iso = user["deletion_due_at"]          # already pending: keep the first date
    else:
        due_iso = (now + timedelta(days=COOL_OFF_DAYS)).isoformat()
    await db.users.update_one(
        {"id": user["id"]},
        {"$set": {"deletion_requested_at": user.get("deletion_requested_at") or now.isoformat(),
                  "deletion_due_at": due_iso, "deletion_source": source},
         "$unset": {"deletion_claimed_at": ""},
         "$inc": {"token_version": 1}},
    )
    try:
        from push import unregister_device
        await unregister_device(user["id"])
    except Exception as e:
        logger.warning("[account_deletion] push unregister failed: %s", type(e).__name__)
    when = delete_on_text(due_iso)
    await _mail("account_deletion_scheduled_email", user.get("email", ""),
                name=user.get("name") or "", delete_on=when, days=COOL_OFF_DAYS)
    logger.info("[account_deletion] deletion scheduled for user %s on %s (%s)", user["id"], due_iso, source)
    return {"scheduled": True, "delete_on": due_iso, "delete_on_text": when, "days": COOL_OFF_DAYS}


async def cancel_deletion_if_pending(db, user: dict) -> tuple[dict, bool]:
    """Called after every successful sign-in. A sign-in during the cool-off
    cancels the deletion and the account is active again. Returns
    (user without the pending fields, restored?)."""
    if not user or not user.get("deletion_due_at"):
        return user, False
    now_iso = datetime.now(timezone.utc).isoformat()
    r = await db.users.update_one(
        {"id": user["id"], "deletion_due_at": {"$exists": True}},
        {"$unset": {f: "" for f in _PENDING_FIELDS}, "$set": {"deletion_cancelled_at": now_iso}},
    )
    clean = {k: v for k, v in user.items() if k not in _PENDING_FIELDS}
    if not r.modified_count:
        return clean, False
    await _mail("account_deletion_cancelled_email", user.get("email", ""), name=user.get("name") or "")
    logger.info("[account_deletion] sign-in cancelled the deletion of user %s", user["id"])
    return clean, True


async def run_due_deletions(db, now: datetime | None = None, limit: int = 200) -> int:
    """Erase every account whose 30 days are over. Safe to run from more than
    one worker: each account is claimed first. Returns how many were erased."""
    now = now or datetime.now(timezone.utc)
    stale_claim = (now - timedelta(hours=1)).isoformat()
    done = 0
    for _ in range(limit):
        user = await db.users.find_one_and_update(
            {"deletion_due_at": {"$lte": now.isoformat()},
             "$or": [{"deletion_claimed_at": {"$exists": False}},
                     {"deletion_claimed_at": {"$lt": stale_claim}}]},
            {"$set": {"deletion_claimed_at": now.isoformat()}},
            projection={"_id": 0, "id": 1, "email": 1, "name": 1, "language": 1},
        )
        if not user:
            break
        try:
            await hard_delete_user(db, user["id"], keep_fir_grace=False)
            try:
                from push import unregister_device
                await unregister_device(user["id"])
            except Exception:
                pass
            await _mail("account_deleted_email", user.get("email", ""), lang=user.get("language"),
                        name=user.get("name") or "")
            done += 1
        except Exception as e:
            logger.warning("[account_deletion] scheduled delete failed for %s: %s", user["id"], type(e).__name__)
    if done:
        logger.info("[account_deletion] erased %s account(s) after the 30-day cool-off", done)
    return done


async def run_due_deletions_loop(db, every_seconds: int = 3600) -> None:
    import asyncio
    while True:
        try:
            await run_due_deletions(db)
        except Exception:
            logger.exception("[account_deletion] cool-off sweep error")
        await asyncio.sleep(every_seconds)
