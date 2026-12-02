import { runProcess } from '@orca/process-host'
import { quotePosixShell } from '../../shared/shell/launch/shell-argument-quoting'

export const VPN_STATE_DIR = '/var/run/orca-vpn'
export const VPN_MANAGEMENT_SOCKET = `${VPN_STATE_DIR}/management.sock`
export const VPN_PID_FILE = `${VPN_STATE_DIR}/openvpn.pid`
export const OPENVPN_CANDIDATES = ['/opt/homebrew/sbin/openvpn', '/usr/local/sbin/openvpn']

// None of these can run a program, load a module or name a file to read or write.
const ALLOWED_OPTIONS = [
  'client',
  'pull',
  'tls-client',
  'dev',
  'dev-type',
  'proto',
  'remote',
  'remote-random',
  'port',
  'rport',
  'float',
  'nobind',
  'resolv-retry',
  'connect-retry',
  'connect-retry-max',
  'connect-timeout',
  'server-poll-timeout',
  'persist-key',
  'persist-tun',
  'persist-remote-ip',
  'cipher',
  'data-ciphers',
  'data-ciphers-fallback',
  'ncp-ciphers',
  'auth',
  'tls-cipher',
  'tls-ciphersuites',
  'tls-version-min',
  'tls-version-max',
  'tls-timeout',
  'hand-window',
  'reneg-sec',
  'reneg-bytes',
  'replay-window',
  'remote-cert-tls',
  'remote-cert-ku',
  'remote-cert-eku',
  'ns-cert-type',
  'verify-x509-name',
  'key-direction',
  'comp-lzo',
  'compress',
  'allow-compression',
  'keepalive',
  'ping',
  'ping-restart',
  'ping-exit',
  'ping-timer-rem',
  'explicit-exit-notify',
  'topology',
  'tun-mtu',
  'mssfix',
  'fragment',
  'sndbuf',
  'rcvbuf',
  'route',
  'route-nopull',
  'route-delay',
  'route-metric',
  'redirect-gateway',
  'ifconfig-ipv6',
  'block-ipv6',
  'pull-filter',
  'dhcp-option',
  'verb',
  'mute',
  'mute-replay-warnings',
  'auth-nocache'
]

const INLINE_BLOCKS = ['ca', 'cert', 'key', 'tls-auth', 'tls-crypt', 'tls-crypt-v2', 'extra-certs']

/**
 * Runs as root behind the macOS admin prompt, so it re-checks the config it is handed instead
 * of trusting Orca: only ALLOWED_OPTIONS, keys inline, and OpenVPN's own line-splitting rules.
 */
