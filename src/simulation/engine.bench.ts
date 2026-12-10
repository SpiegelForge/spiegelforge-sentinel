import { test } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { runSimulation } from './engine'
import { createDefaultSimulationConfiguration } from './scenarios'

const architecture = createExampleProject('digital-service').architecture
const profiles = [
  {
    name: 'baseline: 20 requests/second for 30 seconds',
    configuration: { durationMs: 30_000, arrivalRatePerSecond: 20, scenario: 'baseline' as const, seed: 42017 },
  },
  {
    name: 'traffic spike: 25 configured / 100 effective requests/second for 10 seconds',
    configuration: { durationMs: 10_000, arrivalRatePerSecond: 25, scenario: 'traffic-spike' as const, seed: 42017 },
  },
  {
    name: 'abusive workload: 400 configured / 4,000 effective synthetic requests/second for 5 seconds',
    configuration: { durationMs: 5_000, arrivalRatePerSecond: 400, scenario: 'abusive-traffic' as const, seed: 42017 },
  },
]

test('simulation engine workload benchmarks', async ({ bench }) => {
  for (const profile of profiles) {
    let lastResult: Awaited<ReturnType<typeof runSimulation>> | undefined
    await bench(profile.name, async () => {
      lastResult = await runSimulation(architecture, {
        ...createDefaultSimulationConfiguration(),
        ...profile.configuration,
      })
    }).run()
    if (!lastResult) throw new Error(`Benchmark did not run: ${profile.name}`)
    console.info(`${profile.name}: ${lastResult.status}, ${lastResult.metrics.generated} requests, ${lastResult.eventCount} processed events`)
  }
})
