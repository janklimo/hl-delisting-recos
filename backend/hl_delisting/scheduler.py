"""Long-running daily scheduler for the container: snapshot on boot if today's is missing,
then every day at RUN_AT_UTC. Runs the pipeline in a subprocess so a crash can't kill the loop."""

from __future__ import annotations

import datetime as dt
import os
import subprocess
import sys
import time
from pathlib import Path

RUN_AT = os.environ.get("RUN_AT_UTC", "00:30")
OUT = Path(os.environ.get("HL_OUT_DIR", "/data/public"))


def log(msg: str) -> None:
    print(f"[scheduler {dt.datetime.now(dt.timezone.utc):%Y-%m-%d %H:%M:%S}Z] {msg}", flush=True)


def today() -> str:
    return dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%d")


def run_once() -> bool:
    for attempt in range(1, 4):
        log(f"snapshot {today()} attempt {attempt}")
        rc = subprocess.run([sys.executable, "-m", "hl_delisting"], check=False).returncode
        if rc == 0 and (OUT / "history" / f"{today()}.json").exists():
            log("snapshot ok")
            return True
        log(f"snapshot failed (rc={rc}); retrying in 10 min")
        time.sleep(600)
    return False


def seconds_until_next() -> float:
    h, m = map(int, RUN_AT.split(":"))
    now = dt.datetime.now(dt.timezone.utc)
    nxt = now.replace(hour=h, minute=m, second=0, microsecond=0)
    if nxt <= now:
        nxt += dt.timedelta(days=1)
    return (nxt - now).total_seconds()


def main() -> None:
    if not (OUT / "history" / f"{today()}.json").exists():
        run_once()
    while True:
        wait = seconds_until_next()
        log(f"next run in {wait / 3600:.1f}h at {RUN_AT} UTC")
        time.sleep(wait)
        run_once()


if __name__ == "__main__":
    main()