export const VPN_HELPER_SCRIPT = String.raw`set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
LC_ALL=C
export PATH LC_ALL
umask 077
STATE_DIR=${VPN_STATE_DIR}
SOCKET=${VPN_MANAGEMENT_SOCKET}
CONFIG=$STATE_DIR/client.ovpn
PIDFILE=${VPN_PID_FILE}
LOG=$STATE_DIR/openvpn.log

die() {
  echo "$1" >&2
  exit 1
}

check_file() {
  # OpenVPN ends a line's text at a NUL byte but keeps reading the line, so awk could disagree.
  if ! tr -d '\000' < "$1" | cmp -s - "$1"; then
    echo "the profile contains NUL bytes" >&2
    return 1
  fi
  awk '
    BEGIN {
      n = split("${ALLOWED_OPTIONS.join(' ')}", names, " ")
      for (i = 1; i <= n; i++) allowed[names[i]] = 1
      n = split("${INLINE_BLOCKS.join(' ')}", names, " ")
      for (i = 1; i <= n; i++) blocks[names[i]] = 1
      block = ""
      bad = ""
    }
    { sub(/\r$/, "") }
    # OpenVPN reads 255 bytes at a time and parses the rest of a longer line as a new line.
    length($0) > 250 { bad = "line " NR " is longer than 250 characters"; exit }
    block != "" {
      # Same rule as OpenVPN: the first line starting with the end tag closes the block.
      sub(/^[ \t\v\f\r]+/, "")
      if (index($0, "</" block ">") == 1) block = ""
      next
    }
    /^[ \t]*([#;]|$)/ { next }
    /^[ \t]*<[a-z0-9-]+>[ \t]*$/ {
      tag = $0
      gsub(/[ \t<>]/, "", tag)
      if (!(tag in blocks)) { bad = "line " NR ": <" tag "> is not allowed"; exit }
      block = tag
      next
    }
    !($1 in allowed) { bad = "line " NR ": " $1 " is not allowed"; exit }
    ($1 == "dev" || $1 == "dev-type") && $2 !~ /^tun[0-9]*$/ {
      bad = "line " NR ": only tun devices are allowed"
      exit
    }
    END {
      if (bad == "" && block != "") bad = "<" block "> is never closed"
      if (bad != "") { print bad > "/dev/stderr"; exit 1 }
    }
  ' "$1"
}

find_openvpn() {
  for candidate in ${OPENVPN_CANDIDATES.join(' ')}; do
    if [ -x "$candidate" ]; then
      echo "$candidate"
      return 0
    fi
  done
  return 1
}

running_pid() {
  [ -f "$PIDFILE" ] || return 1
  pid=$(cat "$PIDFILE")
  case $pid in
    '' | *[!0-9]*) return 1 ;;
  esac
  # A stale pid file may name an unrelated process by now.
  case $(ps -p "$pid" -o comm= 2>/dev/null || true) in
    openvpn | */openvpn) echo "$pid" ;;
    *) return 1 ;;
  esac
}

stop_tunnel() {
  if pid=$(running_pid); then
    kill "$pid" 2>/dev/null || true
    i=0
    while kill -0 "$pid" 2>/dev/null; do
      i=$((i + 1))
      if [ "$i" -gt 50 ]; then
        kill -9 "$pid" 2>/dev/null || true
        break
      fi
      sleep 0.1
    done
  fi
  rm -f "$PIDFILE" "$SOCKET" "$CONFIG"
}

start_tunnel() {
  case $2 in
    '' | *[!A-Za-z0-9._-]*) die "invalid user name" ;;
  esac
  openvpn=$(find_openvpn) || die "openvpn-missing"
  stop_tunnel
  mkdir -p "$STATE_DIR"
  chown root:wheel "$STATE_DIR"
  chmod 755 "$STATE_DIR"
  cat -- "$1" > "$CONFIG"
  if ! check_file "$CONFIG"; then
    rm -f "$CONFIG"
    exit 4
  fi
  : > "$LOG"
  # The user's to read when a connection fails; it never holds key material at this verbosity.
  chown "$2" "$LOG"
  "$openvpn" --config "$CONFIG" --script-security 1 --dns-updown disable \
    --daemon orca-vpn --writepid "$PIDFILE" --log "$LOG" \
    --management "$SOCKET" unix --management-client-user "$2"
  i=0
  while [ ! -S "$SOCKET" ]; do
    i=$((i + 1))
    if [ "$i" -gt 50 ]; then
      tail -n 20 "$LOG" >&2
      stop_tunnel
      exit 5
    fi
    sleep 0.1
  done
  # OpenVPN has read it; the keys stay only in Orca's encrypted copy.
  rm -f "$CONFIG"
}

[ $# -gt 0 ] || die "usage: check | start CONFIG USER | stop"
case $1 in
  check)
    tmp=$(mktemp)
    trap 'rm -f "$tmp"' EXIT
    cat > "$tmp"
    check_file "$tmp"
    ;;
  start)
    [ $# -eq 3 ] || die "usage: start CONFIG USER"
    [ "$(id -u)" -eq 0 ] || die "start must run as root"
    start_tunnel "$2" "$3"
    ;;
  stop)
    [ "$(id -u)" -eq 0 ] || die "stop must run as root"
    stop_tunnel
    ;;
  *) die "unknown command: $1" ;;
esac
`

function helperArgv(args: string[]): string[] {
  return ['/bin/sh', '-c', VPN_HELPER_SCRIPT, 'orca-vpn-helper', ...args]
}

/** Null when the helper would run the config; otherwise the line it refuses. */
export async function checkVpnConfig(config: string): Promise<string | null> {
  const [program, ...args] = helperArgv(['check'])
  const result = await runProcess({ program, args, input: config, timeoutMs: 10_000 })
  return result.code === 0 ? null : result.stderr.trim() || 'The profile could not be checked'
}

export type AdminRunResult = { ok: true } | { ok: false; cancelled: boolean; message: string }

/** Runs the helper as root behind the standard macOS password prompt. */
export async function runVpnHelperAsAdmin(args: string[], prompt: string): Promise<AdminRunResult> {
  const command = helperArgv(args).map(quotePosixShell).join(' ')
  const result = await runProcess({
    program: '/usr/bin/osascript',
    args: [
      '-e',
      'on run argv',
      '-e',
      'do shell script (item 1 of argv) with prompt (item 2 of argv) with administrator privileges',
      '-e',
      'end run',
      command,
      prompt
    ],
    // Long enough to read the prompt and type a password.
    timeoutMs: 10 * 60_000
  })
  if (result.code === 0) {
    return { ok: true }
  }
  const message = result.stderr
    .trim()
    .replace(/^.*?execution error: /s, '')
    .replace(/ \(-?\d+\)$/, '')
  return { ok: false, cancelled: /\(-128\)\s*$/.test(result.stderr.trim()), message }
}
