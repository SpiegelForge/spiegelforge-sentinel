import { defineStore } from 'pinia'
import { createExampleProject, type ExampleId } from '../domain/examples'
import {
  createComponent,
  projectSchemaVersion,
  type Architecture,
  type ArchitectureComponent,
  type ArchitectureConnection,
  type ComponentKind,
  type DecisionRecord,
  type DesignProposal,
  type Project,
} from '../domain/model'
import { evaluateSecurityRules } from '../security/rules'

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function newId(prefix: string): string {
  return `${prefix}-${crypto.randomUUID()}`
}

export const useWorkspaceStore = defineStore('workspace', {
  state: () => ({
    project: createExampleProject('digital-service'),
    selectedComponentId: null as string | null,
    selectedConnectionId: null as string | null,
    undoHistory: [] as Architecture[],
    redoHistory: [] as Architecture[],
  }),

  getters: {
    selectedComponent(state): ArchitectureComponent | null {
      return state.project.architecture.components.find((component) => component.id === state.selectedComponentId) ?? null
    },
    undoAvailable(state): boolean {
      return state.undoHistory.length > 0
    },
    redoAvailable(state): boolean {
      return state.redoHistory.length > 0
    },
  },

  actions: {
    replaceProject(project: Project) {
      this.project = clone(project)
      this.undoHistory = []
      this.redoHistory = []
      this.selectedComponentId = null
      this.selectedConnectionId = null
      this.refreshFindings()
    },

    loadExample(exampleId: ExampleId) {
      this.replaceProject(createExampleProject(exampleId))
    },

    renameProject(name: string) {
      const trimmed = name.trim().slice(0, 120)
      if (!trimmed) return
      this.project.name = trimmed
      this.commitArchitecture({
        ...clone(this.project.architecture),
        name: trimmed,
      })
    },

    addComponent(type: ComponentKind) {
      if (this.project.architecture.components.length >= 100) {
        throw new Error('An architecture can contain at most 100 components.')
      }
      const count = this.project.architecture.components.filter((component) => component.type === type).length + 1
      const component = createComponent(
        newId(type),
        type,
        `${componentLabel(type)} ${count}`,
        { x: 80 + (this.project.architecture.components.length % 4) * 235, y: 80 + Math.floor(this.project.architecture.components.length / 4) * 150 },
        {
          trustBoundaryId: this.project.architecture.trustBoundaries[0]?.id ?? 'boundary-trusted',
        },
      )
      if (this.project.architecture.components.length === 0 && this.project.architecture.trustBoundaries.length === 0) {
        this.commitArchitecture({
          ...clone(this.project.architecture),
          trustBoundaries: [{ id: 'boundary-trusted', name: 'Service network', description: 'Default modeled trust zone.' }],
          components: [component],
        })
      } else {
        this.commitArchitecture({
          ...clone(this.project.architecture),
          components: [...this.project.architecture.components, component],
        })
      }
      this.selectedComponentId = component.id
      return component.id
    },

    updateComponent(componentId: string, changes: Partial<ArchitectureComponent>) {
      const architecture = clone(this.project.architecture)
      const component = architecture.components.find((item) => item.id === componentId)
      if (!component) return
      Object.assign(component, changes)
      if (changes.controls) component.controls = { ...component.controls, ...changes.controls }
      this.commitArchitecture(architecture)
    },

    updateNodePositions(positions: Array<{ id: string; position: { x: number; y: number } }>) {
      const architecture = clone(this.project.architecture)
      const positionById = new Map(positions.map((entry) => [entry.id, entry.position]))
      for (const component of architecture.components) {
        const position = positionById.get(component.id)
        if (position) component.position = { ...position }
      }
      this.commitArchitecture(architecture)
    },

    removeComponent(componentId: string) {
      this.commitArchitecture({
        ...clone(this.project.architecture),
        components: this.project.architecture.components.filter((component) => component.id !== componentId),
        connections: this.project.architecture.connections.filter(
          (connection) => connection.source !== componentId && connection.target !== componentId,
        ),
      })
      if (this.selectedComponentId === componentId) this.selectedComponentId = null
      this.selectedConnectionId = null
    },

    addConnection(source: string, target: string): string | null {
      if (source === target) return 'Connect two different components.'
      if (!this.project.architecture.components.some((component) => component.id === source)
        || !this.project.architecture.components.some((component) => component.id === target)) {
        return 'Both connection endpoints must exist in the architecture.'
      }
      const existing = this.project.architecture.connections.find(
        (connection) => connection.source === source && connection.target === target,
      )
      if (existing) return 'That data flow already exists.'
      const connection: ArchitectureConnection = {
        id: newId('flow'),
        source,
        target,
        label: '',
      }
      this.commitArchitecture({
        ...clone(this.project.architecture),
        connections: [...this.project.architecture.connections, connection],
      })
      this.selectedConnectionId = connection.id
      return null
    },

    updateConnectionLabel(connectionId: string, label: string) {
      const architecture = clone(this.project.architecture)
      const connection = architecture.connections.find((item) => item.id === connectionId)
      if (!connection) return
      connection.label = label.slice(0, 120)
      this.commitArchitecture(architecture)
    },

    removeConnection(connectionId: string) {
      this.commitArchitecture({
        ...clone(this.project.architecture),
        connections: this.project.architecture.connections.filter((connection) => connection.id !== connectionId),
      })
      this.selectedConnectionId = null
    },

    saveRevision(label: string) {
      const trimmed = label.trim().slice(0, 120)
      if (!trimmed) throw new Error('Enter a revision name before saving.')
      if (this.project.revisions.length >= 100) throw new Error('A project can store at most 100 architecture revisions.')
      this.project.revisions.push({
        id: newId('revision'),
        label: trimmed,
        savedAt: new Date().toISOString(),
        architecture: clone(this.project.architecture),
      })
    },

    addDecision(decision: Omit<DecisionRecord, 'id' | 'createdAt'>) {
      if (this.project.decisions.length >= 100) throw new Error('A project can store at most 100 architecture decisions.')
      this.project.decisions.push({
        ...decision,
        id: newId('adr'),
        createdAt: new Date().toISOString(),
      })
    },

    addProposal(proposal: Omit<DesignProposal, 'id' | 'createdAt' | 'status'>) {
      if (this.project.proposals.length >= 100) throw new Error('A project can store at most 100 proposals.')
      const saved: DesignProposal = {
        ...proposal,
        id: newId('proposal'),
        status: 'proposed',
        createdAt: new Date().toISOString(),
      }
      this.project.proposals.push(saved)
      return saved.id
    },

    resolveProposal(proposalId: string, accepted: boolean) {
      const proposal = this.project.proposals.find((item) => item.id === proposalId)
      if (!proposal || proposal.status !== 'proposed') return
      if (!accepted) {
        this.addDecision({
          title: proposal.title,
          status: 'rejected',
          context: proposal.rationale,
          decision: 'Rejected the proposal after human review.',
          consequences: 'No architecture component was changed.',
          evidenceIds: [...proposal.evidenceIds],
        })
        proposal.status = 'rejected'
        return
      }

      const component = this.project.architecture.components.find((item) => item.id === proposal.componentId)
      if (!component || component.replicas !== proposal.beforeValue || proposal.afterValue > 25) {
        throw new Error('This proposal no longer matches the architecture. Review it again before applying.')
      }
      if (this.project.revisions.length > 98 || this.project.decisions.length >= 100) {
        throw new Error('The project has reached its revision or decision limit. Remove older records before accepting this proposal.')
      }

      this.saveRevision(`Before: ${proposal.title}`)
      this.updateComponent(component.id, { replicas: proposal.afterValue })
      proposal.status = 'accepted'
      this.saveRevision(`Accepted: ${proposal.title}`)
      this.addDecision({
        title: proposal.title,
        status: 'accepted',
        context: proposal.rationale,
        decision: `Accepted proposed replica change for ${component.name}: ${proposal.beforeValue} to ${proposal.afterValue}.`,
        consequences: 'Validate this model change with equivalent scenarios. The proposal is not evidence that a deployed system has changed.',
        evidenceIds: [...proposal.evidenceIds],
      })
    },

    setSimulationResult(result: Project['lastSimulation']) {
      this.project.lastSimulation = result
      this.project.updatedAt = new Date().toISOString()
    },

    setFindingReviewStatus(findingId: string, reviewStatus: 'accepted' | 'dismissed') {
      const finding = this.project.findings.find((item) => item.id === findingId)
      if (finding) finding.reviewStatus = reviewStatus
    },

    undo() {
      const previous = this.undoHistory.pop()
      if (!previous) return
      this.redoHistory.push(clone(this.project.architecture))
      this.project.architecture = previous
      this.refreshFindings()
    },

    redo() {
      const next = this.redoHistory.pop()
      if (!next) return
      this.undoHistory.push(clone(this.project.architecture))
      this.project.architecture = next
      this.refreshFindings()
    },

    refreshFindings() {
      const reviewStates = new Map(this.project.findings.map((finding) => [finding.id, finding.reviewStatus]))
      this.project.findings = evaluateSecurityRules(this.project.architecture).map((finding) => ({
        ...finding,
        reviewStatus: reviewStates.get(finding.id) ?? finding.reviewStatus,
      }))
      this.project.updatedAt = new Date().toISOString()
    },

    commitArchitecture(architecture: Architecture) {
      this.undoHistory.push(clone(this.project.architecture))
      if (this.undoHistory.length > 50) this.undoHistory.shift()
      this.redoHistory = []
      this.project.architecture = architecture
      this.project.name = architecture.name
      this.refreshFindings()
    },

    createNewProject(name: string) {
      const project = createExampleProject('digital-service')
      project.id = newId('project')
      project.name = name.trim().slice(0, 120) || 'Untitled architecture'
      project.architecture.id = newId('architecture')
      project.architecture.name = project.name
      project.architecture.description = 'A new synthetic architecture workspace.'
      project.architecture.components = []
      project.architecture.connections = []
      project.revisions = []
      project.findings = []
      project.decisions = []
      project.proposals = []
      project.lastSimulation = null
      project.schemaVersion = projectSchemaVersion
      this.replaceProject(project)
    },
  },
})

function componentLabel(type: ComponentKind): string {
  const labels: Record<ComponentKind, string> = {
    client: 'Workload source',
    gateway: 'Gateway',
    service: 'Application service',
    database: 'Database',
    cache: 'Cache',
    queue: 'Message queue',
    worker: 'Background worker',
    external: 'External dependency',
  }
  return labels[type]
}
