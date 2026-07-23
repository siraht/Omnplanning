#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
state_file="$project_root/.run/tailscale-serve-omnplanning.env"
pid_file="$project_root/.run/omnplanning.pid"

if [[ ! -f "$state_file" ]]; then
  echo "Omnplanning has no managed Tailscale Serve state. Run: npm run tailscale:serve" >&2
  exit 1
fi

# The state file is created only by the project setup script and contains shell-safe paths/URLs.
# shellcheck disable=SC1090
source "$state_file"

process_state="stopped"
if [[ "${OMNPLANNING_LAUNCH_MODE:-process}" == "systemd" ]]; then
  user_runtime_dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
  if XDG_RUNTIME_DIR="$user_runtime_dir" systemctl --user is-active --quiet "$OMNPLANNING_SYSTEMD_UNIT"; then
    process_state="running"
  fi
elif [[ -f "$pid_file" ]] && kill -0 "$(<"$pid_file")" 2>/dev/null; then
  process_state="running"
fi

current_proxy="$(tailscale serve status --json | jq -r --arg host "$TS_SERVE_DNS" --arg port "$TS_SERVE_HTTPS_PORT" \
  '.Web[($host + ":" + $port)].Handlers["/"].Proxy // empty')"
mapping_state="missing"
[[ "$current_proxy" == "$TS_SERVE_LOCAL_TARGET" ]] && mapping_state="configured"

health_state="unreachable"
curl --fail --silent --show-error --max-time 2 "$TS_SERVE_LOCAL_TARGET/api/health" >/dev/null 2>&1 && health_state="healthy"

echo "Omnplanning tailnet status"
echo "  URL: $TS_SERVE_URL"
echo "  Launcher: ${OMNPLANNING_LAUNCH_MODE:-process}"
echo "  Process: $process_state"
echo "  Local health: $health_state"
echo "  Serve mapping: $mapping_state"
echo "  Proxy target: ${current_proxy:-none}"

[[ "$process_state" == "running" && "$health_state" == "healthy" && "$mapping_state" == "configured" ]]
