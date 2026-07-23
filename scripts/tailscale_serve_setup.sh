#!/usr/bin/env bash
set -euo pipefail

project_root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
run_dir="$project_root/.run"
state_file="$run_dir/tailscale-serve-omnplanning.env"
pid_file="$run_dir/omnplanning.pid"
log_file="$run_dir/omnplanning.log"
lock_file="$run_dir/tailscale-serve.lock"
unit_suffix="$(printf '%s' "$project_root" | sha256sum | cut -c1-12)"
unit_name="omnplanning-tailnet-$unit_suffix.service"

local_host="127.0.0.1"
local_port="${OMNPLANNING_PORT:-5175}"
preferred_https_port="${TS_SERVE_HTTPS_PORT:-15434}"
fallback_https_port="${TS_SERVE_HTTPS_FALLBACK_PORT:-25434}"
database_path="${OMNPLANNING_DB:-$project_root/.omnplanning/omnplanning-v2.db}"

mkdir -p "$run_dir" "$(dirname "$database_path")"
exec 9>"$lock_file"
if ! flock -n 9; then
  echo "Another Omnplanning Tailscale Serve operation is already running." >&2
  exit 1
fi

for command_name in tailscale jq curl flock ss sha256sum; do
  if ! command -v "$command_name" >/dev/null 2>&1; then
    echo "Required command not found: $command_name" >&2
    exit 2
  fi
done

valid_port() {
  [[ "$1" =~ ^[0-9]+$ ]] && (( "$1" >= 1 && "$1" <= 65535 ))
}

if ! valid_port "$local_port" || ! valid_port "$preferred_https_port" || ! valid_port "$fallback_https_port"; then
  echo "Ports must be integers between 1 and 65535." >&2
  exit 2
fi

find_node_24() {
  local candidate version major npm_cache
  local -a candidates=()
  [[ -n "${OMNPLANNING_NODE_BIN:-}" ]] && candidates+=("$OMNPLANNING_NODE_BIN")
  command -v node >/dev/null 2>&1 && candidates+=("$(command -v node)")
  candidates+=("/usr/local/bin/node" "/usr/bin/node")
  npm_cache="$(/usr/bin/node /usr/bin/npm config get cache 2>/dev/null || true)"
  if [[ -d "$npm_cache/_npx" ]]; then
    while IFS= read -r candidate; do candidates+=("$candidate"); done < <(
      find "$npm_cache/_npx" -path '*/node_modules/node/bin/node' -type f -perm -u+x 2>/dev/null | sort -r
    )
  fi
  for candidate in "${candidates[@]}"; do
    [[ -x "$candidate" ]] || continue
    version="$("$candidate" --version 2>/dev/null || true)"
    major="${version#v}"; major="${major%%.*}"
    if [[ "$major" =~ ^[0-9]+$ ]] && (( major >= 24 )); then
      printf '%s\n' "$candidate"
      return 0
    fi
  done
  echo "Node.js 24+ was not found. Set OMNPLANNING_NODE_BIN to a Node 24 executable." >&2
  return 1
}

node_bin="$(find_node_24)"
export PATH="$(dirname "$node_bin"):$PATH"
user_runtime_dir="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"

systemd_user_available() {
  command -v systemctl >/dev/null 2>&1 \
    && command -v systemd-run >/dev/null 2>&1 \
    && [[ -d "$user_runtime_dir" ]] \
    && XDG_RUNTIME_DIR="$user_runtime_dir" systemctl --user show-environment >/dev/null 2>&1
}

user_systemctl() {
  XDG_RUNTIME_DIR="$user_runtime_dir" systemctl --user "$@"
}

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

tailscale_dns="$(tailscale status --json | jq -r '.Self.DNSName // empty' | sed 's/\.$//')"
if [[ -z "$tailscale_dns" ]]; then
  echo "This machine has no Tailscale DNS name. Confirm tailscaled is running and logged in." >&2
  exit 2
fi

local_target="http://$local_host:$local_port"

proxy_for_port() {
  ts serve status --json | jq -r --arg host "$tailscale_dns" --arg port "$1" \
    '.Web[($host + ":" + $port)].Handlers["/"].Proxy // empty'
}

port_available() {
  local current
  current="$(proxy_for_port "$1")"
  [[ -z "$current" || "$current" == "$local_target" ]]
}

https_port=""
for candidate in "$preferred_https_port" "$fallback_https_port"; do
  if port_available "$candidate"; then
    https_port="$candidate"
    break
  fi
done
if [[ -z "$https_port" ]]; then
  echo "Neither HTTPS port $preferred_https_port nor $fallback_https_port is available; existing mappings were not changed." >&2
  exit 2
fi

tailnet_origin="https://$tailscale_dns:$https_port"
tailnet_url="$tailnet_origin/"
server_started=0
mapping_changed=0

managed_pid_is_alive() {
  local pid="$1"
  [[ "$pid" =~ ^[0-9]+$ ]] || return 1
  kill -0 "$pid" 2>/dev/null || return 1
  [[ -r "/proc/$pid/cmdline" ]] || return 1
  tr '\0' ' ' <"/proc/$pid/cmdline" | grep -Fq "$project_root/dist/src/server.js"
}

