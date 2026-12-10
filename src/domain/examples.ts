import {
  createComponent,
  defaultControls,
  projectSchemaVersion,
  type Architecture,
  type ComponentKind,
  type Project,
  type SecurityControls,
} from './model'
import { evaluateSecurityRules } from '../security/rules'

export type ExampleId = 'digital-service' | 'event-processing' | 'restricted-service'

const controls = (declared: Partial<SecurityControls> = {}): SecurityControls => ({
  ...defaultControls(),
  ...declared,
})

function makeProject(architecture: Architecture): Project {
  const savedAt = new Date().toISOString()
  const project: Project = {
    schemaVersion: projectSchemaVersion,
    id: `project-${architecture.id}`,
    name: architecture.name,
    updatedAt: savedAt,
    architecture,
    revisions: [
      {
        id: `revision-${architecture.id}-baseline`,
        label: 'Baseline',
        savedAt,
        architecture: structuredClone(architecture),
      },
    ],
    findings: [],
    decisions: [],
    proposals: [],
    lastSimulation: null,
  }
  project.findings = evaluateSecurityRules(project.architecture)
  return project
}

function component(
  id: string,
  type: ComponentKind,
  name: string,
  x: number,
  y: number,
  options: Parameters<typeof createComponent>[4] = {},
) {
  return createComponent(id, type, name, { x, y }, options)
}

