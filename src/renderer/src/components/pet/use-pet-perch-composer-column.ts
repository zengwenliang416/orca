import { useContext, useEffect, useRef, type RefObject } from 'react'
import { autoUpdate } from '@floating-ui/dom'
import { useAppStoreKey } from '@/store/use-app-store-keys'
import { appStoreActions } from '@/store/actions'
import {
  PET_PERCH_OBSTACLE_SELECTOR,
  composerStackPerchEdge,
  perchObstacles
} from './pet-composer-perch'
import { NativeChatFocusedSurfaceRootContext } from '../native-chat/native-chat-focused-surface-root'

/** Returns the ref for the composer's column (its notices, joined card and box). While perching is on, `enabled` and
 *  the column's chat surface is the focused pane, keeps the top edge of the composer's stack (the column plus its
 *  dock's tray rows) registered under `paneKey` while the dock shows it; removes it when any of those turns off or on
 *  unmount. It re-reads the edge when the column or its pane root resizes, when an ancestor such as the dock scrolls,
 *  and when the column moves without resizing, e.g. a pane reorder. */
export function usePetPerchComposerColumn(
  enabled: boolean,
  paneKey: string
): RefObject<HTMLDivElement | null> {
  const column = useRef<HTMLDivElement>(null)
  const focusedRoot = useContext(NativeChatFocusedSurfaceRootContext)
  const surfaceRoot = enabled ? focusedRoot : null
  const perchOn = useAppStoreKey('petPerchOnComposer')
  useEffect(() => {
    const element = column.current
    if (!perchOn || !surfaceRoot || !element) {
      return
    }
    const dock = element.closest<HTMLElement>('[data-native-chat-dock]')
    const tray = dock?.querySelector<HTMLElement>('[data-native-chat-composer-tray-column]') ?? null
    // Floating pills and buttons above the composer live in this chat's root, some through portals into it.
    const chatRoot = element.closest<HTMLElement>('[data-native-chat-root]')
    const report = (): void => {
      const edge = composerStackPerchEdge(
        element.getBoundingClientRect(),
        tray ? tray.getBoundingClientRect() : null,
        dock ? dock.getBoundingClientRect() : null
      )
      const floating = chatRoot
        ? Array.from(chatRoot.querySelectorAll(PET_PERCH_OBSTACLE_SELECTOR), (node) =>
            node.getBoundingClientRect()
          )
        : []
      appStoreActions.setPetPerchComposerRect(
        paneKey,
        edge && { ...edge, obstacles: perchObstacles(edge, floating) }
      )
    }
    const stopTracking = autoUpdate(element, surfaceRoot.current, report)
    const trayObserver = new ResizeObserver(report)
    if (tray) {
      trayObserver.observe(tray)
    }
    // A pill appearing, going or changing its text moves the obstacles without moving the composer.
    let pending = 0
    const floatingObserver = new MutationObserver(() => {
      if (pending === 0) {
        pending = requestAnimationFrame(() => {
          pending = 0
          report()
        })
      }
    })
    if (chatRoot) {
      floatingObserver.observe(chatRoot, { childList: true, subtree: true, characterData: true })
    }
    return () => {
      stopTracking()
      trayObserver.disconnect()
      floatingObserver.disconnect()
      cancelAnimationFrame(pending)
      appStoreActions.setPetPerchComposerRect(paneKey, null)
    }
  }, [perchOn, surfaceRoot, paneKey])
  return column
}
