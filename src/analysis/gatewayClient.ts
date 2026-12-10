import type { Project } from '../domain/model'

const gatewayBaseUrl = 'http://127.0.0.1:5182'

export interface GatewayStatus {
  status: string
  modelConfigured: boolean
}

export interface AiAnalysisObservation {
  title: string
  detail: string
  evidenceIds: string[]
}

export interface AiAnalysisProposal {
  title: string
  componentId: string
  beforeReplicas: number
  afterReplicas: number
  rationale: string
  evidenceIds: string[]
}

export interface AiAnalysisResult {
  summary: string
  observations: AiAnalysisObservation[]
  proposals: AiAnalysisProposal[]
  generatedAt: string
  provider: 'Ollama (local)'
}

export async function getLocalGatewayStatus(signal?: AbortSignal): Promise<GatewayStatus> {
  const response = await fetch(`${gatewayBaseUrl}/health`, {
    headers: { Accept: 'application/json' },
    signal,
  })
  if (!response.ok) {
    throw await createGatewayError(response)
  }
  const status: unknown = await response.json()
  if (!isRecord(status) || typeof status.status !== 'string' || typeof status.modelConfigured !== 'boolean') {
    throw new Error('The local AI gateway returned an invalid status response.')
  }
  return { status: status.status, modelConfigured: status.modelConfigured }
}

export async function analyzeArchitecture(
  project: Project,
  consentAcknowledged: boolean,
  signal?: AbortSignal,
): Promise<AiAnalysisResult> {
  if (!consentAcknowledged) {
    throw new Error('Explicit consent is required before sending project data to the local AI gateway.')
  }

  const response = await fetch(`${gatewayBaseUrl}/api/v1/analysis`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(buildAnalysisPayload(project)),
    signal,
  })
  if (!response.ok) {
    throw await createGatewayError(response)
  }

  const body: unknown = await response.json()
  return parseAnalysisResponse(body, project)
}

export function getAnalysisContextFingerprint(project: Project): string {
  return JSON.stringify(buildAnalysisPayload(project))
}

function buildAnalysisPayload(project: Project): Record<string, unknown> {
  const architecture = project.architecture
  const simulation = project.lastSimulation?.status === 'complete' ? project.lastSimulation : null
  return {
    consentAcknowledged: true,
    architecture: {
      name: architecture.name,
      description: architecture.description,
      components: architecture.components.map((component) => ({
        id: component.id,
        type: component.type,
        name: component.name,
        description: component.description,
        replicas: component.replicas,
        serviceLatencyMs: component.serviceLatencyMs,
        concurrency: component.concurrency,
        availability: component.availability,
        dataClassification: component.dataClassification,
        trustBoundaryId: component.trustBoundaryId,
        controls: component.controls,
      })),
      connections: architecture.connections.map(({ id, source, target, label }) => ({ id, source, target, label })),
      trustBoundaries: architecture.trustBoundaries.map(({ id, name, description }) => ({ id, name, description })),
    },
    findings: project.findings.map((finding) => ({
      id: finding.id,
      title: finding.title,
      severity: finding.severity,
      description: finding.description,
      recommendation: finding.recommendation,
      componentIds: finding.componentIds,
      evidence: finding.evidence.map(({ id, label, detail, componentIds }) => ({
        id,
        label,
        detail,
        componentIds,
      })),
    })),
    simulation: simulation && {
      evidenceId: simulation.evidenceId,
      scenario: simulation.configuration.scenario,
      status: simulation.status,
      generated: simulation.metrics.generated,
      completed: simulation.metrics.completed,
      rejected: simulation.metrics.rejected,
      dropped: simulation.metrics.dropped,
      timedOut: simulation.metrics.timedOut,
      inFlight: simulation.metrics.inFlight,
      p95LatencyMs: simulation.metrics.p95LatencyMs,
      components: simulation.metrics.components.map(({ componentId, utilization, maximumQueueDepth, availability }) => ({
        componentId,
        utilization,
        maximumQueueDepth,
        availability,
      })),
    },
  }
}

