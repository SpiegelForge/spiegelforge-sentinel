import { runSimulation } from './engine'
import type { Architecture, SimulationConfiguration } from '../domain/model'

type WorkerRequest =
  | { type: 'run'; architecture: Architecture; configuration: SimulationConfiguration }
  | { type: 'cancel' }

let cancelled = false

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  if (event.data.type === 'cancel') {
    cancelled = true
    return
  }
  if (event.data.type !== 'run') return

  cancelled = false
  try {
    const result = await runSimulation(event.data.architecture, event.data.configuration, {
      isCancelled: () => cancelled,
      onProgress: (progress) => self.postMessage({ type: 'progress', progress }),
    })
    self.postMessage({ type: 'result', result })
  } catch (error) {
    self.postMessage({
      type: 'error',
      message: error instanceof Error ? error.message : 'Simulation could not be completed.',
    })
  }
}
