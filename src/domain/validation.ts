import type {
  Architecture,
  ComponentKind,
  ControlDeclaration,
  DataClassification,
  SimulationConfiguration,
} from './model'

export interface ValidationIssue {
  code: string
  message: string
  componentIds?: string[]
}

const componentKinds = new Set<ComponentKind>([
  'client',
  'gateway',
  'service',
  'database',
  'cache',
  'queue',
  'worker',
  'external',
])
const dataClassifications = new Set<DataClassification>(['public', 'internal', 'confidential', 'restricted'])
const controlDeclarations = new Set<ControlDeclaration>(['declared', 'absent', 'unknown', 'assumed'])
const controlKeys = ['authentication', 'authorization', 'transportEncryption', 'rateLimiting', 'auditLogging', 'resilience'] as const

export function validateArchitecture(architecture: Architecture): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!architecture.name.trim()) issues.push({ code: 'architecture.name', message: 'Give this architecture a name.' })
  if (architecture.components.length === 0) {
    issues.push({ code: 'architecture.empty', message: 'Add at least one workload source and one processing component.' })
  }
  if (architecture.components.length > 100) {
    issues.push({ code: 'architecture.component-limit', message: 'An architecture can contain at most 100 components.' })
  }
  if (architecture.connections.length > 300) {
    issues.push({ code: 'architecture.connection-limit', message: 'An architecture can contain at most 300 connections.' })
  }
  if (architecture.trustBoundaries.length > 50) {
    issues.push({ code: 'architecture.boundary-limit', message: 'An architecture can contain at most 50 trust boundaries.' })
  }

  const boundaryIds = new Set<string>()
  for (const boundary of architecture.trustBoundaries) {
    if (!boundary.id || boundary.id.length > 80 || boundaryIds.has(boundary.id)) {
      issues.push({ code: 'boundary.id', message: `Trust-boundary identifiers must be unique and at most 80 characters: "${boundary.id}".` })
    }
    if (!boundary.name.trim() || boundary.name.length > 120 || boundary.description.length > 1_000) {
      issues.push({ code: 'boundary.name', message: 'Trust-boundary names must contain 1 to 120 characters and descriptions at most 1,000 characters.' })
    }
    boundaryIds.add(boundary.id)
  }

  const componentById = new Map<string, Architecture['components'][number]>()
  for (const component of architecture.components) {
    if (!component.id || component.id.length > 80 || componentById.has(component.id)) {
      issues.push({ code: 'component.id', message: `Component identifiers must be unique and at most 80 characters: "${component.id}".` })
    }
    componentById.set(component.id, component)
    if (!componentKinds.has(component.type)) {
      issues.push({ code: 'component.type', message: `${component.name} has an unsupported component type.`, componentIds: [component.id] })
    }
    if (!component.name.trim() || component.name.length > 120) {
      issues.push({ code: 'component.name', message: 'Component names must contain 1 to 120 characters.', componentIds: [component.id] })
    }
    if (component.description.length > 1_000) {
      issues.push({ code: 'component.description', message: `${component.name} description must not exceed 1,000 characters.`, componentIds: [component.id] })
    }
    if (!dataClassifications.has(component.dataClassification)) {
      issues.push({ code: 'component.classification', message: `${component.name} has an unsupported data classification.`, componentIds: [component.id] })
    }
    if (!boundaryIds.has(component.trustBoundaryId)) {
      issues.push({ code: 'component.trust-boundary', message: `${component.name} refers to a trust boundary that does not exist.`, componentIds: [component.id] })
    }
    for (const key of controlKeys) {
      if (!controlDeclarations.has(component.controls[key])) {
        issues.push({ code: 'component.control', message: `${component.name} has an unsupported declaration for ${key}.`, componentIds: [component.id] })
      }
    }
    if (!Number.isFinite(component.position.x) || !Number.isFinite(component.position.y)) {
      issues.push({ code: 'component.position', message: `${component.name} has an invalid canvas position.`, componentIds: [component.id] })
    }
    if (component.type !== 'client' && (!Number.isFinite(component.serviceLatencyMs) || component.serviceLatencyMs < 1 || component.serviceLatencyMs > 60_000)) {
      issues.push({ code: 'component.latency', message: `${component.name} service latency must be between 1 and 60,000 ms.`, componentIds: [component.id] })
    }
    if (!Number.isInteger(component.concurrency) || component.concurrency < 1 || component.concurrency > 1_000) {
      issues.push({ code: 'component.concurrency', message: `${component.name} concurrency must be an integer from 1 to 1,000.`, componentIds: [component.id] })
    }
    if (!Number.isInteger(component.replicas) || component.replicas < 1 || component.replicas > 25) {
      issues.push({ code: 'component.replicas', message: `${component.name} replicas must be an integer from 1 to 25.`, componentIds: [component.id] })
    }
    if (component.queueCapacity !== null && (!Number.isInteger(component.queueCapacity) || component.queueCapacity < 1 || component.queueCapacity > 100_000)) {
      issues.push({ code: 'component.queue-capacity', message: `${component.name} queue capacity must be unbounded or an integer from 1 to 100,000.`, componentIds: [component.id] })
    }
    if (!Number.isFinite(component.availability) || component.availability < 0 || component.availability > 1) {
      issues.push({ code: 'component.availability', message: `${component.name} availability must be a value from 0 to 1.`, componentIds: [component.id] })
    }
    if (!Number.isFinite(component.timeoutMs) || component.timeoutMs < 1 || component.timeoutMs > 60_000) {
      issues.push({ code: 'component.timeout', message: `${component.name} timeout must be between 1 and 60,000 ms.`, componentIds: [component.id] })
    }
  }

  const connectionIds = new Set<string>()
  const outgoing = new Map<string, string[]>()
  const incoming = new Map<string, number>()
  for (const connection of architecture.connections) {
    if (!connection.id || connectionIds.has(connection.id)) {
      issues.push({ code: 'connection.id', message: `Connection identifiers must be unique: "${connection.id}".` })
    }
    connectionIds.add(connection.id)
    if (!componentById.has(connection.source) || !componentById.has(connection.target)) {
      issues.push({ code: 'connection.endpoint', message: 'A connection refers to a component that does not exist.', componentIds: [connection.source, connection.target] })
      continue
    }
    if (connection.source === connection.target) {
      issues.push({ code: 'connection.self-loop', message: 'A component cannot connect to itself.', componentIds: [connection.source] })
    }
    outgoing.set(connection.source, [...(outgoing.get(connection.source) ?? []), connection.target])
    incoming.set(connection.target, (incoming.get(connection.target) ?? 0) + 1)
  }

  const sources = architecture.components.filter((component) => component.type === 'client')
  if (sources.length === 0) {
    issues.push({ code: 'architecture.source', message: 'Add a client workload source before running a simulation.' })
  }
  for (const source of sources) {
    if (!(outgoing.get(source.id)?.length)) {
      issues.push({ code: 'architecture.source-route', message: `${source.name} needs an outgoing connection.`, componentIds: [source.id] })
    }
  }

  const state = new Map<string, 'visiting' | 'visited'>()
  const visit = (id: string, path: string[]): void => {
    if (state.get(id) === 'visiting') {
      issues.push({
        code: 'architecture.cycle',
        message: 'Cycles are not supported by this simulation model. Remove the loop or split it into a separate scenario.',
        componentIds: [...path, id],
      })
      return
    }
    if (state.get(id) === 'visited') return
    state.set(id, 'visiting')
    for (const target of outgoing.get(id) ?? []) visit(target, [...path, id])
    state.set(id, 'visited')
  }
  for (const component of architecture.components) visit(component.id, [])

  for (const component of architecture.components) {
    if (component.type !== 'client' && (incoming.get(component.id) ?? 0) === 0) {
      issues.push({ code: 'architecture.unreachable', message: `${component.name} has no incoming data flow.`, componentIds: [component.id] })
    }
  }
  return issues
}

export function validateSimulationConfiguration(configuration: SimulationConfiguration): ValidationIssue[] {
  const issues: ValidationIssue[] = []
  if (!Number.isInteger(configuration.durationMs) || configuration.durationMs < 1_000 || configuration.durationMs > 3_600_000) {
    issues.push({ code: 'simulation.duration', message: 'Simulation duration must be from 1 to 3,600 seconds.' })
  }
  if (!Number.isFinite(configuration.arrivalRatePerSecond) || configuration.arrivalRatePerSecond <= 0 || configuration.arrivalRatePerSecond > 1_000) {
    issues.push({ code: 'simulation.rate', message: 'Workload rate must be greater than 0 and no more than 1,000 requests per second.' })
  }
  if (!Number.isInteger(configuration.requestTimeoutMs) || configuration.requestTimeoutMs < 1 || configuration.requestTimeoutMs > 60_000) {
    issues.push({ code: 'simulation.timeout', message: 'Request timeout must be from 1 to 60,000 ms.' })
  }
  if (!Number.isInteger(configuration.seed) || configuration.seed < 0 || configuration.seed > 0xffff_ffff) {
    issues.push({ code: 'simulation.seed', message: 'Seed must be an unsigned 32-bit integer.' })
  }
  return issues
}
