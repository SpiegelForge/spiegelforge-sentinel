import { describe, expect, it } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { createComponent, type Architecture } from '../domain/model'
import {
  createSeededRandom,
  nearestRankPercentile,
  runSimulation,
} from './engine'
import { createDefaultSimulationConfiguration } from './scenarios'

describe('seeded discrete-event simulation', () => {
  it('replays identical metrics and event counts for the same model, scenario, and seed', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const configuration = { ...createDefaultSimulationConfiguration(), durationMs: 8_000, seed: 891 }
    const first = await runSimulation(architecture, configuration)
    const second = await runSimulation(architecture, configuration)

    expect(second).toEqual(first)
  })

  it.each([
    { scenario: 'traffic-spike' as const, minimumMultiplier: 2 },
    { scenario: 'abusive-traffic' as const, minimumMultiplier: 5 },
  ])('increases generated synthetic load for the $scenario scenario', async ({ scenario, minimumMultiplier }) => {
    const architecture = createExampleProject('digital-service').architecture
    const configuration = {
      ...createDefaultSimulationConfiguration(),
      durationMs: 20_000,
      arrivalRatePerSecond: 15,
      requestTimeoutMs: 5_000,
      seed: 183,
    }
    const baseline = await runSimulation(architecture, configuration)
    const stressed = await runSimulation(architecture, { ...configuration, scenario })

    expect(baseline.status).toBe('complete')
    expect(stressed.status).toBe('complete')
    expect(stressed.metrics.generated).toBeGreaterThan(baseline.metrics.generated * minimumMultiplier)
    if (scenario === 'abusive-traffic') {
      expect(stressed.scenarioNote).toMatch(/no network traffic is generated/i)
    }
  })

  it('reconciles all generated requests without double-counting terminal outcomes', async () => {
    const architecture = createExampleProject('event-processing').architecture
    architecture.components.find((component) => component.id === 'orders-queue')!.serviceLatencyMs = 25
    const result = await runSimulation(architecture, {
      ...createDefaultSimulationConfiguration(),
      durationMs: 12_000,
      arrivalRatePerSecond: 100,
      requestTimeoutMs: 1_000,
      scenario: 'queue-saturation',
      seed: 77,
    })
    const { metrics, terminalOutcomes } = result

    expect(metrics.generated).toBe(
      terminalOutcomes.completed
      + terminalOutcomes.rejected
      + terminalOutcomes.dropped
      + terminalOutcomes['timed-out']
      + metrics.inFlight,
    )
    expect(metrics.dropped).toBeGreaterThan(0)
    expect(result.status).toBe('complete')
    expect(metrics.components.find((component) => component.componentId === 'orders-queue')?.maximumQueueDepth).toBeLessThanOrEqual(5)
  })

  it('marks a cancelled run as partial while preserving lifecycle accounting', async () => {
    const architecture = createExampleProject('digital-service').architecture
    let cancellationRequested = false
    const resultPromise = runSimulation(
      architecture,
      {
        ...createDefaultSimulationConfiguration(),
        durationMs: 60_000,
        arrivalRatePerSecond: 80,
      },
      {
        isCancelled: () => cancellationRequested,
        onProgress: () => { cancellationRequested = true },
      },
    )
    const result = await resultPromise

    expect(result.status).toBe('cancelled')
    expect(result.metrics.generated).toBe(
      result.metrics.completed
      + result.metrics.rejected
      + result.metrics.dropped
      + result.metrics.timedOut
      + result.metrics.inFlight,
    )
  })

  it('marks event-limit exhaustion as partial instead of presenting it as complete', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const result = await runSimulation(
      architecture,
      { ...createDefaultSimulationConfiguration(), durationMs: 60_000 },
      { maximumEvents: 12 },
    )

    expect(result.status).toBe('limit-reached')
    expect(result.statusDetail).toMatch(/partial/i)
    expect(result.simulatedThroughMs).toBeGreaterThan(0)
    expect(result.metrics.successfulThroughputPerSecond).toBeCloseTo(
      result.metrics.completed / (result.simulatedThroughMs / 1_000),
    )
  })

  it('marks request-limit exhaustion as partial and preserves request accounting', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const result = await runSimulation(
      architecture,
      {
        ...createDefaultSimulationConfiguration(),
        durationMs: 60_000,
        arrivalRatePerSecond: 80,
      },
      { maximumRequests: 5 },
    )

    expect(result.status).toBe('limit-reached')
    expect(result.statusDetail).toMatch(/request limit/i)
    expect(result.metrics.generated).toBe(5)
    expect(result.metrics.generated).toBe(
      result.metrics.completed
      + result.metrics.rejected
      + result.metrics.dropped
      + result.metrics.timedOut
      + result.metrics.inFlight,
    )
  })

  it('measures partial utilization only through the simulated time reached', async () => {
    const architecture: Architecture = {
      id: 'partial-utilization',
      name: 'Partial utilization',
      description: '',
      trustBoundaries: [{ id: 'boundary-trusted', name: 'Trusted', description: '' }],
      components: [
        createComponent('source', 'client', 'Source', { x: 0, y: 0 }),
        createComponent('server', 'service', 'Server', { x: 200, y: 0 }, {
          serviceLatencyMs: 60_000,
          concurrency: 1,
          replicas: 1,
          queueCapacity: null,
        }),
      ],
      connections: [{ id: 'source-server', source: 'source', target: 'server', label: '' }],
    }
    const result = await runSimulation(
      architecture,
      {
        ...createDefaultSimulationConfiguration(),
        durationMs: 60_000,
        arrivalRatePerSecond: 1_000,
        seed: 1,
      },
      { maximumEvents: 4 },
    )

    expect(result.status).toBe('limit-reached')
    expect(result.simulatedThroughMs).toBeGreaterThan(0)
    expect(result.metrics.components.find((metric) => metric.componentId === 'server')?.utilization).toBe(1)
  })

  it('enforces a caller-supplied queue ceiling under overload', async () => {
    const architecture: Architecture = {
      id: 'bounded-queue',
      name: 'Bounded queue',
      description: '',
      trustBoundaries: [{ id: 'boundary-trusted', name: 'Trusted', description: '' }],
      components: [
        createComponent('source', 'client', 'Source', { x: 0, y: 0 }),
        createComponent('server', 'service', 'Server', { x: 200, y: 0 }, {
          serviceLatencyMs: 60_000,
          concurrency: 1,
          replicas: 1,
          queueCapacity: null,
        }),
      ],
      connections: [{ id: 'source-server', source: 'source', target: 'server', label: '' }],
    }
    const result = await runSimulation(
      architecture,
      {
        ...createDefaultSimulationConfiguration(),
        durationMs: 10_000,
        arrivalRatePerSecond: 1_000,
        seed: 1,
      },
      { maximumQueueLength: 3 },
    )

    expect(result.status).toBe('complete')
    expect(result.metrics.dropped).toBeGreaterThan(0)
    expect(result.metrics.components.find((metric) => metric.componentId === 'server')?.maximumQueueDepth).toBeLessThanOrEqual(3)
  })

  it('rejects a cyclic architecture before processing events', async () => {
    const architecture = createExampleProject('digital-service').architecture
    architecture.connections.push({
      id: 'database-back-to-app',
      source: 'profile-db',
      target: 'profile-service',
      label: 'Invalid cycle',
    })

    await expect(runSimulation(architecture, createDefaultSimulationConfiguration()))
      .rejects.toThrow(/cycles are not supported/i)
  })

  it('applies database degradation during its fault window', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const configuration = {
      ...createDefaultSimulationConfiguration(),
      durationMs: 30_000,
      arrivalRatePerSecond: 20,
      seed: 39,
    }
    const baseline = await runSimulation(architecture, { ...configuration, scenario: 'baseline' })
    const degraded = await runSimulation(architecture, { ...configuration, scenario: 'database-degradation' })

    expect(degraded.metrics.meanLatencyMs).toBeGreaterThan(baseline.metrics.meanLatencyMs!)
    expect(degraded.scenarioNote).toMatch(/multiplied by 6/)
  })

  it('models service unavailability and subsequent recovery', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const result = await runSimulation(architecture, {
      ...createDefaultSimulationConfiguration(),
      durationMs: 30_000,
      arrivalRatePerSecond: 30,
      scenario: 'recovery-after-failure',
      seed: 41,
    })

    expect(result.terminalOutcomes.rejected).toBeGreaterThan(0)
    expect(result.terminalOutcomes.completed).toBeGreaterThan(0)
    expect(result.scenarioNote).toMatch(/then recovers/)
  })

  it('rejects requests routed to an application service during its failure window', async () => {
    const architecture = createExampleProject('digital-service').architecture
    const result = await runSimulation(architecture, {
      ...createDefaultSimulationConfiguration(),
      durationMs: 30_000,
      arrivalRatePerSecond: 30,
      scenario: 'service-failure',
      seed: 41,
    })

    expect(result.terminalOutcomes.rejected).toBeGreaterThan(0)
    expect(result.metrics.components.find((component) => component.componentId === 'profile-service')?.rejected).toBeGreaterThan(0)
    expect(result.scenarioNote).toMatch(/rejected during the middle 40%/)
  })

  it('models an external dependency outage without generating network traffic', async () => {
    const architecture = createExampleProject('digital-service').architecture
    architecture.components.push(createComponent('payment-api', 'external', 'Synthetic payment API', { x: 1_100, y: 200 }))
    architecture.connections.push({
      id: 'gateway-payment',
      source: 'edge-gateway',
      target: 'payment-api',
      label: 'Synthetic dependency',
    })
    const result = await runSimulation(architecture, {
      ...createDefaultSimulationConfiguration(),
      durationMs: 30_000,
      arrivalRatePerSecond: 30,
      scenario: 'dependency-outage',
      seed: 41,
    })

    expect(result.metrics.components.find((component) => component.componentId === 'payment-api')?.rejected).toBeGreaterThan(0)
    expect(result.scenarioNote).toMatch(/rejected during the middle 60%/)
  })
})

