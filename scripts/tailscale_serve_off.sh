#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
run_dir="$project_root/.run"
state_file="$run_dir/tailscale-serve-omnplanning.env"
pid_file="$run_dir/omnplanning.pid"
lock_file="$run_dir/tailscale-serve.lock"

mkdir -p "$run_dir"
exec 9>"$lock_file"
flock 9

if [[ ! -f "$state_file" ]]; then
  echo "Omnplanning has no managed Tailscale Serve state."
  exit 0
fi

# The state file is created only by the project setup script and contains shell-safe paths/URLs.
# shellcheck disable=SC1090
source "$state_file"

need_sudo_for_serve_config() {
  tailscale serve status 2>&1 | grep -q "Access denied: serve config denied"
}

ts() {
  if [[ "${TS_USE_SUDO:-0}" == "1" ]]; then
    sudo tailscale "$@"
  elif need_sudo_for_serve_config; then
    sudo tailscale "$@"
  else
    tailscale "$@"
  fi
}

current_proxy="$(ts serve status --json | jq -r --arg host "$TS_SERVE_DNS" --arg port "$TS_SERVE_HTTPS_PORT" \
  '.Web[($host + ":" + $port)].Handlers["/"].Proxy // empty')"
if [[ "$current_proxy" == "$TS_SERVE_LOCAL_TARGET" ]]; then
  ts serve --https="$TS_SERVE_HTTPS_PORT" off >/dev/null
  echo "Removed only $TS_SERVE_URL"
elif [[ -n "$current_proxy" ]]; then
  echo "Port $TS_SERVE_HTTPS_PORT now belongs to another target; its mapping was left unchanged." >&2
fi

if [[ "${OMNPLANNING_LAUNCH_MODE:-process}" == "systemd" ]]; then
  user_runtime_dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  XDG_RUNTIME_DIR="$user_runtime_dir" systemctl --user stop "$OMNPLANNING_SYSTEMD_UNIT" >/dev/null 2>&1 || true
  XDG_RUNTIME_DIR="$user_runtime_dir" systemctl --user reset-failed "$OMNPLANNING_SYSTEMD_UNIT" >/dev/null 2>&1 || true
  echo "Stopped the managed Omnplanning server."
elif [[ -f "$pid_file" ]]; then
  pid="$(<"$pid_file")"
  if [[ "$pid" =~ ^[0-9]+$ ]] && kill -0 "$pid" 2>/dev/null && [[ -r "/proc/$pid/cmdline" ]] \
    && tr '\0' ' ' <"/proc/$pid/cmdline" | grep -Fq "$project_root/dist/src/server.js"; then
    kill "$pid"
    for _ in {1..40}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -0 "$pid" 2>/dev/null && kill -KILL "$pid"
    echo "Stopped the managed Omnplanning server."
  fi
fi

rm -f "$pid_file" "$state_file"
