import { FACILITATOR_TABS } from '../../lib/navigation';
import React, { useMemo } from 'react';
import { User } from '../../lib/types';
import { NAV_ICON } from '../ui/navIcons';
import { AppShell, type ShellGroup, type ShellLive } from '../ui/AppShell';
import { ProfileMenu, type AccountPanel } from '../common/ProfileMenu';
import { NotificationBell } from '../common/NotificationBell';

interface AdminLayoutProps {
  currentUser: User;
  activeTab: string;
  routeKey: string;
  onTabChange: (tab: string) => void;
  onNotificationNavigate?: (tab: string, entityId?: string) => void;
  onExitToSpectator: () => void;
  onLogout?: () => void;
  onOpenAccountPanel: (panel: AccountPanel) => void;
  openReportsCount: number;
  /** Live matches for the rail's "Live now" list. */
  live?: ShellLive[];
  children: React.ReactNode;
}

export const AdminLayout: React.FC<AdminLayoutProps> = ({
  currentUser, activeTab, routeKey, onTabChange, onNotificationNavigate, onExitToSpectator, onLogout, onOpenAccountPanel, openReportsCount, live = [], children,
}) => {
  // Invited facilitators see Fair play check and their own account pages only.
  const facilitator = currentUser.role === 'facilitator';
  const groups = useMemo<ShellGroup[]>(() => ([
    { label: 'Events', items: [
      { id: 'overview', label: 'Overview', icon: NAV_ICON.overview, keywords: 'home dashboard schedule' },
      { id: 'teams', label: 'Teams', title: 'Teams', icon: NAV_ICON.teams, keywords: 'roster players logo college photo registration' },
      { id: 'bracket-studio', label: 'Brackets', title: 'Bracket Studio', icon: NAV_ICON.brackets, keywords: 'create publish tournament' },
      { id: 'schedule', label: 'Schedule', title: 'Match schedule', icon: NAV_ICON.schedule, keywords: 'schedule calendar dates match times' },
    ] },
    { label: 'Media', items: [
      { id: 'live-stream', label: 'Broadcast', title: 'Broadcast desk', icon: NAV_ICON.broadcast, keywords: 'stream youtube facebook live' },
    ] },
    { label: 'Manage', items: [
      { id: 'users', label: 'Users', icon: NAV_ICON.users, keywords: 'people accounts roles' },
      { id: 'games', label: 'Games', title: 'Game catalog', icon: NAV_ICON.games, keywords: 'categories titles' },
      { id: 'reports', label: 'Reports', title: 'Community reports', icon: NAV_ICON.reports, badge: { kind: 'count', value: openReportsCount }, keywords: 'issues flags match cases appeals evidence' },
      { id: 'logs', label: 'Logs', title: 'System log', icon: NAV_ICON.logs, keywords: 'activity audit history events what happened' },
      { id: 'match-monitor', label: 'Fair play', title: 'Fair play check', icon: NAV_ICON.fairPlay, keywords: 'fair play check anti-cheat monitor live player screens check-in code device scan pairing qr phone cheating prism' },
    ] },
    { label: 'Account', items: [
      { id: 'ai-assistant', label: 'Assistant', title: 'Arena AI', icon: NAV_ICON.assistant, keywords: 'assistant ask' },
      { id: 'support', label: 'Help', title: 'Support', icon: NAV_ICON.help, keywords: 'help faq' },
      { id: 'settings', label: 'Settings', icon: NAV_ICON.settings, keywords: 'profile preferences account' },
    ] },
  ] as ShellGroup[]).map(group => facilitator ? { ...group, items: group.items.filter(item => FACILITATOR_TABS.includes(item.id)) } : group)
    .filter(group => group.items.length), [openReportsCount, facilitator]);

  const profile = (placement: 'above' | 'below') => <ProfileMenu user={currentUser} placement={placement} onOpenPanel={onOpenAccountPanel}
    onSwitch={onExitToSpectator} switchLabel="Viewer" onLogout={onLogout} />;

  return <AppShell workspace="admin" context={facilitator ? 'Facilitator' : 'Admin'} groups={groups} live={live} navLabel="Admin navigation" isActive={id => id === activeTab} onNavigate={onTabChange}
    mobileTabs={facilitator ? ['match-monitor'] : ['overview', 'bracket-studio', 'live-stream', 'schedule']} pageKey={activeTab}
    routeKey={routeKey} pageTitle={(item => item?.title || item?.label)(groups.flatMap(group => group.items).find(item => item.id === activeTab)) || 'Overview'}
    fullBleed={activeTab === 'ai-assistant'} widePage={['schedule', 'bracket-studio', 'live-stream'].includes(activeTab)}
    actions={<><NotificationBell staff={!facilitator} onNavigate={onNotificationNavigate || onTabChange} />{profile('below')}</>}>
    {children}
  </AppShell>;
};
