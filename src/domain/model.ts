export const projectSchemaVersion = 1 as const
export const simulationEngineVersion = '1.0.0' as const

export type ComponentKind =
  | 'client'
  | 'gateway'
  | 'service'
  | 'database'
  | 'cache'
  | 'queue'
  | 'worker'
  | 'external'

export type DataClassification = 'public' | 'internal' | 'confidential' | 'restricted'
export type ControlDeclaration = 'declared' | 'absent' | 'unknown' | 'assumed'
export type ControlKey =
  | 'authentication'
  | 'authorization'
  | 'transportEncryption'
  | 'rateLimiting'
  | 'auditLogging'
  | 'resilience'
export type SecurityControls = Record<ControlKey, ControlDeclaration>

export interface ArchitectureComponent {
  id: string
  type: ComponentKind
  name: string
  description: string
  position: { x: number; y: number }
  serviceLatencyMs: number
  concurrency: number
  replicas: number
  queueCapacity: number | null
  availability: number
  timeoutMs: number
  dataClassification: DataClassification
  trustBoundaryId: string
  controls: SecurityControls
}

export interface ArchitectureConnection {
  id: string
  source: string
  target: string
  label: string
}

export interface TrustBoundary {
  id: string
  name: string
  description: string
}

export interface Architecture {
  id: string
  name: string
  description: string
  components: ArchitectureComponent[]
  connections: ArchitectureConnection[]
  trustBoundaries: TrustBoundary[]
}

export type ScenarioId =
  | 'baseline'
  | 'traffic-spike'
  | 'service-failure'
  | 'database-degradation'
  | 'queue-saturation'
  | 'abusive-traffic'
  | 'dependency-outage'
  | 'recovery-after-failure'

export interface SimulationConfiguration {
  durationMs: number
  arrivalRatePerSecond: number
  requestTimeoutMs: number
  seed: number
  scenario: ScenarioId
}

export interface ArchitectureRevision {
  id: string
  label: string
  savedAt: string
  architecture: Architecture
}

export interface EvidenceReference {
  id: string
  label: string
  detail: string
  componentIds: string[]
}

export interface SecurityFinding {
  id: string
  ruleId: string
  ruleVersion: string
  title: string
  description: string
  severity: 'high' | 'medium' | 'low'
  confidence: 'high' | 'medium' | 'low'
  componentIds: string[]
  evidence: EvidenceReference[]
  assumptions: string[]
  recommendation: string
  reviewStatus: 'needs-review' | 'accepted' | 'dismissed'
}

export interface DecisionRecord {
  id: string
  title: string
  status: 'proposed' | 'accepted' | 'rejected' | 'superseded'
  context: string
  decision: string
  consequences: string
  evidenceIds: string[]
  createdAt: string
}

export interface DesignProposal {
  id: string
  title: string
  status: 'proposed' | 'accepted' | 'rejected'
  componentId: string
  field: 'replicas'
  beforeValue: number
  afterValue: number
  rationale: string
  evidenceIds: string[]
  source: 'curated-example' | 'local-ai'
  createdAt: string
}

export type RequestOutcome = 'completed' | 'rejected' | 'dropped' | 'timed-out'

export interface ComponentMetrics {
  componentId: string
  visits: number
  rejected: number
  maximumQueueDepth: number
  meanQueueWaitMs: number | null
  utilization: number | null
  availability: number | null
}

export interface SimulationMetrics {
  generated: number
  completed: number
  rejected: number
  dropped: number
  timedOut: number
  inFlight: number
  successfulThroughputPerSecond: number | null
  errorRate: number | null
  meanLatencyMs: number | null
  medianLatencyMs: number | null
  p95LatencyMs: number | null
  p99LatencyMs: number | null
  components: ComponentMetrics[]
}

export interface SimulationResult {
  engineVersion: typeof simulationEngineVersion
  status: 'complete' | 'cancelled' | 'limit-reached'
  statusDetail: string | null
  scenarioNote: string | null
  configuration: SimulationConfiguration
  metrics: SimulationMetrics
  terminalOutcomes: Record<RequestOutcome, number>
  eventCount: number
  simulatedThroughMs: number
  evidenceId: string
}

export interface Project {
  schemaVersion: typeof projectSchemaVersion
  id: string
  name: string
  updatedAt: string
  architecture: Architecture
  revisions: ArchitectureRevision[]
  findings: SecurityFinding[]
  decisions: DecisionRecord[]
  proposals: DesignProposal[]
  lastSimulation: SimulationResult | null
}

export const defaultControls = (): SecurityControls => ({
  authentication: 'unknown',
  authorization: 'unknown',
  transportEncryption: 'unknown',
  rateLimiting: 'unknown',
  auditLogging: 'unknown',
  resilience: 'unknown',
})

export function createComponent(
  id: string,
  type: ComponentKind,
  name: string,
  position: { x: number; y: number },
  overrides: Partial<ArchitectureComponent> = {},
): ArchitectureComponent {
  return {
    id,
    type,
    name,
    description: '',
    position,
    serviceLatencyMs: type === 'client' ? 0 : 50,
    concurrency: 1,
    replicas: 1,
    queueCapacity: type === 'queue' ? 100 : null,
    availability: 1,
    timeoutMs: 2000,
    dataClassification: 'internal',
    trustBoundaryId: 'boundary-trusted',
    controls: defaultControls(),
    ...overrides,
  }
}
