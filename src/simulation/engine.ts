import { validateArchitecture, validateSimulationConfiguration } from '../domain/validation'
import type {
  Architecture,
  ComponentMetrics,
  RequestOutcome,
  SimulationConfiguration,
  SimulationMetrics,
  SimulationResult,
} from '../domain/model'
import { getEffectiveScenario } from './scenarios'

export const maximumSimulationEvents = 250_000
export const maximumSimulationRequests = 50_000
export const maximumQueueLength = 10_000

interface SimulationEvent {
  atMs: number
  sequence: number
  kind: 'arrival' | 'finish' | 'timeout'
  requestId?: number
  componentId?: string
  edgeIndex?: number
}

interface RequestState {
  id: number
  createdAtMs: number
  outcome: RequestOutcome | null
  queuedAtMs: number | null
  currentComponentId: string | null
}

interface QueuedRequest {
  requestId: number
  queuedAtMs: number
}

interface RuntimeComponent {
  active: number
  activeStartedAtMs: Map<number, number>
  queue: QueuedRequest[]
  visits: number
  rejected: number
  maximumQueueDepth: number
  queueWaitTotalMs: number
  queueWaitSamples: number
  busyTimeMs: number
}

interface RunOptions {
  maximumEvents?: number
  maximumRequests?: number
  maximumQueueLength?: number
  isCancelled?: () => boolean
  onProgress?: (progress: { processedEvents: number; scheduledEvents: number; generatedRequests: number; simulatedThroughMs: number }) => void
}

class EventHeap {
  private readonly items: SimulationEvent[] = []

  get size(): number {
    return this.items.length
  }

  peek(): SimulationEvent | undefined {
    return this.items[0]
  }

  push(event: SimulationEvent): void {
    this.items.push(event)
    let index = this.items.length - 1
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2)
      if (compareEvents(this.items[parent]!, event) <= 0) break
      this.items[index] = this.items[parent]!
      index = parent
    }
    this.items[index] = event
  }

  pop(): SimulationEvent | undefined {
    const first = this.items[0]
    const last = this.items.pop()
    if (!first || !last || this.items.length === 0) return first
    let index = 0
    while (true) {
      const left = index * 2 + 1
      const right = left + 1
      if (left >= this.items.length) break
      const child = right < this.items.length && compareEvents(this.items[right]!, this.items[left]!) < 0
        ? right
        : left
      if (compareEvents(last, this.items[child]!) <= 0) break
      this.items[index] = this.items[child]!
      index = child
    }
    this.items[index] = last
    return first
  }
}

function compareEvents(left: SimulationEvent, right: SimulationEvent): number {
  return left.atMs - right.atMs || left.sequence - right.sequence
}

export function createSeededRandom(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state + 0x6d2b79f5) >>> 0
    let value = state
    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

export function nearestRankPercentile(values: number[], percentile: number): number | null {
  if (values.length === 0 || !Number.isFinite(percentile) || percentile <= 0 || percentile > 1) return null
  const sorted = [...values].sort((left, right) => left - right)
  const rank = Math.ceil(percentile * sorted.length)
  return sorted[Math.max(0, rank - 1)] ?? null
}

