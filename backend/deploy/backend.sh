#!/bin/bash
# Start / stop / status for the test backend.   Usage: backend.sh start|stop|restart|status|ensure
APPS="$HOME/apps"; BACKEND="$(cd "$(dirname "$0")/.." && pwd)"
PORT="${DHARA_PORT:-8011}"; PIDFILE="$APPS/backend.pid"; LOG="$APPS/backend.log"
running() { [ -f "$PIDFILE" ] && kill -0 "$(cat "$PIDFILE")" 2>/dev/null; }
start() {
  if running; then echo "already running (pid $(cat "$PIDFILE"))"; return; fi
  cd "$BACKEND" || exit 1
  nohup "$APPS/venv/bin/python" -m uvicorn server:app --host 127.0.0.1 --port "$PORT" --workers 1 >> "$LOG" 2>&1 &
  echo $! > "$PIDFILE"; echo "started (pid $!)"
}
stop() { if running; then kill "$(cat "$PIDFILE")"; sleep 2; running && kill -9 "$(cat "$PIDFILE")"; echo stopped; else echo "not running"; fi; rm -f "$PIDFILE"; }
case "$1" in
  start) start;; stop) stop;; restart) stop; start;;
  ensure) running || start;;
  status) if running; then echo "running (pid $(cat "$PIDFILE")) on 127.0.0.1:$PORT"; else echo "not running"; fi;;
  *) echo "usage: $0 start|stop|restart|status|ensure"; exit 1;;
esac
