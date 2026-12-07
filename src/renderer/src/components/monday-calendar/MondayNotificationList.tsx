import { useState } from 'react'
import {
  AppWindow,
  AtSign,
  CheckCheck,
  CircleDot,
  ExternalLink,
  LoaderCircle,
  MessageSquare,
  MessageSquareReply,
  RefreshCw,
  UserPlus,
  type LucideIcon
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { openAppHttpLink } from '@/lib/browser/navigation/app-http-link-open'
import { formatUiRelativeTime } from '@/i18n/relative-time-format'
import { useIntlLocale, useTranslate, type Translate } from '@/i18n/use-translate'
import type {
  MondayMarkNotificationsReadArgs,
  MondayNotification,
  MondayNotificationKind,
  MondayNotificationsState
} from '../../../../shared/monday-notification-types'
import { CalendarIconAction } from '../calendar/CalendarIconAction'
import { describeMondayFailure } from './monday-failure-copy'

const KIND_ICONS: Record<MondayNotificationKind, LucideIcon> = {
  mention: AtSign,
  'thread-reply': MessageSquareReply,
  'owner-added': UserPlus,
  'task-update': MessageSquare,
  'status-change': CircleDot
}

// Why: freshness for a returning user, who opens the list after an idle stretch of slow polling.
const STALE_ON_OPEN_MS = 60_000

function notificationTitle(t: Translate, notification: MondayNotification): string {
  const actor =
    notification.actorName ?? t('auto.components.mondayCalendar.notifications.someone', 'Someone')
  switch (notification.kind) {
    case 'mention':
      return t('auto.components.mondayCalendar.notifications.mention', '{{value0}} mentioned you', {
        value0: actor
      })
    case 'thread-reply':
      return t(
        'auto.components.mondayCalendar.notifications.threadReply',
        '{{value0}} replied in a thread you joined',
        { value0: actor }
      )
    case 'owner-added':
      return t(
        'auto.components.mondayCalendar.notifications.ownerAdded',
        '{{value0}} added you as an owner',
        { value0: actor }
      )
    case 'task-update':
      return t(
        'auto.components.mondayCalendar.notifications.taskUpdate',
        '{{value0}} posted on your task',
        { value0: actor }
      )
    case 'status-change':
      return t(
        'auto.components.mondayCalendar.notifications.statusChange',
        '{{value0}} changed the status of your task',
        { value0: actor }
      )
  }
}

function MondayStatusLabel(props: { label: string; color: string | null }): React.JSX.Element {
  // monday's own label color, like the status cell on the board.
  return (
    <span
      className={cn(
        'inline-flex max-w-full rounded-sm px-2 py-0.5 text-2xs font-medium',
        props.color ? 'text-white' : 'bg-muted text-foreground'
      )}
      style={props.color ? { backgroundColor: props.color } : undefined}
    >
      <span className="truncate">{props.label}</span>
    </span>
  )
}

function NotificationRow(props: {
  notification: MondayNotification
  now: number
  onReveal: () => void
  onOpenInOrcaBrowser: () => void
  onOpenInSystemBrowser: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { notification } = props
  const Icon = KIND_ICONS[notification.kind]
  return (
    <div className="flex items-start gap-1 rounded-md pr-1 focus-within:bg-accent hover:bg-accent">
      <button
        type="button"
        onClick={props.onReveal}
        className="flex min-w-0 flex-1 items-start gap-2.5 py-2 pl-2 text-left focus-visible:outline-none"
      >
        <Icon className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 space-y-1">
          <span className={cn('block text-xs', !notification.read && 'font-medium')}>
            {notificationTitle(t, notification)}
          </span>
          {notification.itemName ? (
            <span className="block truncate text-xs text-muted-foreground">
              {notification.itemName}
            </span>
          ) : null}
          {notification.kind === 'status-change' && notification.excerpt ? (
            <MondayStatusLabel label={notification.excerpt} color={notification.statusColor} />
          ) : notification.excerpt ? (
            <span className="line-clamp-2 text-xs text-muted-foreground">
              {notification.excerpt}
            </span>
          ) : null}
        </span>
        <span className="flex shrink-0 items-center gap-1.5 pt-px">
          {notification.read ? null : (
            <span
              role="img"
              aria-label={t('auto.components.mondayCalendar.notifications.unread', 'Unread')}
              className="size-1.5 rounded-full bg-primary"
            />
          )}
          <span className="text-2xs text-muted-foreground tabular-nums">
            {formatUiRelativeTime(Date.parse(notification.createdAt) - props.now, intlLocale)}
          </span>
        </span>
      </button>
      <div className="flex pt-0.5">
        <CalendarIconAction
          label={t('auto.components.mondayCalendar.item.openInOrcaBrowser', 'Open in Orca browser')}
          onClick={props.onOpenInOrcaBrowser}
        >
          <AppWindow className="text-muted-foreground" />
        </CalendarIconAction>
        <CalendarIconAction
          label={t(
            'auto.components.mondayCalendar.item.openInSystemBrowser',
            'Open in system browser'
          )}
          onClick={props.onOpenInSystemBrowser}
        >
          <ExternalLink className="text-muted-foreground" />
        </CalendarIconAction>
      </div>
    </div>
  )
}

function markRead(args: MondayMarkNotificationsReadArgs): void {
  window.api.monday
    .markNotificationsRead(args)
    .catch((error: unknown) => console.error('Failed to mark monday notifications read:', error))
}

function EmptyState(props: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-8 text-center text-xs text-muted-foreground">
      {props.children}
    </div>
  )
}

/** "Check now", plus `refreshIfStale` for when the list comes into view. */
export function useMondayNotificationRefresh(state: MondayNotificationsState | null): {
  refreshing: boolean
  refresh: () => void
  refreshIfStale: (now: number) => void
} {
  const [refreshing, setRefreshing] = useState(false)
  const refresh = (): void => {
    setRefreshing(true)
    void window.api.monday
      .refreshNotifications()
      .catch((error: unknown) => console.error('Failed to refresh monday notifications:', error))
      .finally(() => setRefreshing(false))
  }
  const refreshIfStale = (now: number): void => {
    if (state?.enabled && now - (state.checkedAt ?? 0) > STALE_ON_OPEN_MS) {
      refresh()
    }
  }
  return { refreshing, refresh, refreshIfStale }
}

/** The bell's popover and the right sidebar's panel: header actions, the list, and when it was checked. */
export function MondayNotificationList(props: {
  variant: 'popover' | 'sidebar'
  title: string
  state: MondayNotificationsState
  /** Relative times are measured from here, so no ticking clock is needed. */
  now: number
  refreshing: boolean
  onRefresh: () => void
  /** Finds the task on the calendar, or opens it in the Orca browser when it isn't there. */
  onReveal: (notification: MondayNotification) => void
  onOpenInOrcaBrowser: (notification: MondayNotification) => void
  onOpenSettings: () => void
  /** Runs before any of the above, e.g. to close the popover. */
  onLeave?: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const { state, now } = props
  const sidebar = props.variant === 'sidebar'

  const openNotification = (
    notification: MondayNotification,
    target: 'calendar' | 'orca-browser' | 'system-browser'
  ): void => {
    props.onLeave?.()
    if (!notification.read) {
      markRead({ ids: [notification.id] })
    }
    if (target === 'calendar') {
      props.onReveal(notification)
    } else if (target === 'orca-browser') {
      props.onOpenInOrcaBrowser(notification)
    } else {
      openAppHttpLink(notification.url, { destination: 'system' })
    }
  }

  return (
    <>
      <div
        className={cn(
          'flex shrink-0 items-center gap-1 border-b border-border',
          sidebar ? 'py-2 pr-2 pl-4' : 'py-1.5 pr-1.5 pl-3'
        )}
      >
        <h2
          className={cn(
            'min-w-0 flex-1 truncate text-sm',
            sidebar ? 'font-medium text-foreground' : 'font-semibold'
          )}
        >
          {props.title}
        </h2>
        {state.enabled ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={state.unreadCount === 0}
              onClick={() => markRead({ all: true })}
            >
              <CheckCheck />
              {t('auto.components.mondayCalendar.notifications.markAllRead', 'Mark all read')}
            </Button>
            <CalendarIconAction
              label={t('auto.components.mondayCalendar.notifications.refresh', 'Check now')}
              disabled={props.refreshing}
              onClick={props.onRefresh}
            >
              <RefreshCw className={cn(props.refreshing && 'animate-spin')} />
            </CalendarIconAction>
          </>
        ) : null}
      </div>
      {!state.enabled ? (
        <EmptyState>
          <p>
            {t(
              'auto.components.mondayCalendar.notifications.chooseRecipient',
              'Choose who you are in monday.com to see your notifications. The API token can belong to someone else.'
            )}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              props.onLeave?.()
              props.onOpenSettings()
            }}
          >
            {t('auto.components.mondayCalendar.toolbar.settings', 'Monday settings')}
          </Button>
        </EmptyState>
      ) : state.notifications.length === 0 ? (
        <EmptyState>
          {state.checkedAt === null && !state.error ? (
            <span className="flex items-center gap-2">
              <LoaderCircle className="size-3.5 animate-spin" />
              {t('auto.components.mondayCalendar.notifications.checking', 'Checking…')}
            </span>
          ) : (
            t(
              'auto.components.mondayCalendar.notifications.empty',
              'No notifications in the last 14 days.'
            )
          )}
        </EmptyState>
      ) : (
        <div
          className={cn(
            'scrollbar-sleek overflow-y-auto p-1',
            sidebar ? 'min-h-0 flex-1' : 'max-h-[26rem]'
          )}
        >
          {state.notifications.map((notification) => (
            <NotificationRow
              key={notification.id}
              notification={notification}
              now={now}
              onReveal={() => openNotification(notification, 'calendar')}
              onOpenInOrcaBrowser={() => openNotification(notification, 'orca-browser')}
              onOpenInSystemBrowser={() => openNotification(notification, 'system-browser')}
            />
          ))}
        </div>
      )}
      {state.enabled && (state.error || state.checkedAt !== null) ? (
        <p
          role={state.error ? 'alert' : undefined}
          className={cn(
            'shrink-0 border-t border-border px-3 py-1.5 text-2xs',
            state.error ? 'text-destructive' : 'text-muted-foreground',
            sidebar && 'mt-auto'
          )}
        >
          {state.error
            ? describeMondayFailure(state.error)
            : t('auto.components.mondayCalendar.notifications.checked', 'Checked {{value0}}', {
                value0: formatUiRelativeTime((state.checkedAt ?? now) - now, intlLocale)
              })}
        </p>
      ) : null}
    </>
  )
}
