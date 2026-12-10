import { projectSchemaVersion, type Architecture, type ArchitectureRevision, type DecisionRecord, type DesignProposal, type Project, type SecurityFinding, type SimulationConfiguration, type SimulationResult } from '../domain/model'
import { validateArchitecture, validateSimulationConfiguration } from '../domain/validation'

export const maximumImportBytes = 1_048_576
const maximumJsonItems = 50_000
const maximumJsonDepth = 32

type JsonRecord = Record<string, unknown>

const isRecord = (value: unknown): value is JsonRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
const isString = (value: unknown, maximumLength = 10_000): value is string =>
  typeof value === 'string' && value.length <= maximumLength
const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const isNullableFiniteNumber = (value: unknown): value is number | null =>
  value === null || isFiniteNumber(value)
const isNonNegativeInteger = (value: unknown): value is number =>
  Number.isInteger(value) && typeof value === 'number' && value >= 0
const inSet = <T extends string>(value: unknown, choices: readonly T[]): value is T =>
  typeof value === 'string' && choices.some((choice) => choice === value)

const componentTypes = ['client', 'gateway', 'service', 'database', 'cache', 'queue', 'worker', 'external'] as const
const classifications = ['public', 'internal', 'confidential', 'restricted'] as const
const controlDeclarations = ['declared', 'absent', 'unknown', 'assumed'] as const
const controlKeys = ['authentication', 'authorization', 'transportEncryption', 'rateLimiting', 'auditLogging', 'resilience'] as const
const scenarios = ['baseline', 'traffic-spike', 'service-failure', 'database-degradation', 'queue-saturation', 'abusive-traffic', 'dependency-outage', 'recovery-after-failure'] as const

function assertBoundedJson(value: unknown): void {
  const pending: Array<{ value: unknown; depth: number }> = [{ value, depth: 0 }]
  let visited = 0
  while (pending.length > 0) {
    const current = pending.pop()!
    visited += 1
    if (visited > maximumJsonItems) throw new Error('The project file contains too many values.')
    if (current.depth > maximumJsonDepth) throw new Error('The project file is nested too deeply.')
    if (typeof current.value === 'string') {
      if (current.value.length > 20_000) throw new Error('A project value exceeds the 20,000-character limit.')
    } else if (Array.isArray(current.value)) {
      if (current.value.length > 1_000) throw new Error('A project collection exceeds the import limit.')
      for (const item of current.value) pending.push({ value: item, depth: current.depth + 1 })
    } else if (isRecord(current.value)) {
      const entries = Object.entries(current.value)
      if (entries.length > 1_000) throw new Error('A project object contains too many properties.')
      for (const [key, nested] of entries) {
        if (key.length > 256) throw new Error('A project property name is too long.')
        pending.push({ value: nested, depth: current.depth + 1 })
      }
    }
  }
}

function isArchitectureComponent(value: unknown): boolean {
  if (!isRecord(value) || !isRecord(value.position) || !isRecord(value.controls)) return false
  const controls = value.controls
  return isString(value.id, 80)
    && inSet(value.type, componentTypes)
    && isString(value.name, 120)
    && isString(value.description, 1_000)
    && isFiniteNumber(value.position.x)
    && isFiniteNumber(value.position.y)
    && isFiniteNumber(value.serviceLatencyMs)
    && isNonNegativeInteger(value.concurrency)
    && isNonNegativeInteger(value.replicas)
    && (value.queueCapacity === null || isNonNegativeInteger(value.queueCapacity))
    && isFiniteNumber(value.availability)
    && isFiniteNumber(value.timeoutMs)
    && inSet(value.dataClassification, classifications)
    && isString(value.trustBoundaryId, 80)
    && controlKeys.every((key) => inSet(controls[key], controlDeclarations))
}

function isArchitecture(value: unknown): value is Architecture {
  if (!isRecord(value) || !Array.isArray(value.components) || !Array.isArray(value.connections) || !Array.isArray(value.trustBoundaries)) return false
  return isString(value.id, 80)
    && isString(value.name, 120)
    && isString(value.description, 1_000)
    && value.components.length <= 100
    && value.connections.length <= 300
    && value.trustBoundaries.length <= 50
    && value.components.every(isArchitectureComponent)
    && value.connections.every((connection) =>
      isRecord(connection)
      && isString(connection.id, 80)
      && isString(connection.source, 80)
      && isString(connection.target, 80)
      && isString(connection.label, 120))
    && value.trustBoundaries.every((boundary) =>
      isRecord(boundary)
      && isString(boundary.id, 80)
      && isString(boundary.name, 120)
      && isString(boundary.description, 1_000))
}

