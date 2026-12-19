import { useState } from 'react'
import { DndContext } from '@dnd-kit/core'
import { defineFixture } from '../../component-fixtures/component-fixture'
import type { TerminalTab } from '../../../../shared/workspace-layout/terminal-tab-types'
import TabBar from './TabBar'

const WORKSPACE_ID = 'tab-glass-fixture'
const TITLES = ['Main chat', 'Rebuild after the disk frees up', 'Codex review']
// A sky-like stand-in for a theme's wallpaper, painted behind the shell since the fixture frame is opaque.
const WALLPAPER =
  'linear-gradient(180deg, #4f8fd8 0%, #9cc4ee 38%, #e9f1fb 52%, #b7cfa0 70%, #7a9a5c 100%), ' +
  'radial-gradient(circle at 70% 20%, #ffffff 0 6%, transparent 7%)'
const noop = (): void => {}

function GlassChatView(): React.JSX.Element {
  const [activeTabId, setActiveTabId] = useState('tab-0')
  const tabs: TerminalTab[] = TITLES.map((title, index) => ({
    id: `tab-${index}`,
    worktreeId: WORKSPACE_ID,
    ptyId: null,
    title,
    customTitle: null,
    color: null,
    sortOrder: index,
    createdAt: 0,
    launchAgent: 'claude'
  }))
  return (
    <DndContext>
      <div style={{ backgroundImage: WALLPAPER, backgroundSize: 'cover' }}>
        <div className="app-shell-frame" data-shell-card="" style={{ height: 360 }}>
          <div
            data-workspace-shell-content=""
            data-shell-card-below-header=""
            className="flex h-full flex-col"
          >
            <div className="tab-group-canvas flex h-full flex-col">
              <div data-active-chat-surface="" className="flex h-full flex-col">
                <div
                  data-tab-group-strip-id="glass-group"
                  data-shell-top-strip=""
                  className="flex h-(--app-header-height) shrink-0 items-stretch border-b border-sidebar-border"
                >
                  <div className="@container/tab-strip flex h-pill min-w-0 flex-1 self-center overflow-hidden">
                    <TabBar
                      tabs={tabs}
                      activeTabId={activeTabId}
                      activeTabType="terminal"
                      worktreeId={WORKSPACE_ID}
                      groupId="glass-group"
                      expandedPaneByTabId={{}}
                      showAgentLaunchItems={false}
                      onActivate={setActiveTabId}
                      onClose={noop}
                      onCloseOthers={noop}
                      onCloseToRight={noop}
                      onCloseToLeft={noop}
                      onNewTerminalTab={noop}
                      onNewBrowserTab={noop}
                      onSetCustomTitle={noop}
                      onSetTabColor={noop}
                      onTogglePaneExpand={noop}
                    />
                  </div>
                </div>
                <div
                  data-tab-group-body-id="glass-group"
                  data-translucent-tab-body=""
                  className="flex-1 px-6 py-4 text-sm text-foreground"
                >
                  The chat body lets the wallpaper through; the strip above it should too.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </DndContext>
  )
}

function themeBackground(glass: boolean): () => void {
  return () => {
    const root = document.documentElement
    root.dataset.themeBackground = ''
    if (glass) {
      root.dataset.themeGlass = ''
      root.style.setProperty('--orca-theme-glass-tint', '0.6')
      root.style.setProperty('--orca-theme-glass-blur', '12px')
    } else {
      delete root.dataset.themeGlass
    }
  }
}

export const glassOn = defineFixture({
  width: 720,
  setup: themeBackground(true),
  render: () => <GlassChatView />
})

export const backgroundWithoutGlass = defineFixture({
  width: 720,
  setup: themeBackground(false),
  render: () => <GlassChatView />
})
