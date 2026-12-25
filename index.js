import { fileURLToPath } from 'node:url'
import { createRpcHandler, RegionScreenshotService, RPC_CHANNEL } from './host/screenshot-service.js'

export const name = 'dsh-region-screenshot'
export const inject = ['connection']

/**
 * Host half: own the local Windows capture helper and expose it on a private
 * authenticated RPC channel.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 */
export function apply(ctx) {
  const helperPath = fileURLToPath(new URL('./native/region-capture.ps1', import.meta.url))
  const service = new RegionScreenshotService({ helperPath })

  ctx.effect(() => async () => {
    await service.dispose()
  }, 'region-screenshot: capture helper')

  ctx.effect(
    () => ctx.connection.rpc.handle(RPC_CHANNEL, createRpcHandler(service)),
    'region-screenshot: rpc',
  )
}