function isRevision(value: unknown): value is ArchitectureRevision {
  return isRecord(value)
    && isString(value.id, 80)
    && isString(value.label, 120)
    && isString(value.savedAt, 64)
    && isArchitecture(value.architecture)
}

function isEvidence(value: unknown): boolean {
  return isRecord(value)
    && isString(value.id, 200)
    && isString(value.label, 200)
    && isString(value.detail, 10_000)
    && Array.isArray(value.componentIds)
    && value.componentIds.length <= 100
    && value.componentIds.every((id) => isString(id, 80))
}

function isFinding(value: unknown): value is SecurityFinding {
  return isRecord(value)
    && isString(value.id, 500)
    && isString(value.ruleId, 120)
    && isString(value.ruleVersion, 40)
    && isString(value.title, 300)
    && isString(value.description, 2_000)
    && inSet(value.severity, ['high', 'medium', 'low'])
    && inSet(value.confidence, ['high', 'medium', 'low'])
    && Array.isArray(value.componentIds)
    && value.componentIds.length <= 100
    && value.componentIds.every((id) => isString(id, 80))
    && Array.isArray(value.evidence)
    && value.evidence.length <= 100
    && value.evidence.every(isEvidence)
    && Array.isArray(value.assumptions)
    && value.assumptions.length <= 20
    && value.assumptions.every((item) => isString(item, 1_000))
    && isString(value.recommendation, 2_000)
    && inSet(value.reviewStatus, ['needs-review', 'accepted', 'dismissed'])
}

function isDecision(value: unknown): value is DecisionRecord {
  return isRecord(value)
    && isString(value.id, 80)
    && isString(value.title, 200)
    && inSet(value.status, ['proposed', 'accepted', 'rejected', 'superseded'])
    && isString(value.context, 5_000)
    && isString(value.decision, 5_000)
    && isString(value.consequences, 5_000)
    && Array.isArray(value.evidenceIds)
    && value.evidenceIds.length <= 100
    && value.evidenceIds.every((id) => isString(id, 500))
    && isString(value.createdAt, 64)
}

function isProposal(value: unknown): value is DesignProposal {
  return isRecord(value)
    && isString(value.id, 80)
    && isString(value.title, 200)
    && inSet(value.status, ['proposed', 'accepted', 'rejected'])
    && isString(value.componentId, 80)
    && value.field === 'replicas'
    && isNonNegativeInteger(value.beforeValue)
    && isNonNegativeInteger(value.afterValue)
    && isString(value.rationale, 2_000)
    && Array.isArray(value.evidenceIds)
    && value.evidenceIds.length <= 100
    && value.evidenceIds.every((id) => isString(id, 500))
    && inSet(value.source, ['curated-example', 'local-ai'])
    && isString(value.createdAt, 64)
}