export async function runSimulation(
  architecture: Architecture,
  configuration: SimulationConfiguration,
  options: RunOptions = {},
): Promise<SimulationResult> {
  const architectureIssues = validateArchitecture(architecture)
  if (architectureIssues.length > 0) {
    throw new Error(`Architecture is invalid: ${architectureIssues.map((issue) => issue.message).join(' ')}`)
  }
  const configurationIssues = validateSimulationConfiguration(configuration)
  if (configurationIssues.length > 0) {
    throw new Error(`Simulation configuration is invalid: ${configurationIssues.map((issue) => issue.message).join(' ')}`)
  }

  const eventLimit = Math.min(maximumSimulationEvents, options.maximumEvents ?? maximumSimulationEvents)
  const requestLimit = Math.min(maximumSimulationRequests, options.maximumRequests ?? maximumSimulationRequests)
  const queueLimit = Math.min(maximumQueueLength, options.maximumQueueLength ?? maximumQueueLength)
  const scenario = getEffectiveScenario(architecture, configuration)
  const random = createSeededRandom(configuration.seed)
  const eventHeap = new EventHeap()
  const requests = new Map<number, RequestState>()
  const runtime = new Map<string, RuntimeComponent>(architecture.components.map((component): [string, RuntimeComponent] => [
    component.id,
    {
      active: 0,
      activeStartedAtMs: new Map(),
      queue: [],
      visits: 0,
      rejected: 0,
      maximumQueueDepth: 0,
      queueWaitTotalMs: 0,
      queueWaitSamples: 0,
      busyTimeMs: 0,
    },
  ]))
  const components = new Map(architecture.components.map((component) => [component.id, component]))
  const outgoing = new Map<string, string[]>()
  for (const connection of architecture.connections) {
    outgoing.set(connection.source, [...(outgoing.get(connection.source) ?? []), connection.target])
  }
  const source = architecture.components.find((component) => component.type === 'client')!
  const terminalOutcomes: Record<RequestOutcome, number> = {
    completed: 0,
    rejected: 0,
    dropped: 0,
    'timed-out': 0,
  }
  const latencies: number[] = []
  let sequence = 0
  let nextRequestId = 0
  let scheduledEvents = 0
  let processedEvents = 0
  let simulationTime = 0
  let status: SimulationResult['status'] = 'complete'
  let statusDetail: string | null = null
  let reachedLimit = false

  const schedule = (event: Omit<SimulationEvent, 'sequence'>): boolean => {
    if (scheduledEvents >= eventLimit) {
      status = 'limit-reached'
      reachedLimit = true
      statusDetail = `The run reached its ${eventLimit.toLocaleString()} event limit. Results are partial.`
      return false
    }
    eventHeap.push({ ...event, sequence: sequence++ })
    scheduledEvents += 1
    return true
  }

  const terminate = (request: RequestState, outcome: RequestOutcome, atMs: number): void => {
    if (request.outcome !== null) return
    request.outcome = outcome
    request.currentComponentId = null
    request.queuedAtMs = null
    terminalOutcomes[outcome] += 1
    if (outcome === 'completed') latencies.push(Math.max(0, atMs - request.createdAtMs))
  }

  const targetIsFaulted = (componentId: string, atMs: number): boolean =>
    configuration.scenario !== 'database-degradation'
    && scenario.faultComponentId === componentId
    && scenario.faultStartsAtMs !== null
    && scenario.faultEndsAtMs !== null
    && atMs >= scenario.faultStartsAtMs
    && atMs < scenario.faultEndsAtMs

  const routeFrom = (request: RequestState, componentId: string, atMs: number): void => {
    if (request.outcome !== null) return
    const targets = outgoing.get(componentId) ?? []
    if (targets.length === 0) {
      terminate(request, 'completed', atMs)
      return
    }
    const targetIndex = Math.floor(random() * targets.length)
    const targetId = targets[targetIndex]!
    const target = components.get(targetId)!
    const componentRuntime = runtime.get(targetId)!
    componentRuntime.visits += 1
    request.currentComponentId = targetId

    if (targetIsFaulted(targetId, atMs) || random() >= target.availability) {
      componentRuntime.rejected += 1
      terminate(request, 'rejected', atMs)
      return
    }

    if (target.type === 'client') {
      routeFrom(request, targetId, atMs)
      return
    }

    const capacity = target.concurrency * target.replicas
    if (componentRuntime.active < capacity) {
      startService(request, targetId, atMs, null)
      return
    }

    const effectiveCapacity = configuration.scenario === 'queue-saturation'
      && target.type === 'queue'
      && scenario.queueCapacityOverride !== null
      ? scenario.queueCapacityOverride
      : target.queueCapacity
    const componentQueueLimit = effectiveCapacity === null ? queueLimit : Math.min(queueLimit, effectiveCapacity)
    if (componentRuntime.queue.length >= componentQueueLimit) {
      componentRuntime.rejected += 1
      terminate(request, 'dropped', atMs)
      return
    }
    request.queuedAtMs = atMs
    componentRuntime.queue.push({ requestId: request.id, queuedAtMs: atMs })
    componentRuntime.maximumQueueDepth = Math.max(componentRuntime.maximumQueueDepth, componentRuntime.queue.length)
  }

  const startService = (request: RequestState, componentId: string, atMs: number, queuedAtMs: number | null): void => {
    if (request.outcome !== null) return
    if (targetIsFaulted(componentId, atMs)) {
      const componentRuntime = runtime.get(componentId)!
      componentRuntime.rejected += 1
      terminate(request, 'rejected', atMs)
      drainQueue(componentId, atMs)
      return
    }
    const component = components.get(componentId)!
    const componentRuntime = runtime.get(componentId)!
    if (queuedAtMs !== null) {
      componentRuntime.queueWaitTotalMs += Math.max(0, atMs - queuedAtMs)
      componentRuntime.queueWaitSamples += 1
    }
    componentRuntime.active += 1
    componentRuntime.activeStartedAtMs.set(request.id, atMs)
    request.currentComponentId = componentId
    request.queuedAtMs = null

    const degradation = scenario.faultComponentId === componentId
      && scenario.faultStartsAtMs !== null
      && scenario.faultEndsAtMs !== null
      && atMs >= scenario.faultStartsAtMs
      && atMs < scenario.faultEndsAtMs
      && configuration.scenario === 'database-degradation'
      ? scenario.latencyMultiplier
      : 1
    const serviceTime = -Math.log(Math.max(Number.EPSILON, 1 - random()))
      * component.serviceLatencyMs * degradation
    componentRuntime.busyTimeMs += Math.min(serviceTime, Math.max(0, configuration.durationMs - atMs))
    schedule({ atMs: atMs + serviceTime, kind: 'finish', requestId: request.id, componentId })
  }

  const drainQueue = (componentId: string, atMs: number): void => {
    const component = components.get(componentId)!
    const componentRuntime = runtime.get(componentId)!
    const capacity = component.concurrency * component.replicas
    while (componentRuntime.active < capacity && componentRuntime.queue.length > 0) {
      const entry = componentRuntime.queue.shift()!
      const request = requests.get(entry.requestId)
      if (request?.outcome !== null && request?.outcome !== undefined) continue
      if (!request) continue
      if (targetIsFaulted(componentId, atMs)) {
        componentRuntime.rejected += 1
        terminate(request, 'rejected', atMs)
        continue
      }
      startService(request, componentId, atMs, entry.queuedAtMs)
    }
  }

  const arrivalRate = configuration.arrivalRatePerSecond * scenario.arrivalMultiplier
  schedule({ atMs: 0, kind: 'arrival', componentId: source.id })

  while (eventHeap.size > 0) {
    if (reachedLimit) break
    if (options.isCancelled?.()) {
      status = 'cancelled'
      statusDetail = 'The run was cancelled. Results are partial.'
      break
    }
    const next = eventHeap.peek()!
    if (next.atMs > configuration.durationMs) break
    const event = eventHeap.pop()!
    processedEvents += 1
    simulationTime = event.atMs

    if (event.kind === 'arrival') {
      if (nextRequestId >= requestLimit) {
        status = 'limit-reached'
        statusDetail = `The run reached its ${requestLimit.toLocaleString()} request limit. Results are partial.`
        break
      }
      const request: RequestState = {
        id: nextRequestId++,
        createdAtMs: event.atMs,
        outcome: null,
        queuedAtMs: null,
        currentComponentId: null,
      }
      requests.set(request.id, request)
      const timeoutAt = event.atMs + configuration.requestTimeoutMs
      if (timeoutAt <= configuration.durationMs && !schedule({ atMs: timeoutAt, kind: 'timeout', requestId: request.id })) break
      routeFrom(request, event.componentId!, event.atMs)
      if (reachedLimit) break
      const intervalMs = -Math.log(Math.max(Number.EPSILON, 1 - random())) * 1_000 / arrivalRate
      const nextArrivalAt = event.atMs + intervalMs
      if (nextArrivalAt <= configuration.durationMs && !schedule({ atMs: nextArrivalAt, kind: 'arrival', componentId: source.id })) break
    } else if (event.kind === 'timeout') {
      const request = requests.get(event.requestId!)
      if (request && request.outcome === null) {
        const componentId = request.currentComponentId
        if (componentId && request.queuedAtMs !== null) {
          const componentRuntime = runtime.get(componentId)
          if (componentRuntime) {
            const queuedIndex = componentRuntime.queue.findIndex((entry) => entry.requestId === request.id)
            if (queuedIndex !== -1) componentRuntime.queue.splice(queuedIndex, 1)
          }
        }
        terminate(request, 'timed-out', event.atMs)
      }
    } else {
      const request = requests.get(event.requestId!)
      const componentRuntime = runtime.get(event.componentId!)!
      const serviceStartedAtMs = componentRuntime.activeStartedAtMs.get(event.requestId!)
      if (serviceStartedAtMs !== undefined) {
        componentRuntime.busyTimeMs += Math.max(0, Math.min(event.atMs, configuration.durationMs) - serviceStartedAtMs)
        componentRuntime.activeStartedAtMs.delete(event.requestId!)
      }
      componentRuntime.active = Math.max(0, componentRuntime.active - 1)
      if (request?.outcome === null && request) routeFrom(request, event.componentId!, event.atMs)
      drainQueue(event.componentId!, event.atMs)
    }

    if (processedEvents % 1_000 === 0) {
      options.onProgress?.({
        processedEvents,
        scheduledEvents,
        generatedRequests: requests.size,
        simulatedThroughMs: simulationTime,
      })
      await new Promise<void>((resolve) => setTimeout(resolve, 0))
    }
  }

  if (status === 'complete') simulationTime = configuration.durationMs
  options.onProgress?.({
    processedEvents,
    scheduledEvents,
    generatedRequests: requests.size,
    simulatedThroughMs: simulationTime,
  })

  const inFlight = [...requests.values()].filter((request) => request.outcome === null).length
  const completed = terminalOutcomes.completed
  const unsuccessful = terminalOutcomes.rejected + terminalOutcomes.dropped + terminalOutcomes['timed-out']
  const measurementDurationMs = status === 'complete' ? configuration.durationMs : simulationTime
  const componentMetrics: ComponentMetrics[] = architecture.components.map((component) => {
    const state = runtime.get(component.id)!
    const capacity = component.concurrency * component.replicas
    const activeTimeMs = [...state.activeStartedAtMs.values()]
      .reduce((total, startedAtMs) => total + Math.max(0, measurementDurationMs - startedAtMs), state.busyTimeMs)
    const outageMs = configuration.scenario !== 'database-degradation'
      && scenario.faultComponentId === component.id
      && scenario.faultStartsAtMs !== null
      && scenario.faultEndsAtMs !== null
      ? Math.max(0, Math.min(measurementDurationMs, scenario.faultEndsAtMs) - Math.max(0, scenario.faultStartsAtMs))
      : 0
    return {
      componentId: component.id,
      visits: state.visits,
      rejected: state.rejected,
      maximumQueueDepth: state.maximumQueueDepth,
      meanQueueWaitMs: state.queueWaitSamples === 0 ? null : state.queueWaitTotalMs / state.queueWaitSamples,
      utilization: component.type === 'client'
        ? null
        : measurementDurationMs === 0 ? null : Math.min(1, activeTimeMs / (capacity * measurementDurationMs)),
      availability: measurementDurationMs === 0
        ? null
        : Math.max(0, component.availability * (1 - outageMs / measurementDurationMs)),
    }
  })
  const metrics: SimulationMetrics = {
    generated: requests.size,
    completed,
    rejected: terminalOutcomes.rejected,
    dropped: terminalOutcomes.dropped,
    timedOut: terminalOutcomes['timed-out'],
    inFlight,
    successfulThroughputPerSecond: measurementDurationMs === 0 ? null : completed / (measurementDurationMs / 1_000),
    errorRate: requests.size === 0 ? null : unsuccessful / requests.size,
    meanLatencyMs: latencies.length === 0 ? null : latencies.reduce((sum, latency) => sum + latency, 0) / latencies.length,
    medianLatencyMs: nearestRankPercentile(latencies, 0.5),
    p95LatencyMs: nearestRankPercentile(latencies, 0.95),
    p99LatencyMs: nearestRankPercentile(latencies, 0.99),
    components: componentMetrics,
  }

  return {
    engineVersion: '1.0.0',
    status,
    statusDetail,
    scenarioNote: scenario.note,
    configuration,
    metrics,
    terminalOutcomes,
    eventCount: processedEvents,
    simulatedThroughMs: simulationTime,
    evidenceId: `SIM-${configuration.seed.toString(16).padStart(8, '0')}-${configuration.scenario}-${configuration.durationMs}`,
  }
}
