import type {
  Architecture,
  ArchitectureComponent,
  EvidenceReference,
  SecurityFinding,
} from '../domain/model'

function finding(
  ruleId: string,
  title: string,
  description: string,
  recommendation: string,
  components: ArchitectureComponent[],
  options: { severity?: SecurityFinding['severity']; confidence?: SecurityFinding['confidence']; assumption?: string } = {},
): SecurityFinding {
  const componentIds = components.map((component) => component.id).sort()
  const evidence: EvidenceReference[] = components.map((component) => ({
    id: `${ruleId}:${component.id}`,
    label: `${component.name} model configuration`,
    detail: `${component.type}; controls: ${Object.entries(component.controls).map(([name, value]) => `${name}=${value}`).join(', ')}; classification=${component.dataClassification}; replicas=${component.replicas}; queueCapacity=${component.queueCapacity ?? 'unbounded'}.`,
    componentIds: [component.id],
  }))

  return {
    id: `${ruleId}:${componentIds.join(',')}`,
    ruleId,
    ruleVersion: '1.0.0',
    title,
    description,
    severity: options.severity ?? 'medium',
    confidence: options.confidence ?? 'high',
    componentIds,
    evidence,
    assumptions: [options.assumption ?? 'The finding is based only on architecture metadata entered by the user; no implementation was inspected.'],
    recommendation,
    reviewStatus: 'needs-review',
  }
}

function hasPublicEntry(architecture: Architecture, component: ArchitectureComponent): boolean {
  return architecture.connections.some((connection) => {
    if (connection.target !== component.id) return false
    return architecture.components.some(
      (source) => source.id === connection.source && source.type === 'client',
    )
  })
}

export function evaluateSecurityRules(architecture: Architecture): SecurityFinding[] {
  const findings: SecurityFinding[] = []
  const byId = new Map(architecture.components.map((component) => [component.id, component]))

  for (const component of architecture.components) {
    if (hasPublicEntry(architecture, component)) {
      for (const control of ['authentication', 'rateLimiting'] as const) {
        const declaration = component.controls[control]
        if (declaration === 'absent') {
          findings.push(finding(
            `SEC-ENTRY-${control.toUpperCase()}`,
            control === 'authentication' ? 'Authentication is declared absent at the public entry' : 'Rate limiting is declared absent at the public entry',
            `${component.name} is directly exposed to the modeled client workload and its ${control} control is explicitly marked absent.`,
            control === 'authentication'
              ? 'Document and verify an appropriate authentication mechanism before accepting sensitive operations.'
              : 'Define a rate limit and rejection behavior, then validate it under the synthetic traffic-spike scenario.',
            [component],
            { severity: 'high' },
          ))
        } else if (declaration === 'unknown') {
          findings.push(finding(
            `SEC-ENTRY-${control.toUpperCase()}-UNKNOWN`,
            `${control === 'authentication' ? 'Authentication' : 'Rate limiting'} is undocumented at the public entry`,
            `${component.name} is exposed to client traffic, but the model does not describe its ${control} control.`,
            `Record whether ${control} is implemented, absent, or intentionally assumed, then review the boundary-crossing design.`,
            [component],
            { severity: 'medium', confidence: 'low', assumption: 'Unknown means undocumented, not confirmed absent.' },
          ))
        }
      }
    }

    if (component.queueCapacity === null && component.type !== 'client') {
      findings.push(finding(
        'SEC-RESOURCE-UNBOUNDED-QUEUE',
        'Queue capacity is unbounded in the model',
        `${component.name} has no configured waiting-queue limit, so accumulated work may grow until a separate execution limit is reached.`,
        'Set a finite capacity and define explicit backpressure or rejection behavior; exercise the queue-saturation scenario.',
        [component],
        { severity: 'medium' },
      ))
    }

    if (component.type === 'external' && component.controls.transportEncryption !== 'declared') {
      findings.push(finding(
        `SEC-EXTERNAL-TRANSPORT-${component.controls.transportEncryption.toUpperCase()}`,
        component.controls.transportEncryption === 'absent' ? 'Transport protection is declared absent for an external dependency' : 'Transport protection is not verified for an external dependency',
        `${component.name} is modeled as an external dependency without a declared transport-encryption control.`,
        'Document the expected transport protection and validate its implementation outside this architecture model.',
        [component],
        { severity: component.controls.transportEncryption === 'absent' ? 'high' : 'medium', confidence: component.controls.transportEncryption === 'unknown' ? 'low' : 'high' },
      ))
    }

    if (component.dataClassification === 'confidential' || component.dataClassification === 'restricted') {
      for (const control of ['authentication', 'authorization', 'auditLogging'] as const) {
        const declaration = component.controls[control]
        if (declaration === 'absent' || declaration === 'unknown') {
          findings.push(finding(
            `SEC-SENSITIVE-${control.toUpperCase()}-${declaration.toUpperCase()}`,
            `${control === 'auditLogging' ? 'Audit logging' : control} is ${declaration === 'absent' ? 'declared absent' : 'undocumented'} for sensitive data`,
            `${component.name} handles ${component.dataClassification} data and its ${control} declaration is ${declaration}.`,
            `Document the intended ${control} control and have an engineer verify the implementation independently.`,
            [component],
            { severity: declaration === 'absent' ? 'high' : 'medium', confidence: declaration === 'absent' ? 'high' : 'low', assumption: declaration === 'unknown' ? 'Unknown means undocumented; this rule does not infer that the control is absent.' : undefined },
          ))
        }
      }
    }

    if (['database', 'queue', 'worker'].includes(component.type) && component.replicas === 1 && component.controls.resilience !== 'declared') {
      findings.push(finding(
        'SEC-RESILIENCE-SINGLE-INSTANCE',
        `${component.name} is modeled as a single instance`,
        `The ${component.type} has one replica and no declared resilience control, so the model has no alternate instance for this component.`,
        'Assess failover and recovery requirements, then compare a revised architecture with equivalent workloads and seeds.',
        [component],
        { severity: 'medium', confidence: component.controls.resilience === 'absent' ? 'high' : 'medium' },
      ))
    }
  }

  for (const connection of architecture.connections) {
    const source = byId.get(connection.source)
    const target = byId.get(connection.target)
    if (!source || !target || source.trustBoundaryId === target.trustBoundaryId) continue
    const sensitive = source.dataClassification === 'confidential'
      || source.dataClassification === 'restricted'
      || target.dataClassification === 'confidential'
      || target.dataClassification === 'restricted'
    if (sensitive && target.controls.transportEncryption !== 'declared') {
      findings.push(finding(
        `SEC-BOUNDARY-TRANSPORT-${connection.id}`,
        'Sensitive data crosses a modeled trust boundary without declared transport protection',
        `${source.name} connects to ${target.name} across trust-boundary identifiers while at least one endpoint handles confidential or restricted data.`,
        'Document the transport-protection requirement for this flow and verify the actual implementation; a model declaration alone is not proof.',
        [source, target],
        { severity: target.controls.transportEncryption === 'absent' ? 'high' : 'medium', confidence: target.controls.transportEncryption === 'unknown' ? 'low' : 'high' },
      ))
    }
  }

  return findings.sort((left, right) => {
    const rank = { high: 0, medium: 1, low: 2 }
    return rank[left.severity] - rank[right.severity] || left.ruleId.localeCompare(right.ruleId) || left.id.localeCompare(right.id)
  })
}