function isSimulationResult(value: unknown): value is SimulationResult {
  if (!isRecord(value) || !isRecord(value.configuration) || !isRecord(value.metrics) || !isRecord(value.terminalOutcomes)) return false
  const metrics = value.metrics
  const terminal = value.terminalOutcomes
  const configuration = value.configuration
  const completed = terminal.completed
  const rejected = terminal.rejected
  const dropped = terminal.dropped
  const timedOut = terminal['timed-out']
  if (!isNonNegativeInteger(completed)
    || !isNonNegativeInteger(rejected)
    || !isNonNegativeInteger(dropped)
    || !isNonNegativeInteger(timedOut)) return false
  return value.engineVersion === '1.0.0'
    && inSet(value.status, ['complete', 'cancelled', 'limit-reached'])
    && (value.statusDetail === null || isString(value.statusDetail, 1_000))
    && (value.scenarioNote === null || isString(value.scenarioNote, 1_000))
    && isFiniteNumber(configuration.durationMs)
    && isFiniteNumber(configuration.arrivalRatePerSecond)
    && isFiniteNumber(configuration.requestTimeoutMs)
    && isFiniteNumber(configuration.seed)
    && inSet(configuration.scenario, scenarios)
    && isSimulationConfiguration(configuration)
    && validateSimulationConfiguration(configuration).length === 0
    && isNonNegativeInteger(metrics.generated)
    && isNonNegativeInteger(metrics.completed)
    && isNonNegativeInteger(metrics.rejected)
    && isNonNegativeInteger(metrics.dropped)
    && isNonNegativeInteger(metrics.timedOut)
    && isNonNegativeInteger(metrics.inFlight)
    && isNullableFiniteNumber(metrics.successfulThroughputPerSecond)
    && isNullableFiniteNumber(metrics.errorRate)
    && isNullableFiniteNumber(metrics.meanLatencyMs)
    && isNullableFiniteNumber(metrics.medianLatencyMs)
    && isNullableFiniteNumber(metrics.p95LatencyMs)
    && isNullableFiniteNumber(metrics.p99LatencyMs)
    && Array.isArray(metrics.components)
    && metrics.components.length <= 100
    && metrics.components.every((item) =>
      isRecord(item)
      && isString(item.componentId, 80)
      && isNonNegativeInteger(item.visits)
      && isNonNegativeInteger(item.rejected)
      && isNonNegativeInteger(item.maximumQueueDepth)
      && isNullableFiniteNumber(item.meanQueueWaitMs)
      && isNullableFiniteNumber(item.utilization)
      && isNullableFiniteNumber(item.availability))
    && metrics.generated === completed + rejected + dropped + timedOut + metrics.inFlight
    && isNonNegativeInteger(value.eventCount)
    && isFiniteNumber(value.simulatedThroughMs)
    && isString(value.evidenceId, 200)
}

function isSimulationConfiguration(value: unknown): value is SimulationConfiguration {
  return isRecord(value)
    && isFiniteNumber(value.durationMs)
    && isFiniteNumber(value.arrivalRatePerSecond)
    && isFiniteNumber(value.requestTimeoutMs)
    && isFiniteNumber(value.seed)
    && inSet(value.scenario, scenarios)
}

function isProject(value: unknown): value is Project {
  if (!isRecord(value)
    || value.schemaVersion !== projectSchemaVersion
    || !isString(value.id, 80)
    || !isString(value.name, 120)
    || !isString(value.updatedAt, 64)
    || !isArchitecture(value.architecture)
    || !Array.isArray(value.revisions)
    || value.revisions.length > 100
    || !value.revisions.every(isRevision)
    || !Array.isArray(value.findings)
    || value.findings.length > 500
    || !value.findings.every(isFinding)
    || !Array.isArray(value.decisions)
    || value.decisions.length > 100
    || !value.decisions.every(isDecision)
    || !Array.isArray(value.proposals)
    || value.proposals.length > 100
    || !value.proposals.every(isProposal)
    || !(value.lastSimulation === null || isSimulationResult(value.lastSimulation))) return false
  return true
}

export function validateProjectValue(value: unknown): Project {
  if (!isProject(value)) throw new Error('The project file does not match the supported Sentinel project schema.')
  const architectureIssues = validateArchitecture(value.architecture)
  if (architectureIssues.length > 0) {
    throw new Error(`The project architecture is invalid: ${architectureIssues.map((issue) => issue.message).join(' ')}`)
  }
  for (const revision of value.revisions) {
    const revisionIssues = validateArchitecture(revision.architecture)
    if (revisionIssues.length > 0) throw new Error(`Revision "${revision.label}" contains an invalid architecture.`)
  }
  return value
}

export function parseProjectFile(text: string): Project {
  if (new TextEncoder().encode(text).byteLength > maximumImportBytes) {
    throw new Error('Project files must be 1 MiB or smaller.')
  }
  let value: unknown
  try {
    value = JSON.parse(text) as unknown
  } catch {
    throw new Error('This file is not valid JSON. Select a Sentinel project export and try again.')
  }
  assertBoundedJson(value)
  return validateProjectValue(value)
}

export function serializeProject(project: Project): string {
  return `${JSON.stringify(project, null, 2)}\n`
}
