import type { Architecture, ScenarioId, SimulationConfiguration } from '../domain/model'

export interface EffectiveScenario {
  arrivalMultiplier: number
  latencyMultiplier: number
  faultComponentId: string | null
  faultStartsAtMs: number | null
  faultEndsAtMs: number | null
  queueCapacityOverride: number | null
  note: string | null
}

const targetOfType = (architecture: Architecture, type: string) =>
  architecture.components.find((component) => component.type === type)?.id ?? null

export function getScenarioNames(): Record<ScenarioId, string> {
  return {
    baseline: 'Baseline workload',
    'traffic-spike': 'Increased traffic',
    'service-failure': 'Application service failure and recovery',
    'database-degradation': 'Database degradation',
    'queue-saturation': 'Queue saturation',
    'abusive-traffic': 'Synthetic abusive workload',
    'dependency-outage': 'External dependency outage',
    'recovery-after-failure': 'Recovery following failure',
  }
}

export function getEffectiveScenario(
  architecture: Architecture,
  configuration: SimulationConfiguration,
): EffectiveScenario {
  const duration = configuration.durationMs
  const target = (type: string, label: string) => {
    const componentId = targetOfType(architecture, type)
    return {
      componentId,
      note: componentId ? null : `No ${label} component exists in this architecture, so this scenario cannot inject that fault.`,
    }
  }

  switch (configuration.scenario) {
    case 'traffic-spike':
      return { arrivalMultiplier: 4, latencyMultiplier: 1, faultComponentId: null, faultStartsAtMs: null, faultEndsAtMs: null, queueCapacityOverride: null, note: 'Workload rate is multiplied by 4 for this run.' }
    case 'abusive-traffic':
      return { arrivalMultiplier: 10, latencyMultiplier: 1, faultComponentId: null, faultStartsAtMs: null, faultEndsAtMs: null, queueCapacityOverride: null, note: 'Synthetic internal workload is 10x the configured rate; no network traffic is generated.' }
    case 'database-degradation': {
      const selected = target('database', 'database')
      return { arrivalMultiplier: 1, latencyMultiplier: 6, faultComponentId: selected.componentId, faultStartsAtMs: duration * 0.3, faultEndsAtMs: duration * 0.7, queueCapacityOverride: null, note: selected.note ?? 'Database service time is multiplied by 6 during the middle 40% of the run.' }
    }
    case 'queue-saturation': {
      const hasQueue = architecture.components.some((component) => component.type === 'queue')
      return {
        arrivalMultiplier: 5,
        latencyMultiplier: 1,
        faultComponentId: null,
        faultStartsAtMs: null,
        faultEndsAtMs: null,
        queueCapacityOverride: 5,
        note: hasQueue
          ? 'Workload rate is multiplied by 5 and message queue waiting capacity is capped at 5.'
          : 'No message queue exists, so only the 5x workload increase is applied.',
      }
    }
    case 'service-failure': {
      const selected = target('service', 'application service')
      return { arrivalMultiplier: 1, latencyMultiplier: 1, faultComponentId: selected.componentId, faultStartsAtMs: duration * 0.3, faultEndsAtMs: duration * 0.7, queueCapacityOverride: null, note: selected.note ?? 'New requests to the selected service are rejected during the middle 40% of the run.' }
    }
    case 'dependency-outage': {
      const selected = target('external', 'external dependency')
      return { arrivalMultiplier: 1, latencyMultiplier: 1, faultComponentId: selected.componentId, faultStartsAtMs: duration * 0.2, faultEndsAtMs: duration * 0.8, queueCapacityOverride: null, note: selected.note ?? 'Requests to the selected external dependency are rejected during the middle 60% of the run.' }
    }
    case 'recovery-after-failure': {
      const selected = target('service', 'application service')
      return { arrivalMultiplier: 1, latencyMultiplier: 1, faultComponentId: selected.componentId, faultStartsAtMs: duration * 0.25, faultEndsAtMs: duration * 0.6, queueCapacityOverride: null, note: selected.note ?? 'The selected service is unavailable for 35% of the run, then recovers.' }
    }
    case 'baseline':
      return { arrivalMultiplier: 1, latencyMultiplier: 1, faultComponentId: null, faultStartsAtMs: null, faultEndsAtMs: null, queueCapacityOverride: null, note: null }
  }
}

export function createDefaultSimulationConfiguration(): SimulationConfiguration {
  return {
    durationMs: 30_000,
    arrivalRatePerSecond: 20,
    requestTimeoutMs: 5_000,
    seed: 42017,
    scenario: 'baseline',
  }
}