describe('simulation reference calculations', () => {
  it('uses the nearest-rank method and distinguishes empty samples from zero', () => {
    expect(nearestRankPercentile([4, 1, 3, 2], 0.5)).toBe(2)
    expect(nearestRankPercentile([4, 1, 3, 2], 0.95)).toBe(4)
    expect(nearestRankPercentile([], 0.95)).toBeNull()
  })

  it('converges near the analytical mean response time for a stable M/M/1 queue', async () => {
    const architecture: Architecture = {
      id: 'mm1-reference',
      name: 'M/M/1 reference',
      description: '',
      trustBoundaries: [{ id: 'boundary-trusted', name: 'Trusted', description: '' }],
      components: [
        createComponent('source', 'client', 'Source', { x: 0, y: 0 }),
        createComponent('server', 'service', 'M/M/1 server', { x: 200, y: 0 }, {
          serviceLatencyMs: 250,
          concurrency: 1,
          replicas: 1,
          queueCapacity: null,
        }),
      ],
      connections: [{ id: 'source-server', source: 'source', target: 'server', label: '' }],
    }
    const means: number[] = []
    for (let seed = 1; seed <= 8; seed += 1) {
      const result = await runSimulation(architecture, {
        durationMs: 120_000,
        arrivalRatePerSecond: 2,
        requestTimeoutMs: 30_000,
        seed,
        scenario: 'baseline',
      })
      expect(result.status).toBe('complete')
      expect(result.metrics.errorRate).toBe(0)
      means.push(result.metrics.meanLatencyMs!)
    }

    const simulatedMean = means.reduce((sum, value) => sum + value, 0) / means.length
    const analyticalMean = 1_000 / (4 - 2)
    expect(simulatedMean).toBeGreaterThan(analyticalMean * 0.8)
    expect(simulatedMean).toBeLessThan(analyticalMean * 1.2)
  })
})

describe('seeded random stream', () => {
  it('returns the same sequence for the same 32-bit seed', () => {
    const left = createSeededRandom(17)
    const right = createSeededRandom(17)
    expect(Array.from({ length: 10 }, left)).toEqual(Array.from({ length: 10 }, right))
  })

  it('produces values in the half-open unit interval', () => {
    const random = createSeededRandom(0)
    for (let index = 0; index < 100; index += 1) {
      const value = random()
      expect(value).toBeGreaterThanOrEqual(0)
      expect(value).toBeLessThan(1)
    }
  })
})
