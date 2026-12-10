import { describe, expect, it } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { createDefaultSimulationConfiguration, getEffectiveScenario } from './scenarios'

describe('scenario target handling', () => {
  it('discloses when an outage target is absent', () => {
    const architecture = createExampleProject('digital-service').architecture
    const scenario = getEffectiveScenario(architecture, {
      ...createDefaultSimulationConfiguration(),
      scenario: 'dependency-outage',
    })

    expect(scenario.faultComponentId).toBeNull()
    expect(scenario.note).toMatch(/No external dependency component exists/)
  })
})
