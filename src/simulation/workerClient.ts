import type { Architecture, SimulationConfiguration, SimulationResult } from '../domain/model'

export interface SimulationProgress {
  processedEvents: number
  scheduledEvents: number
  generatedRequests: number
  simulatedThroughMs: number
}

export interface SimulationTask {
  promise: Promise<SimulationResult>
  cancel: () => void
}

export function startSimulationWorker(
  architecture: Architecture,
  configuration: SimulationConfiguration,
  onProgress: (progress: SimulationProgress) => void,
): SimulationTask {
  const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  let settled = false
  let resolveResult: (result: SimulationResult) => void
  let rejectResult: (reason: Error) => void
  const promise = new Promise<SimulationResult>((resolve, reject) => {
    resolveResult = resolve
    rejectResult = reject
  })
  const cleanup = () => {
    if (settled) return
    settled = true
    worker.terminate()
  }

  worker.onmessage = (event: MessageEvent<{ type: string; progress?: SimulationProgress; result?: SimulationResult; message?: string }>) => {
    if (event.data.type === 'progress' && event.data.progress) {
      onProgress(event.data.progress)
    } else if (event.data.type === 'result' && event.data.result) {
      cleanup()
      resolveResult(event.data.result)
    } else if (event.data.type === 'error') {
      cleanup()
      rejectResult(new Error(event.data.message ?? 'Simulation worker failed.'))
    }
  }
  worker.onerror = (event) => {
    cleanup()
    rejectResult(new Error(event.message || 'Simulation worker failed unexpectedly.'))
  }
  const architectureSnapshot: Architecture = JSON.parse(JSON.stringify(architecture)) as Architecture
  worker.postMessage({ type: 'run', architecture: architectureSnapshot, configuration })

  return {
    promise,
    cancel: () => {
      if (!settled) worker.postMessage({ type: 'cancel' })
    },
  }
}