stop_managed_server() {
  local pid
  if systemd_user_available; then
    user_systemctl stop "$unit_name" >/dev/null 2>&1 || true
    for _ in {1..40}; do
      [[ "$(user_systemctl show "$unit_name" --property=LoadState --value 2>/dev/null || true)" == "not-found" ]] && break
      sleep 0.1
    done
    user_systemctl reset-failed "$unit_name" >/dev/null 2>&1 || true
  fi
  [[ -f "$pid_file" ]] || return 0
  pid="$(<"$pid_file")"
  if managed_pid_is_alive "$pid"; then
    kill "$pid"
    for _ in {1..40}; do
      kill -0 "$pid" 2>/dev/null || break
      sleep 0.1
    done
    kill -0 "$pid" 2>/dev/null && kill -KILL "$pid"
  fi
  rm -f "$pid_file"
}

cleanup_on_error() {
  local exit_code=$?
  if (( exit_code != 0 )); then
    (( server_started == 1 )) && stop_managed_server
    if (( mapping_changed == 1 )) && [[ "$(proxy_for_port "$https_port")" == "$local_target" ]]; then
      ts serve --https="$https_port" off >/dev/null 2>&1 || true
    fi
    echo "Omnplanning tailnet startup failed; no partial managed server was left running." >&2
  fi
  exit "$exit_code"
}
trap cleanup_on_error EXIT

echo "Building Omnplanning with $("$node_bin" --version)…"
(
  cd "$project_root"
  "$node_bin" /usr/bin/npm run build
)

stop_managed_server
if ss -H -ltn "sport = :$local_port" | grep -q .; then
  echo "Local port $local_port is already used by an unmanaged process; nothing was stopped." >&2
  exit 2
fi

echo "Starting production server on $local_target…"
launch_mode="process"
if systemd_user_available; then
  : >"$log_file"
  XDG_RUNTIME_DIR="$user_runtime_dir" systemd-run --user \
    --unit="${unit_name%.service}" \
    --collect \
    --working-directory="$project_root" \
    --property=Restart=on-failure \
    --property=RestartSec=2s \
    --property="StandardOutput=append:$log_file" \
    --property="StandardError=append:$log_file" \
    --setenv=NODE_ENV=production \
    --setenv="OMNPLANNING_HOST=$local_host" \
    --setenv="PORT=$local_port" \
    --setenv="OMNPLANNING_DB=$database_path" \
    --setenv="OMNPLANNING_TRUSTED_ORIGINS=$tailnet_origin" \
    "$node_bin" "$project_root/dist/src/server.js" >/dev/null
  server_pid="$(user_systemctl show "$unit_name" --property=MainPID --value)"
  launch_mode="systemd"
else
  nohup env \
    NODE_ENV=production \
    OMNPLANNING_HOST="$local_host" \
    PORT="$local_port" \
    OMNPLANNING_DB="$database_path" \
    OMNPLANNING_TRUSTED_ORIGINS="$tailnet_origin" \
    "$node_bin" "$project_root/dist/src/server.js" >>"$log_file" 2>&1 &
  server_pid=$!
fi
printf '%s\n' "$server_pid" >"$pid_file"
server_started=1

for _ in {1..100}; do
  if curl --fail --silent --max-time 1 "$local_target/api/health" >/dev/null 2>&1; then
    break
  fi
  if ! managed_pid_is_alive "$server_pid"; then
    echo "The production server exited during startup. See $log_file" >&2
    exit 1
  fi
  sleep 0.1
done
curl --fail --silent --show-error --max-time 2 "$local_target/api/health" >/dev/null

if [[ "$(proxy_for_port "$https_port")" != "$local_target" ]]; then
  echo "Configuring the dedicated tailnet HTTPS mapping…"
  ts serve --yes --bg --https="$https_port" "$local_target" >/dev/null
  mapping_changed=1
fi

curl --fail --silent --show-error --max-time 10 "$tailnet_url/api/health" >/dev/null

{
  printf 'TS_SERVE_DNS=%q\n' "$tailscale_dns"
  printf 'TS_SERVE_LOCAL_TARGET=%q\n' "$local_target"
  printf 'TS_SERVE_LOCAL_PORT=%q\n' "$local_port"
  printf 'TS_SERVE_HTTPS_PORT=%q\n' "$https_port"
  printf 'TS_SERVE_URL=%q\n' "$tailnet_url"
  printf 'OMNPLANNING_PID=%q\n' "$server_pid"
  printf 'OMNPLANNING_DB=%q\n' "$database_path"
  printf 'OMNPLANNING_LAUNCH_MODE=%q\n' "$launch_mode"
  printf 'OMNPLANNING_SYSTEMD_UNIT=%q\n' "$unit_name"
} >"$state_file"

trap - EXIT
echo
echo "Omnplanning is ready."
echo "  Web GUI: $tailnet_url"
echo "  Local target: $local_target"
echo "  Database: $database_path"
echo "  Log: $log_file"
echo "  Launcher: $launch_mode"
echo
echo "Status: npm run tailscale:status"
echo "Stop:   npm run tailscale:off"
