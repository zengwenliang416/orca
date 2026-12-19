import { expect, it } from 'vitest'
import { createPanelMessageBudget } from '../../../../../shared/plugins/frames/plugin-panel-message-budget'
import { createPluginFrameLanes, pluginFrameLaneFor } from './plugin-frame-host-lanes'

const IMAGE_BYTES = 5 * 1024 * 1024

function stageRequest(id: number) {
  return {
    kind: 'req',
    id,
    method: 'bots.stageAnswerImage',
    params: { name: 'a.png', mimeType: 'image/png', data: new ArrayBuffer(IMAGE_BYTES) }
  }
}

it('carries a 5 MiB staged image on its own lane, which the 64 KiB shared lane refuses, at 8 per 10 seconds', () => {
  const lanes = createPluginFrameLanes()
  const shared = createPanelMessageBudget()
  const lane = pluginFrameLaneFor(stageRequest(1), lanes, shared)
  expect(lane).toBe(lanes.stageImage)
  expect(shared.admit(0, IMAGE_BYTES + 200)).toBe('oversized')

  for (let index = 0; index < 8; index++) {
    expect(lane.admit(index, IMAGE_BYTES + 200)).toBeNull()
  }
  expect(lane.admit(9, IMAGE_BYTES + 200)).toBe('rate_limited')
  expect(lane.admit(10_000, IMAGE_BYTES + 200)).toBeNull()
  expect(lane.admit(10_001, IMAGE_BYTES + 8192)).toBe('oversized')
  // Other requests keep the shared lane.
  expect(pluginFrameLaneFor({ kind: 'req', id: 2, method: 'plugin.request' }, lanes, shared)).toBe(
    shared
  )
})
