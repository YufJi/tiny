import {
  DesktopSkylineWorkerHost,
  type SkylineSceneStyleInput,
  type SkylineWorkerCommand,
} from './skyline-session.js'
import { DesktopWorkletVmEvaluator } from './worklet-vm.js'

export {
  DesktopSkylineWorkerHost,
  DesktopWorkletVmEvaluator,
  type SkylineSceneStyleInput,
  type SkylineWorkerCommand,
}

const parentPort = (process as unknown as {
  parentPort?: {
    on(event: 'message', listener: (e: { data: SkylineWorkerCommand & { rpcId?: number } }) => void): void
    postMessage(msg: unknown): void
  }
}).parentPort

if (parentPort) {
  const host = new DesktopSkylineWorkerHost((notice) => {
    parentPort.postMessage({ type: 'frameReady', notice })
  })
  const pollTimer = setInterval(() => {
    host.pollSharedFrameNotice()
  }, 16)
  pollTimer.unref?.()

  parentPort.on('message', (event) => {
    const cmd = event.data
    const rpcId = cmd.rpcId
    if (cmd.type === 'inspectPoint') {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: host.inspectPoint(cmd.pageId, cmd.x, cmd.y) })
      return
    }
    if (cmd.type === 'applyScene') {
      parentPort.postMessage({
        type: 'rpcReply',
        rpcId,
        result: { ok: host.applyScene(cmd.pageId, cmd.styles, cmd.opsJson) },
      })
      return
    }
    if (cmd.type === 'drainEvents') {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: host.drainEvents() })
      return
    }
    if (cmd.type === 'drainSlivers') {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: host.drainSliverRequests() })
      return
    }
    if (cmd.type === 'dispose') {
      clearInterval(pollTimer)
    }
    const info = host.handleCommand(cmd)
    if (rpcId !== undefined) {
      parentPort.postMessage({ type: 'rpcReply', rpcId, result: info })
    }
  })
}
