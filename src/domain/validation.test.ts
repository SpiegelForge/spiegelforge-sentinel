import { describe, expect, it } from 'vitest'
import { createExampleProject } from './examples'
import { validateArchitecture, validateSimulationConfiguration } from './validation'
import { createDefaultSimulationConfiguration } from '../simulation/scenarios'

describe('architecture validation', () => {
  it('accepts each synthetic example architecture', () => {
    for (const id of ['digital-service', 'event-processing', 'restricted-service'] as const) {
      expect(validateArchitecture(createExampleProject(id).architecture)).toEqual([])
    }
  })

  it('reports cycles, missing sources, and invalid component capacity', () => {
    const architecture = createExampleProject('digital-service').architecture
    architecture.connections.push({ id: 'cycle', source: 'profile-db', target: 'profile-service', label: '' })
    architecture.components[0]!.type = 'service'
    architecture.components[2]!.concurrency = 0

    const codes = validateArchitecture(architecture).map((issue) => issue.code)
    expect(codes).toContain('architecture.cycle')
    expect(codes).toContain('architecture.source')
    expect(codes).toContain('component.concurrency')
  })
})

describe('simulation input validation', () => {
  it('rejects unsupported rates and durations', () => {
    const issues = validateSimulationConfiguration({
      ...createDefaultSimulationConfiguration(),
      durationMs: Number.POSITIVE_INFINITY,
      arrivalRatePerSecond: 0,
    })
    expect(issues.map((issue) => issue.code)).toEqual(['simulation.duration', 'simulation.rate'])
  })
})