function parseAnalysisResponse(value: unknown, project: Project): AiAnalysisResult {
  if (!isRecord(value)
    || !isString(value.summary, 1_200)
    || !Array.isArray(value.observations)
    || value.observations.length > 8
    || !Array.isArray(value.proposals)
    || value.proposals.length > 1
    || !isString(value.generatedAt, 64)
    || Number.isNaN(Date.parse(value.generatedAt))
    || value.provider !== 'Ollama (local)') {
    throw new Error('The local AI gateway returned an invalid analysis response.')
  }

  const availableEvidence = getAvailableEvidenceIds(project)
  const components = new Map(project.architecture.components.map((component) => [component.id, component]))
  const observations: AiAnalysisObservation[] = value.observations.map((observation) => {
    if (!isRecord(observation)
      || !isString(observation.title, 160)
      || !isString(observation.detail, 1_200)
      || !isEvidenceList(observation.evidenceIds, availableEvidence)) {
      throw new Error('The local AI gateway returned an observation without valid evidence references.')
    }
    return {
      title: observation.title,
      detail: observation.detail,
      evidenceIds: observation.evidenceIds,
    }
  })

  const proposals: AiAnalysisProposal[] = value.proposals.map((proposal) => {
    if (!isRecord(proposal)
      || !isString(proposal.title, 160)
      || !isString(proposal.componentId, 80)
      || !isInteger(proposal.beforeReplicas)
      || !isInteger(proposal.afterReplicas)
      || proposal.afterReplicas < 1
      || proposal.afterReplicas > 25
      || proposal.beforeReplicas === proposal.afterReplicas
      || !isString(proposal.rationale, 1_200)
      || !isEvidenceList(proposal.evidenceIds, availableEvidence)) {
      throw new Error('The local AI gateway returned a proposal with invalid data or evidence references.')
    }

    const component = components.get(proposal.componentId)
    if (!component || component.replicas !== proposal.beforeReplicas) {
      throw new Error('The local AI proposal does not match the current architecture. Run the analysis again.')
    }

    return {
      title: proposal.title,
      componentId: proposal.componentId,
      beforeReplicas: proposal.beforeReplicas,
      afterReplicas: proposal.afterReplicas,
      rationale: proposal.rationale,
      evidenceIds: proposal.evidenceIds,
    }
  })

  return {
    summary: value.summary,
    observations,
    proposals,
    generatedAt: value.generatedAt,
    provider: 'Ollama (local)',
  }
}

function getAvailableEvidenceIds(project: Project): Set<string> {
  return new Set([
    ...project.architecture.components.map((component) => `component:${component.id}`),
    ...project.architecture.connections.map((connection) => `flow:${connection.id}`),
    ...project.architecture.trustBoundaries.map((boundary) => `boundary:${boundary.id}`),
    ...project.findings.flatMap((finding) => [
      `finding:${finding.id}`,
      ...finding.evidence.map((evidence) => evidence.id),
    ]),
    ...(project.lastSimulation?.status === 'complete'
      ? [
          project.lastSimulation.evidenceId,
          ...project.lastSimulation.metrics.components.map(
            (metric) => `simulation:${project.lastSimulation!.evidenceId}:${metric.componentId}`,
          ),
        ]
      : []),
  ])
}

function isEvidenceList(value: unknown, availableEvidence: Set<string>): value is string[] {
  return Array.isArray(value)
    && value.length > 0
    && value.length <= 12
    && value.every((item) => isString(item, 120) && availableEvidence.has(item))
    && new Set(value).size === value.length
}

async function createGatewayError(response: Response): Promise<Error> {
  try {
    const body: unknown = await response.json()
    if (isRecord(body) && isString(body.detail, 500)) return new Error(body.detail)
  } catch {
    // Keep the response status useful when the gateway did not return Problem Details.
  }
  return new Error(`The local AI gateway returned HTTP ${response.status}.`)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isString(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= maxLength
}

function isInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value)
}
