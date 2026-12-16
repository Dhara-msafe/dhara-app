#!/usr/bin/env python3
"""Keep /opt/dhara/.env in step with AWS Systems Manager Parameter Store.

The settings page is the AWS console: Systems Manager > Parameter Store, region
Mumbai, every setting is one parameter named  /dhara/prod/<SETTING_NAME>.

  settings_sync.py sync     pull changes; if any setting changed, rewrite
                            /opt/dhara/.env and restart the app (rolls back if
                            the app does not come up healthy)
  settings_sync.py upload   one time: copy every line of /opt/dhara/.env INTO
                            Parameter Store (needs a key that may write)
  settings_sync.py verify   compare Parameter Store with /opt/dhara/.env and
                            print NAMES only: same / different / missing
  settings_sync.py status   what the last sync saw (names + versions only)

Values are never printed or logged, only setting names.
Python standard library only; AWS is reached with the official aws-cli Docker
image, so nothing extra is installed on the server.
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import time
from datetime import datetime, timezone

ROOT = os.environ.get("DHARA_ROOT", "/opt/dhara")
ENV_FILE = os.path.join(ROOT, ".env")
CRED_FILE = os.path.join(ROOT, "aws-ssm.env")       # AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY
STATE_FILE = os.path.join(ROOT, "ssm.state.json")   # names + versions last applied
CONF_FILE = os.path.join(ROOT, "deploy.conf")
COMPOSE_DIR = os.environ.get(
    "DHARA_COMPOSE_DIR", os.path.join(ROOT, "app/backend/deploy/lightsail"))
AWS_IMAGE = os.environ.get("DHARA_AWS_IMAGE", "public.ecr.aws/aws-cli/aws-cli:latest")
# For tests: DHARA_AWS_CMD="python3 fake_aws.py" replaces the docker call.
AWS_CMD = os.environ.get("DHARA_AWS_CMD", "")
# The app cannot run without these: a sync that would drop one is refused.
REQUIRED = ("MONGO_URL", "DB_NAME")
NAME_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")
# Names that are plainly not secret are stored readable; everything else is
# stored encrypted (SecureString), so the console hides it until "Show".
PLAIN_RE = re.compile(
    r"(_ENV|_MODE|_PROFILE|_MODEL|_REGION|_LOCATION|_BUCKET|_DOMAIN|_BASE_URL|"
    r"_ENABLED|_LANG|_VERSION|_PROVIDER|_FROM_NAME|_SENDER|_PROJECT|_TOOLS|_CHECK)$"
    r"|^(DB_NAME|PORT|LOG_LEVEL|DEPLOYMENT_ENV|OUTBOUND_MODE|OUTBOUND_PROFILE)$")


def log(msg: str) -> None:
    print(f"{datetime.now(timezone.utc).isoformat(timespec='seconds')} settings: {msg}", flush=True)


def conf() -> dict:
    out = {}
    if os.path.exists(CONF_FILE):
        for line in open(CONF_FILE, encoding="utf-8"):
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.strip().split("=", 1)
                out[k] = v
    return out


def ssm_path() -> str:
    p = conf().get("SSM_PATH", "/dhara/prod/")
    return p if p.endswith("/") else p + "/"


def ssm_region() -> str:
    return conf().get("SSM_REGION", "ap-south-1")


def aws(args: list[str], stdin: str | None = None) -> str:
    """Run one aws-cli call and return its stdout. Raises on failure."""
    if AWS_CMD:
        cmd = AWS_CMD.split() + args
    else:
        cmd = ["docker", "run", "--rm", "-i", "--env-file", CRED_FILE,
               "-e", f"AWS_DEFAULT_REGION={ssm_region()}", AWS_IMAGE] + args
    r = subprocess.run(cmd, input=stdin, capture_output=True, text=True, timeout=180)
    if r.returncode != 0:
        # stderr of aws-cli never holds parameter values
        raise RuntimeError((r.stderr or "aws call failed").strip().splitlines()[-1][:300])
    return r.stdout


def list_params(decrypt: bool) -> dict[str, dict]:
    """{SETTING_NAME: {"version": n, "value": str?}} for everything under the path."""
    args = ["ssm", "get-parameters-by-path", "--path", ssm_path(), "--recursive",
            "--output", "json", "--region", ssm_region()]
    args.append("--with-decryption" if decrypt else "--no-with-decryption")
    data = json.loads(aws(args) or "{}")
    out: dict[str, dict] = {}
    for p in data.get("Parameters", []):
        name = p["Name"][len(ssm_path()):]
        if not NAME_RE.match(name):
            log(f"skipped {p['Name']}: not a valid setting name")
            continue
        out[name] = {"version": p.get("Version", 0), "value": p.get("Value", "")}
    return out


def read_env(path: str) -> dict[str, str]:
    """Setting name -> the raw text after '=' (kept exactly, no unquoting)."""
    out: dict[str, str] = {}
    if not os.path.exists(path):
        return out
    for line in open(path, encoding="utf-8"):
        line = line.rstrip("\n").rstrip("\r")
        if not line.strip() or line.lstrip().startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        k = k.strip()
        if k.startswith("export "):
            k = k[7:].strip()
        if NAME_RE.match(k):
            out[k] = v
    return out


def write_env(path: str, values: dict[str, str]) -> None:
    tmp = path + ".new"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write("# Written by settings_sync.py from Parameter Store "
                f"{ssm_path()} . Edit settings in the AWS console, not here.\n")
        for k in sorted(values):
            f.write(f"{k}={values[k]}\n")
    os.replace(tmp, path)


def clean(params: dict[str, dict]) -> dict[str, str]:
    """Values as they go into the .env file; multi-line values cannot be used."""
    out = {}
    for k, p in params.items():
        v = p["value"]
        if v.endswith("\n"):
            v = v.rstrip("\r\n")          # a stray Enter at the end of the box
        if "\n" in v or "\r" in v:
            log(f"skipped {k}: the value has more than one line (put it on one line)")
            continue
        out[k] = v
    return out


def load_state() -> dict:
    try:
        return json.load(open(STATE_FILE, encoding="utf-8"))
    except Exception:
        return {}


def save_state(versions: dict[str, int]) -> None:
    tmp = STATE_FILE + ".new"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump({"path": ssm_path(), "applied_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                   "versions": versions}, f, indent=1, sort_keys=True)
    os.replace(tmp, STATE_FILE)


def compose(*args: str) -> int:
    env = dict(os.environ)
    env.setdefault("DHARA_DOMAIN", conf().get("DHARA_DOMAIN", ":80"))
    cmd = os.environ.get("DHARA_COMPOSE_CMD", "docker compose").split() + list(args)
    return subprocess.run(cmd, cwd=COMPOSE_DIR, env=env).returncode


def backend_healthy(wait_s: int = 240) -> bool:
    probe = os.environ.get("DHARA_HEALTH_CMD")
    deadline = time.time() + wait_s
    while time.time() < deadline:
        if probe:
            if subprocess.run(probe, shell=True).returncode == 0:
                return True
        else:
            r = subprocess.run(["docker", "inspect", "-f", "{{.State.Health.Status}}", "dhara-backend"],
                               capture_output=True, text=True)
            status = r.stdout.strip()
            if status == "healthy":
                return True
        time.sleep(float(os.environ.get("DHARA_HEALTH_POLL", "5")))
    return False


def cmd_sync(force: bool = False) -> int:
    if not os.path.exists(CRED_FILE):
        return 0                           # not set up on this server: stay silent
    if conf().get("SSM_SETTINGS", "off") != "on" and not force:
        return 0                           # set up but not switched on yet
    try:
        seen = list_params(decrypt=False)  # cheap: names + versions, nothing decrypted
    except Exception as e:
        log(f"could not reach Parameter Store ({e}); keeping the current settings")
        return 1
    versions = {k: p["version"] for k, p in seen.items()}
    state = load_state()
    if not force and state.get("path") == ssm_path() and state.get("versions") == versions:
        return 0                           # nothing changed

    try:
        params = list_params(decrypt=True)
    except Exception as e:
        log(f"could not read the settings ({e}); keeping the current settings")
        return 1
    new = clean(params)
    missing = [k for k in REQUIRED if not new.get(k)]
    if missing:
        log(f"REFUSED: Parameter Store has no {', '.join(missing)}; keeping the current settings")
        return 1
    old = read_env(ENV_FILE)
    versions = {k: p["version"] for k, p in params.items()}
    if new == old:
        save_state(versions)
        return 0

    added = sorted(set(new) - set(old))
    removed = sorted(set(old) - set(new))
    changed = sorted(k for k in new if k in old and new[k] != old[k])
    log(f"change found: added {added or '-'}, changed {changed or '-'}, removed {removed or '-'}")
    backup = ENV_FILE + ".before-sync"
    if os.path.exists(ENV_FILE):
        shutil.copy2(ENV_FILE, backup)
        os.chmod(backup, 0o600)
    write_env(ENV_FILE, new)
    if compose("up", "-d", "--force-recreate", "backend") == 0 and backend_healthy():
        save_state(versions)
        log("applied; the app restarted and is healthy")
        return 0

    log("the app did NOT come up healthy with the new settings: putting the old settings back")
    if os.path.exists(backup):
        shutil.copy2(backup, ENV_FILE)
        os.chmod(ENV_FILE, 0o600)
        compose("up", "-d", "--force-recreate", "backend")
        ok = backend_healthy()
        log("old settings restored; app healthy" if ok else "old settings restored; app still not healthy, CHECK NOW")
    # Remember these versions so the same bad change is not retried every few
    # minutes; the next edit in Parameter Store is picked up as usual.
    state_versions = dict(versions)
    save_state(state_versions)
    return 2


def cmd_upload() -> int:
    if not os.path.exists(CRED_FILE):
        log(f"{CRED_FILE} is missing"); return 1
    values = read_env(ENV_FILE)
    if not values:
        log(f"{ENV_FILE} is empty: nothing to upload"); return 1
    try:
        existing = list_params(decrypt=True)
    except Exception as e:
        log(f"could not reach Parameter Store ({e})"); return 1
    done = same = 0
    for k in sorted(values):
        v = values[k]
        if v == "":
            log(f"skipped {k}: empty value (Parameter Store does not keep empty values)")
            continue
        if k in existing and existing[k]["value"] == v:
            same += 1
            continue
        kind = "String" if PLAIN_RE.search(k) else "SecureString"
        body = {"Name": ssm_path() + k, "Value": v, "Type": kind, "Overwrite": True,
                "Tier": "Standard" if len(v.encode()) <= 4096 else "Advanced"}
        try:
            # The value travels on stdin, never on the command line.
            aws(["ssm", "put-parameter", "--region", ssm_region(),
                 "--cli-input-json", "file:///dev/stdin"], stdin=json.dumps(body))
        except Exception as e:
            log(f"FAILED {k}: {e}"); return 1
        done += 1
        log(f"uploaded {k} ({kind})")
        time.sleep(float(os.environ.get("DHARA_UPLOAD_PAUSE", "0.4")))   # stay under the API rate limit
    log(f"upload finished: {done} written, {same} already the same, path {ssm_path()}")
    return 0


def cmd_verify() -> int:
    try:
        params = clean(list_params(decrypt=True))
    except Exception as e:
        log(f"could not reach Parameter Store ({e})"); return 1
    local = read_env(ENV_FILE)
    fp = lambda s: hashlib.sha256(s.encode()).hexdigest()
    same = sorted(k for k in local if k in params and fp(local[k]) == fp(params[k]))
    diff = sorted(k for k in local if k in params and fp(local[k]) != fp(params[k]))
    only_local = sorted(k for k in set(local) - set(params) if local[k] != "")
    only_store = sorted(set(params) - set(local))
    print(f"same ({len(same)}): {' '.join(same) or '-'}")
    print(f"different ({len(diff)}): {' '.join(diff) or '-'}")
    print(f"only on the server ({len(only_local)}): {' '.join(only_local) or '-'}")
    print(f"only in Parameter Store ({len(only_store)}): {' '.join(only_store) or '-'}")
    return 0 if not diff and not only_local else 3


def cmd_status() -> int:
    c = conf()
    print(f"switched on: {c.get('SSM_SETTINGS', 'off')}   path: {ssm_path()}   region: {ssm_region()}")
    print(f"access key file present: {os.path.exists(CRED_FILE)}")
    st = load_state()
    print(f"last applied: {st.get('applied_at', 'never')}   settings: {len(st.get('versions', {}))}")
    for k, v in sorted(st.get("versions", {}).items()):
        print(f"  {k}  (version {v})")
    return 0


def main() -> int:
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "sync":
        return cmd_sync(force="--force" in sys.argv)
    if cmd == "upload":
        return cmd_upload()
    if cmd == "verify":
        return cmd_verify()
    if cmd == "status":
        return cmd_status()
    print(__doc__)
    return 1


if __name__ == "__main__":
    sys.exit(main())
