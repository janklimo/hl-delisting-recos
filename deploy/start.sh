#!/bin/bash
# Web server + daily snapshot scheduler on one machine (the Fly volume attaches to one machine).
set -e
mkdir -p "$HL_OUT_DIR/history" "$HL_CACHE_DIR"
python -m hl_delisting.scheduler &
caddy run --config /etc/caddy/Caddyfile --adapter caddyfile &
# If either process dies, exit so Fly restarts the machine.
wait -n
exit 1
