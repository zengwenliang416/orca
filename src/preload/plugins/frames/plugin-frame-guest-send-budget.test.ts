import { expect, it } from 'vitest'
import { createPluginFrameSendBudget } from './plugin-frame-guest-send-budget'

const IMAGE_BYTES = 5 * 1024 * 1024

function stageRequest(id: number) {
  return {
    kind: 'req',
    id,
    method: 'bots.stageAnswerImage',
    params: { name: 'a.png', mimeType: 'image/png', data: new ArrayBuffer(IMAGE_BYTES) }
  }
}

it("lets a guest send a 5 MiB staged image that the preload's shared cap would refuse", () => {
  const send = createPluginFrameSendBudget(() => 0)
  expect(send(stageRequest(1))).toBeNull()
  expect(send({ ...stageRequest(2), method: 'plugin.request' })).toEqual({ code: 'too_large' })
  expect(
    send({
      ...stageRequest(3),
      params: { name: 'a.png', mimeType: 'image/png', data: new ArrayBuffer(IMAGE_BYTES + 8192) }
    })
  ).toEqual({ code: 'too_large' })
})