export function createExampleProject(exampleId: ExampleId): Project {
  if (exampleId === 'digital-service') {
    return makeProject({
      id: 'public-digital-service',
      name: 'Northstar Public Service',
      description: 'Synthetic citizen-facing service with a shared database capacity limit.',
      trustBoundaries: [
        { id: 'boundary-public', name: 'Public edge', description: 'Untrusted browser clients.' },
        { id: 'boundary-trusted', name: 'Service network', description: 'Fictional private application tier.' },
      ],
      components: [
        component('web-clients', 'client', 'Web clients', 0, 100, {
          trustBoundaryId: 'boundary-public',
          dataClassification: 'public',
        }),
        component('edge-gateway', 'gateway', 'API gateway', 230, 100, {
          serviceLatencyMs: 12,
          replicas: 2,
          trustBoundaryId: 'boundary-public',
          controls: controls({ authentication: 'declared', rateLimiting: 'declared', transportEncryption: 'declared' }),
        }),
        component('profile-service', 'service', 'Profile service', 470, 100, {
          serviceLatencyMs: 35,
          replicas: 2,
          concurrency: 4,
          controls: controls({ authentication: 'declared', authorization: 'declared', resilience: 'declared' }),
        }),
        component('session-cache', 'cache', 'Session cache', 710, 100, {
          serviceLatencyMs: 5,
          replicas: 2,
          concurrency: 8,
          controls: controls({ transportEncryption: 'declared' }),
        }),
        component('profile-db', 'database', 'Profile database', 950, 100, {
          serviceLatencyMs: 85,
          concurrency: 2,
          dataClassification: 'confidential',
          controls: controls({ authentication: 'declared', authorization: 'unknown', transportEncryption: 'declared', auditLogging: 'declared' }),
        }),
      ],
      connections: [
        { id: 'web-gateway', source: 'web-clients', target: 'edge-gateway', label: 'HTTPS' },
        { id: 'gateway-profile', source: 'edge-gateway', target: 'profile-service', label: 'Request' },
        { id: 'profile-cache', source: 'profile-service', target: 'session-cache', label: 'Lookup' },
        { id: 'cache-database', source: 'session-cache', target: 'profile-db', label: 'Miss' },
      ],
    })
  }

  if (exampleId === 'event-processing') {
    return makeProject({
      id: 'event-processing',
      name: 'Fjord Event Processing',
      description: 'Synthetic order events flow through a bounded queue and worker pool.',
      trustBoundaries: [
        { id: 'boundary-public', name: 'Ingress', description: 'Synthetic event producers.' },
        { id: 'boundary-trusted', name: 'Processing zone', description: 'Fictional internal workers and storage.' },
      ],
      components: [
        component('event-producers', 'client', 'Event producers', 0, 130, {
          trustBoundaryId: 'boundary-public',
          dataClassification: 'internal',
        }),
        component('ingress-api', 'gateway', 'Ingress API', 240, 130, {
          serviceLatencyMs: 18,
          replicas: 2,
          controls: controls({ authentication: 'declared', rateLimiting: 'declared', auditLogging: 'declared' }),
        }),
        component('orders-queue', 'queue', 'Orders queue', 480, 130, {
          serviceLatencyMs: 2,
          concurrency: 1,
          queueCapacity: 80,
          controls: controls({ resilience: 'declared', transportEncryption: 'unknown' }),
        }),
        component('order-workers', 'worker', 'Order workers', 720, 130, {
          serviceLatencyMs: 160,
          replicas: 2,
          concurrency: 2,
          controls: controls({ authentication: 'declared', authorization: 'declared', auditLogging: 'declared' }),
        }),
        component('orders-db', 'database', 'Orders database', 960, 130, {
          serviceLatencyMs: 45,
          dataClassification: 'confidential',
          controls: controls({ authentication: 'declared', transportEncryption: 'declared', auditLogging: 'declared' }),
        }),
      ],
      connections: [
        { id: 'producer-ingress', source: 'event-producers', target: 'ingress-api', label: 'Submit event' },
        { id: 'ingress-queue', source: 'ingress-api', target: 'orders-queue', label: 'Enqueue' },
        { id: 'queue-worker', source: 'orders-queue', target: 'order-workers', label: 'Consume' },
        { id: 'worker-db', source: 'order-workers', target: 'orders-db', label: 'Persist' },
      ],
    })
  }

  return makeProject({
    id: 'restricted-service',
    name: 'Harbor Restricted Service',
    description: 'Fictional, synthetic restricted-data service; not based on a real public-sector system.',
    trustBoundaries: [
      { id: 'boundary-public', name: 'Public access zone', description: 'Untrusted client traffic.' },
      { id: 'boundary-trusted', name: 'Restricted service zone', description: 'Fictional protected data processing.' },
    ],
    components: [
      component('public-users', 'client', 'Public users', 0, 150, {
        trustBoundaryId: 'boundary-public',
        dataClassification: 'public',
      }),
      component('public-gateway', 'gateway', 'Edge gateway', 240, 150, {
        trustBoundaryId: 'boundary-public',
        serviceLatencyMs: 15,
        replicas: 2,
        controls: controls({ authentication: 'declared', rateLimiting: 'declared', transportEncryption: 'declared', auditLogging: 'declared' }),
      }),
      component('identity-service', 'service', 'Identity service', 480, 150, {
        serviceLatencyMs: 40,
        replicas: 2,
        controls: controls({ authentication: 'declared', authorization: 'declared', resilience: 'declared', auditLogging: 'declared' }),
      }),
      component('case-service', 'service', 'Restricted record service', 720, 150, {
        serviceLatencyMs: 70,
        concurrency: 3,
        replicas: 2,
        trustBoundaryId: 'boundary-trusted',
        dataClassification: 'restricted',
        controls: controls({ authentication: 'declared', authorization: 'declared', transportEncryption: 'declared', auditLogging: 'declared', resilience: 'declared' }),
      }),
      component('restricted-db', 'database', 'Restricted record store', 960, 150, {
        serviceLatencyMs: 55,
        replicas: 2,
        concurrency: 2,
        trustBoundaryId: 'boundary-trusted',
        dataClassification: 'restricted',
        controls: controls({ authentication: 'declared', authorization: 'declared', transportEncryption: 'declared', auditLogging: 'declared', resilience: 'declared' }),
      }),
    ],
    connections: [
      { id: 'users-gateway', source: 'public-users', target: 'public-gateway', label: 'Encrypted request' },
      { id: 'gateway-identity', source: 'public-gateway', target: 'identity-service', label: 'Authenticate' },
      { id: 'identity-cases', source: 'identity-service', target: 'case-service', label: 'Authorized query' },
      { id: 'cases-store', source: 'case-service', target: 'restricted-db', label: 'Restricted data' },
    ],
  })
}
