import {
  Activity,
  Bell,
  Files,
  GitBranch,
  House,
  ListChecks,
  MessagesSquare,
  Plug,
  Users,
  Workflow
} from 'lucide-react'
import type { Translate } from '@/i18n/use-translate'
import { AgentSessionHistoryIcon } from './agent-session-history-icon'
import type { ActivityBarItem } from './activity-bar-buttons'

export function getDefaultRightSidebarActivityItems({
  t,
  explorerShortcut,
  sourceControlShortcut,
  portsShortcut,
  isBot = false,
  showsHomeTab = isBot,
  needsYou = 0,
  connectorsNeedingOwner = 0,
  showsPeopleTab = false,
  mondayUnread = null
}: {
  t: Translate
  explorerShortcut: string
  sourceControlShortcut: string
  portsShortcut: string
  isBot?: boolean
  showsHomeTab?: boolean
  needsYou?: number
  connectorsNeedingOwner?: number
  /** The owner's window on the host of a shared-capable agent: who has access, and their workspaces. */
  showsPeopleTab?: boolean
  /** Fork: unread monday notifications; null hides the tab. */
  mondayUnread?: number | null
}): ActivityBarItem[] {
  return [
    {
      id: 'explorer',
      icon: Files,
      title: isBot
        ? t('bots.files.tab', 'Files')
        : t('auto.components.right.sidebar.index.8bc2bbc3a0', 'Explorer'),
      shortcut: explorerShortcut === 'Unassigned' ? '' : explorerShortcut,
      onBotPage: true,
      labeledTab: isBot
    },
    {
      id: 'bot-activity',
      icon: showsHomeTab ? House : Activity,
      title: showsHomeTab ? t('bots.items.tab', 'Home') : t('bots.activity.title', 'Activity'),
      shortcut: '',
      botOnly: true,
      labeledTab: showsHomeTab,
      ...(needsYou > 0
        ? {
            count: needsYou,
            countLabel: t('bots.connectors.needYou', '{{count}} need you', {
              count: needsYou,
              defaultValue_one: '{{count}} needs you'
            })
          }
        : {})
    },
    {
      id: 'bot-connectors',
      icon: Plug,
      title: t('bots.connectors.tab', 'Connectors'),
      shortcut: '',
      botPageOnly: true,
      labeledTab: isBot,
      ...(connectorsNeedingOwner > 0
        ? {
            count: connectorsNeedingOwner,
            countLabel: t('bots.connectors.needYou', '{{count}} need you', {
              count: connectorsNeedingOwner,
              defaultValue_one: '{{count}} needs you'
            })
          }
        : {})
    },
    {
      id: 'bot-chats',
      icon: MessagesSquare,
      title: t('bots.chats.title', 'Chats'),
      shortcut: '',
      botPageOnly: true,
      labeledTab: isBot
    },
    ...(showsPeopleTab
      ? [
          {
            id: 'bot-people' as const,
            icon: Users,
            title: t('bots.people.tab', 'People'),
            shortcut: '',
            botPageOnly: true,
            labeledTab: isBot
          }
        ]
      : []),
    {
      id: 'vault',
      icon: AgentSessionHistoryIcon,
      title: t('auto.components.right.sidebar.index.aiVaultSessionHistory', 'Agents'),
      shortcut: ''
    },
    {
      id: 'workspaces',
      icon: Workflow,
      title: t('auto.components.right.sidebar.index.folderWorkspaces', 'Attached worktrees'),
      shortcut: '',
      folderOnly: true
    },
    {
      id: 'pr-checks',
      icon: ListChecks,
      title: t('auto.components.right.sidebar.index.parentPrChecks', 'PR Checks'),
      shortcut: '',
      folderOnly: true
    },
    {
      id: 'source-control',
      icon: GitBranch,
      title: t('auto.components.right.sidebar.index.0314901467', 'Source Control'),
      shortcut: sourceControlShortcut === 'Unassigned' ? '' : sourceControlShortcut,
      gitOnly: true
    },
    // Fork: Microsoft To Do takes the Checks slot and icon; CI checks stay reachable through
    // their shortcut and PR flows, which still route to the 'checks' panel.
    {
      id: 'todos',
      icon: ListChecks,
      title: t('auto.components.right.sidebar.index.todos', 'To Do'),
      shortcut: ''
    },
    ...mondayNotificationsActivityItem(t, mondayUnread),
    {
      id: 'ports',
      icon: Plug,
      title: t('auto.components.right.sidebar.index.441733b630', 'Ports'),
      shortcut: portsShortcut === 'Unassigned' ? '' : portsShortcut,
      remoteHostOnly: true
    }
  ]
}

// Fork: beside To Do, so monday notifications show without switching to the Monday page.
function mondayNotificationsActivityItem(t: Translate, unread: number | null): ActivityBarItem[] {
  if (unread === null) {
    return []
  }
  return [
    {
      id: 'monday-notifications',
      icon: Bell,
      title: t('auto.components.mondayCalendar.notifications.sidebarTab', 'Monday notifications'),
      shortcut: '',
      ...(unread > 0
        ? {
            count: unread,
            countLabel: t(
              'auto.components.mondayCalendar.notifications.unreadShort',
              '{{value0}} unread',
              {
                value0: unread
              }
            )
          }
        : {})
    }
  ]
}
