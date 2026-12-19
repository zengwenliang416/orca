import { useRef } from 'react'
import { defineFixture } from '../../../component-fixtures/component-fixture'
import { PluginFrameView, type PluginFrameElement } from './plugin-frame-element'

// A sky-like stand-in for a theme's wallpaper, painted behind the shell since the fixture frame is opaque.
const WALLPAPER =
  'linear-gradient(180deg, #4f8fd8 0%, #9cc4ee 38%, #e9f1fb 52%, #b7cfa0 70%, #7a9a5c 100%)'
// A plugin page that has gone translucent, as 流光 does under glass.
const TRANSLUCENT_PAGE =
  '<body style="margin:0;background:transparent;font:13px system-ui;color:#123">' +
  '<div style="padding:12px">Plugin panel: the wallpaper should show through.</div></body>'

function GlassPluginPanel(): React.JSX.Element {
  const frameRef = useRef<PluginFrameElement | null>(null)
  return (
    <div style={{ backgroundImage: WALLPAPER, backgroundSize: 'cover' }}>
      <div className="app-shell-frame flex" data-shell-card="" style={{ height: 320 }}>
        <div className="flex-1" />
        <div data-right-sidebar-panel-column="" className="flex w-[320px] flex-col">
          <div data-right-sidebar-panel-card="" className="flex min-h-0 flex-1 flex-col">
            <PluginFrameView
              frameRef={frameRef}
              guest={null}
              srcDoc={TRANSLUCENT_PAGE}
              name="glass-fixture"
              title="Plugin panel"
              onLoad={() => {}}
            />
          </div>
        </div>
      </div>
    </div>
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
  render: () => <GlassPluginPanel />
})

export const backgroundWithoutGlass = defineFixture({
  width: 720,
  setup: themeBackground(false),
  render: () => <GlassPluginPanel />
})
