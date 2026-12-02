import { createConnection, type Socket } from 'node:net'
import type { VpnPhase, VpnStatus } from '../../shared/server-files-vpn-types'
import { VPN_MANAGEMENT_SOCKET } from './server-files-vpn-helper-script'

const LOG_LINES = 12

function phaseOf(state: string): VpnPhase {
  switch (state) {
    case 'CONNECTED':
      return 'connected'
    case 'RECONNECTING':
      return 'reconnecting'
    case 'EXITING':
      return 'disconnected'
    default:
      return 'connecting'
  }
}

/**
 * Follows the running OpenVPN over its management socket. OpenVPN only lets this user connect
 * (--management-client-user), so stopping or reconnecting the root process needs no password.
 */
export class VpnManagement {
  private socket: Socket | null = null
  private pending = ''
  private stopping = false
  private logTimer: ReturnType<typeof setTimeout> | null = null
  private status: VpnStatus = { phase: 'disconnected', tunnelIp: null, log: [], error: null }

  constructor(private readonly onChange: (status: VpnStatus) => void) {}

  current(): VpnStatus {
    return this.status
  }

  attached(): boolean {
    return this.socket !== null
  }

  /** False when no tunnel is running. */
  attach(): Promise<boolean> {
    if (this.socket) {
      return Promise.resolve(true)
    }
    return new Promise((resolve) => {
      const socket = createConnection(VPN_MANAGEMENT_SOCKET)
      socket.setEncoding('utf8')
      socket.once('connect', () => {
        this.socket = socket
        this.pending = ''
        this.stopping = false
        // Replays the history first, so a tunnel started before Orca shows its real state.
        socket.write('state on all\nlog on all\n')
        resolve(true)
      })
      socket.on('data', (chunk: string) => this.receive(chunk))
      socket.on('error', () => {
        if (this.socket !== socket) {
          resolve(false)
        }
      })
      socket.on('close', () => {
        if (this.socket === socket) {
          this.detached()
        }
      })
    })
  }

  /** SIGTERM ends the tunnel; SIGUSR1 reconnects it, e.g. after the Mac wakes. */
  signal(name: 'SIGTERM' | 'SIGUSR1'): boolean {
    if (!this.socket) {
      return false
    }
    if (name === 'SIGTERM') {
      this.stopping = true
    }
    this.socket.write(`signal ${name}\n`)
    return true
  }

  /** The admin prompt is open; a tunnel already running is about to be replaced. */
  beginStart(): void {
    this.stopping = true
    this.update({ phase: 'starting', tunnelIp: null, log: [], error: null })
  }

  /** The prompt was cancelled or the helper failed: show whatever is really running. */
  abortStart(error: string | null): void {
    if (this.socket) {
      this.stopping = false
      this.socket.write('state\n')
      this.update({ error })
      return
    }
    this.update({ phase: 'disconnected', tunnelIp: null, error })
  }

  /** Follows the tunnel the helper just started, dropping the replaced one's socket. */
  async reattach(): Promise<boolean> {
    const old = this.socket
    this.socket = null
    old?.destroy()
    return this.attach()
  }

  waitDetached(timeoutMs: number): Promise<void> {
    const socket = this.socket
    if (!socket) {
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, timeoutMs)
      socket.once('close', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }

  private detached(): void {
    this.socket = null
    if (this.status.phase === 'starting') {
      return
    }
    const unexpected = !this.stopping && this.status.phase !== 'disconnected'
    this.update({
      phase: 'disconnected',
      tunnelIp: null,
      error: unexpected ? (this.status.log.at(-1) ?? 'OpenVPN stopped') : this.status.error
    })
  }

  private receive(chunk: string): void {
    this.pending += chunk
    let end = this.pending.indexOf('\n')
    while (end !== -1) {
      this.line(this.pending.slice(0, end).replace(/\r$/, ''))
      this.pending = this.pending.slice(end + 1)
      end = this.pending.indexOf('\n')
    }
  }

  private line(raw: string): void {
    if (raw.startsWith('>FATAL:')) {
      this.appendLog(raw.slice('>FATAL:'.length))
      return
    }
    const line = raw.replace(/^>(?:STATE|LOG):/, '')
    // State lines name the state in capitals; log lines carry a one-letter flag.
    const state = /^\d+,([A-Z_]{4,}),([^,]*),([^,]*)/.exec(line)
    if (state) {
      this.applyState(state[1], state[2], state[3])
      return
    }
    const log = /^\d+,([A-Z]?),(.*)$/.exec(line)
    // route-nopull refuses every pushed route on purpose; OpenVPN still words that as an error.
    const refusedPush = log?.[2].includes('cannot be used in this context ([PUSH-OPTIONS])')
    if (log && log[1] !== 'D' && !log[2].startsWith('MANAGEMENT:') && !refusedPush) {
      this.appendLog(log[2].trim())
    }
  }

  private applyState(name: string, description: string, localIp: string): void {
    const phase = phaseOf(name)
    if (this.status.phase === 'starting' && phase === 'disconnected') {
      // The tunnel being replaced is exiting; the new one reports in after reattach().
      return
    }
    const exitedOnItsOwn = phase === 'disconnected' && !this.stopping && description !== 'SIGTERM'
    this.update({
      phase,
      tunnelIp: phase === 'connected' ? localIp || null : null,
      error: phase === 'connected' ? null : exitedOnItsOwn ? description : this.status.error
    })
  }

  private appendLog(message: string): void {
    this.status = { ...this.status, log: [...this.status.log, message].slice(-LOG_LINES) }
    // Batched: attaching replays the whole log history at once.
    this.logTimer ??= setTimeout(() => {
      this.logTimer = null
      this.onChange(this.status)
    }, 200)
  }

  private update(patch: Partial<VpnStatus>): void {
    this.status = { ...this.status, ...patch }
    this.onChange(this.status)
  }
}
