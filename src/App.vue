<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue'
import { storeToRefs } from 'pinia'
import {
  Background,
  Controls,
  MiniMap,
  VueFlow,
  type Connection,
  type Edge,
  type Node,
  type NodeDragEvent,
  type NodeMouseEvent,
  type AriaLabelConfig,
} from '@xyflow/vue'
import type { ExampleId } from './domain/examples'
import {
  type ArchitectureComponent,
  type ComponentKind,
  type ControlDeclaration,
  type ControlKey,
  type DecisionRecord,
  type Project,
  type ScenarioId,
  type SimulationConfiguration,
  type SimulationResult,
} from './domain/model'
import { validateArchitecture, validateSimulationConfiguration } from './domain/validation'
import { parseProjectFile, serializeProject, maximumImportBytes } from './data/transfer'
import { ProjectRepository } from './data/projectRepository'
import {
  analyzeArchitecture,
  getAnalysisContextFingerprint,
  getLocalGatewayStatus,
  type AiAnalysisResult,
} from './analysis/gatewayClient'
import { getScenarioNames, createDefaultSimulationConfiguration } from './simulation/scenarios'
import { startSimulationWorker, type SimulationProgress, type SimulationTask } from './simulation/workerClient'
import { useWorkspaceStore } from './stores/workspace'

type ViewId = 'overview' | 'architecture' | 'simulation' | 'security' | 'compare' | 'reports' | 'advisor' | 'settings'
type CanvasNode = Node<{ label: string; kind: ComponentKind }>
type CanvasEdge = Edge

const workspace = useWorkspaceStore()
const { project } = storeToRefs(workspace)
const activeView = ref<ViewId>('overview')
const repository = new ProjectRepository()
const savedProjects = ref<Project[]>([])
const storageState = ref<'loading' | 'saved' | 'saving' | 'error'>('loading')
const storageMessage = ref('')
const storageReady = ref(false)
const globalError = ref('')
const globalStatus = ref('Ready')
const reduceMotion = ref(false)
const projectNameDraft = ref(project.value.name)
const revisionName = ref('')
const selectedRevisionId = ref('')
const selectedFindingSeverity = ref<'all' | 'high' | 'medium' | 'low'>('all')
const connectionSourceId = ref('')
const connectionTargetId = ref('')
const simulationConfiguration = ref<SimulationConfiguration>(createDefaultSimulationConfiguration())
const simulationState = ref<'idle' | 'running' | 'complete' | 'partial' | 'error'>('idle')
const simulationProgress = ref<SimulationProgress | null>(null)
const simulationError = ref('')
const currentTask = shallowRef<SimulationTask | null>(null)
const comparison = ref<{ baseline: SimulationResult; proposed: SimulationResult } | null>(null)
const comparisonError = ref('')
const proposalExplanation = ref('')
const aiConsent = ref(false)
const aiState = ref<'idle' | 'checking' | 'ready' | 'unconfigured' | 'unreachable' | 'running' | 'complete' | 'error' | 'cancelled'>('idle')
const aiMessage = ref('')
const aiAnalysis = ref<AiAnalysisResult | null>(null)
const aiAnalysisProjectId = ref('')
const aiAnalysisContext = ref('')
const aiController = shallowRef<AbortController | null>(null)
const decisionTitle = ref('')
const decisionContext = ref('')
const decisionChoice = ref('')
const decisionConsequences = ref('')
const newProjectName = ref('Untitled architecture')
const graphNodes = shallowRef<CanvasNode[]>([])
const graphEdges = shallowRef<CanvasEdge[]>([])
const flowAriaLabelConfig: Partial<AriaLabelConfig> = { 'handle.ariaLabel': undefined }
const importInput = ref<HTMLInputElement | null>(null)
let saveTimer: number | undefined

const sourceRepositoryUrl = 'https://github.com/SpiegelForge/spiegelforge-sentinel'

const views: Array<{ id: ViewId; label: string; description: string }> = [
  { id: 'overview', label: 'Overview', description: 'Projects and synthetic examples' },
  { id: 'architecture', label: 'Architecture', description: 'Model components and data flows' },
  { id: 'simulation', label: 'Simulation', description: 'Run deterministic resilience scenarios' },
  { id: 'security', label: 'Security', description: 'Review model-based defensive findings' },
  { id: 'compare', label: 'Compare', description: 'Compare architecture revisions' },
  { id: 'advisor', label: 'Advisor', description: 'Run optional local analysis and review proposals' },
  { id: 'reports', label: 'Reports', description: 'Create assessments and decisions' },
  { id: 'settings', label: 'Settings', description: 'Privacy and local data controls' },
]

const examples: Array<{ id: ExampleId; name: string; lesson: string }> = [
  { id: 'digital-service', name: 'Northstar Public Service', lesson: 'Traffic growth reaches a single database capacity constraint.' },
  { id: 'event-processing', name: 'Fjord Event Processing', lesson: 'Queue size and worker throughput shape recovery from a burst.' },
  { id: 'restricted-service', name: 'Harbor Restricted Service', lesson: 'Trust boundaries and declared controls affect model-based findings.' },
]

const componentTypes: Array<{ type: ComponentKind; label: string }> = [
  { type: 'client', label: 'Workload source' },
  { type: 'gateway', label: 'Gateway' },
  { type: 'service', label: 'Application service' },
  { type: 'database', label: 'Database' },
  { type: 'cache', label: 'Cache' },
  { type: 'queue', label: 'Message queue' },
  { type: 'worker', label: 'Background worker' },
  { type: 'external', label: 'External dependency' },
]

const controlLabels: Array<{ key: ControlKey; label: string }> = [
  { key: 'authentication', label: 'Authentication' },
  { key: 'authorization', label: 'Authorization' },
  { key: 'transportEncryption', label: 'Transport protection' },
  { key: 'rateLimiting', label: 'Rate limiting' },
  { key: 'auditLogging', label: 'Audit logging' },
  { key: 'resilience', label: 'Resilience control' },
]

const scenarioNames = getScenarioNames()
const validationIssues = computed(() => validateArchitecture(project.value.architecture))
const configIssues = computed(() => validateSimulationConfiguration(simulationConfiguration.value))
const selectedComponent = computed(() => workspace.selectedComponent)
const selectedConnection = computed(() =>
  project.value.architecture.connections.find((connection) => connection.id === workspace.selectedConnectionId) ?? null,
)
const filteredFindings = computed(() => project.value.findings.filter(
  (finding) => selectedFindingSeverity.value === 'all' || finding.severity === selectedFindingSeverity.value,
))
const selectedRevision = computed(() =>
  project.value.revisions.find((revision) => revision.id === selectedRevisionId.value) ?? null,
)
const pendingProposal = computed(() =>
  project.value.proposals.find((proposal) => proposal.status === 'proposed') ?? null,
)
const aiAnalysisIsStale = computed(() =>
  aiAnalysis.value !== null
  && (aiAnalysisProjectId.value !== project.value.id
    || aiAnalysisContext.value !== getAnalysisContextFingerprint(project.value)),
)
const aiStatusLabel = computed(() => ({
  idle: 'Local AI not checked',
  checking: 'Checking local AI',
  ready: 'Local model ready',
  unconfigured: 'Local model not configured',
  unreachable: 'Local gateway unavailable',
  running: 'Analysis running',
  complete: 'Analysis complete',
  error: 'Analysis needs attention',
  cancelled: 'Analysis cancelled',
})[aiState.value])
const savedRevisionOptions = computed(() => project.value.revisions)
const compareRows = computed(() => {
  if (!comparison.value) return []
  const baseline = comparison.value.baseline.metrics
  const proposed = comparison.value.proposed.metrics
  const metrics: Array<{ key: keyof SimulationResult['metrics']; label: string; unit: string }> = [
    { key: 'successfulThroughputPerSecond', label: 'Successful throughput', unit: 'req/s' },
    { key: 'errorRate', label: 'Error rate', unit: '%' },
    { key: 'meanLatencyMs', label: 'Mean completed latency', unit: 'ms' },
    { key: 'p95LatencyMs', label: 'P95 completed latency', unit: 'ms' },
    { key: 'p99LatencyMs', label: 'P99 completed latency', unit: 'ms' },
    { key: 'generated', label: 'Requests generated', unit: 'requests' },
    { key: 'completed', label: 'Requests completed', unit: 'requests' },
    { key: 'dropped', label: 'Requests dropped', unit: 'requests' },
  ]
  return metrics.map((metric) => {
    const before = baseline[metric.key]
    const after = proposed[metric.key]
    const beforeValue = typeof before === 'number' ? before : null
    const afterValue = typeof after === 'number' ? after : null
    return {
      ...metric,
      before: beforeValue,
      after: afterValue,
      difference: beforeValue === null || afterValue === null ? null : afterValue - beforeValue,
      percent: beforeValue === null || afterValue === null || beforeValue === 0
        ? null
        : ((afterValue - beforeValue) / Math.abs(beforeValue)) * 100,
    }
  })
})

function syncGraph(): void {
  graphNodes.value = project.value.architecture.components.map((component) => ({
    id: component.id,
    type: 'default',
    position: { ...component.position },
    data: { label: component.name, kind: component.type },
    class: `sentinel-node sentinel-node--${component.type}`,
    selectable: true,
    draggable: true,
    deletable: false,
  }))
  graphEdges.value = project.value.architecture.connections.map((connection) => ({
    id: connection.id,
    source: connection.source,
    target: connection.target,
    type: 'smoothstep',
    label: connection.label || undefined,
    selectable: true,
    deletable: false,
  }))
}

watch(() => project.value.architecture, syncGraph, { immediate: true })
watch(() => project.value.name, (name) => {
  projectNameDraft.value = name
})
watch(() => project.value.revisions, (revisions) => {
  if (!revisions.some((revision) => revision.id === selectedRevisionId.value)) {
    selectedRevisionId.value = revisions[0]?.id ?? ''
  }
}, { immediate: true })
watch(() => project.value.architecture.components, (components) => {
  if (!components.some((component) => component.id === connectionSourceId.value)) {
    connectionSourceId.value = components.find((component) => component.type === 'client')?.id ?? components[0]?.id ?? ''
  }
  if (!components.some((component) => component.id === connectionTargetId.value)
    || connectionTargetId.value === connectionSourceId.value) {
    connectionTargetId.value = components.find((component) => component.id !== connectionSourceId.value)?.id ?? ''
  }
}, { immediate: true })
watch(() => project.value, (changedProject) => {
  if (!storageReady.value) return
  storageState.value = 'saving'
  storageMessage.value = ''
  if (saveTimer !== undefined) window.clearTimeout(saveTimer)
  saveTimer = window.setTimeout(() => {
    void saveProject(changedProject)
  }, 450)
}, { deep: true })
watch(() => getAnalysisContextFingerprint(project.value), () => {
  aiConsent.value = false
  aiController.value?.abort()
})
watch(() => project.value.id, () => {
  aiConsent.value = false
  aiController.value?.abort()
})

onMounted(async () => {
  document.title = 'Overview | SpiegelForge Sentinel'
  try {
    savedProjects.value = await repository.list()
    const mostRecent = [...savedProjects.value].sort((left, right) =>
      right.updatedAt.localeCompare(left.updatedAt))[0]
    if (mostRecent) workspace.replaceProject(mostRecent)
    else await repository.save(project.value)
    savedProjects.value = await repository.list()
    storageState.value = 'saved'
    storageReady.value = true
  } catch (error) {
    storageState.value = 'error'
    storageMessage.value = error instanceof Error ? error.message : 'Local project storage could not be opened.'
    storageReady.value = true
  }
})

onBeforeUnmount(() => {
  if (saveTimer !== undefined) window.clearTimeout(saveTimer)
  currentTask.value?.cancel()
  aiController.value?.abort()
})

async function saveProject(changedProject: Project): Promise<void> {
  try {
    await repository.save(changedProject)
    savedProjects.value = await repository.list()
    storageState.value = 'saved'
    storageMessage.value = ''
  } catch (error) {
    storageState.value = 'error'
    storageMessage.value = error instanceof Error ? error.message : 'Project could not be saved to this browser.'
  }
}

function goTo(view: ViewId): void {
  activeView.value = view
  globalError.value = ''
  const label = views.find((item) => item.id === view)?.label ?? 'Workspace'
  globalStatus.value = `${label} opened.`
  document.title = `${label} | SpiegelForge Sentinel`
  void nextTick(() => document.getElementById('page-title')?.focus())
}

function showError(message: string): void {
  globalError.value = message
  globalStatus.value = 'An action needs attention.'
}

function loadExample(exampleId: ExampleId): void {
  workspace.loadExample(exampleId)
  goTo('architecture')
  globalStatus.value = 'Synthetic example loaded.'
  globalError.value = ''
}

function createProject(): void {
  workspace.createNewProject(newProjectName.value)
  goTo('architecture')
  globalStatus.value = 'New local architecture created.'
  globalError.value = ''
}

function openProject(saved: Project): void {
  workspace.replaceProject(saved)
  goTo('architecture')
  globalStatus.value = `${saved.name} opened from this browser.`
}

function duplicateProject(saved: Project): void {
  const duplicate = JSON.parse(JSON.stringify(saved)) as Project
  duplicate.id = `project-${crypto.randomUUID()}`
  duplicate.name = `${saved.name} copy`.slice(0, 120)
  duplicate.architecture.id = `architecture-${crypto.randomUUID()}`
  duplicate.architecture.name = duplicate.name
  duplicate.updatedAt = new Date().toISOString()
  workspace.replaceProject(duplicate)
  goTo('architecture')
  globalStatus.value = 'Project duplicated locally.'
}

async function deleteProject(saved: Project): Promise<void> {
  if (!window.confirm(`Delete "${saved.name}" from this browser? This cannot be undone.`)) return
  try {
    await repository.remove(saved.id)
    savedProjects.value = await repository.list()
    if (project.value.id === saved.id) workspace.createNewProject('Untitled architecture')
    globalStatus.value = 'Project deleted from this browser.'
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The project could not be deleted.')
  }
}

function updateProjectName(): void {
  if (!projectNameDraft.value.trim()) {
    projectNameDraft.value = project.value.name
    showError('Project names cannot be empty.')
    return
  }
  workspace.renameProject(projectNameDraft.value)
}

function addComponent(type: ComponentKind): void {
  try {
    const id = workspace.addComponent(type)
    if (id) globalStatus.value = `${componentTypes.find((item) => item.type === type)?.label ?? 'Component'} added.`
    globalError.value = ''
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The component could not be added.')
  }
}

function selectComponent(componentId: string): void {
  workspace.selectedComponentId = componentId
  workspace.selectedConnectionId = null
}

function handleNodeClick(event: NodeMouseEvent<CanvasNode>): void {
  selectComponent(event.node.id)
}

function handleNodeDragStop(event: NodeDragEvent<CanvasNode>): void {
  workspace.updateNodePositions(event.nodes.map((node) => ({ id: node.id, position: node.position })))
}

function handleConnection(connection: Connection): void {
  if (!connection.source || !connection.target) return
  const error = workspace.addConnection(connection.source, connection.target)
  if (error) {
    showError(error)
    syncGraph()
    return
  }
  globalStatus.value = 'Data flow added.'
  globalError.value = ''
}

function addAccessibleConnection(): void {
  const error = workspace.addConnection(connectionSourceId.value, connectionTargetId.value)
  if (error) {
    showError(error)
    return
  }
  globalStatus.value = 'Data flow added.'
  globalError.value = ''
}

function moveSelectedComponent(dx: number, dy: number): void {
  if (!selectedComponent.value) return
  const { id, position } = selectedComponent.value
  workspace.updateComponent(id, {
    position: {
      x: Math.max(-10_000, Math.min(10_000, position.x + dx)),
      y: Math.max(-10_000, Math.min(10_000, position.y + dy)),
    },
  })
}

function handleEdgeClick(event: { edge: CanvasEdge }): void {
  workspace.selectedConnectionId = event.edge.id
  workspace.selectedComponentId = null
}

function updateSelectedComponent<K extends keyof ArchitectureComponent>(
  key: K,
  value: ArchitectureComponent[K],
): void {
  if (!selectedComponent.value) return
  workspace.updateComponent(selectedComponent.value.id, { [key]: value } as Pick<ArchitectureComponent, K>)
}

function updateNumericField(
  key: 'serviceLatencyMs' | 'concurrency' | 'replicas' | 'timeoutMs' | 'availability',
  event: Event,
): void {
  const raw = (event.target as HTMLInputElement).value
  const value = Number(raw)
  if (!Number.isFinite(value)) {
    showError('Enter a valid number for this component setting.')
    return
  }
  const integerFields = new Set(['concurrency', 'replicas', 'timeoutMs'])
  const bounded = key === 'availability'
    ? Math.max(0, Math.min(1, value))
    : Math.max(1, Math.min(key === 'replicas' ? 25 : key === 'concurrency' ? 1_000 : 60_000, value))
  const normalised = integerFields.has(key) ? Math.round(bounded) : bounded
  updateSelectedComponent(key, normalised)
  globalError.value = ''
}

function updateQueueCapacity(event: Event): void {
  const raw = (event.target as HTMLInputElement).value.trim()
  if (!raw) {
    updateSelectedComponent('queueCapacity', null)
    return
  }
  const capacity = Number(raw)
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100_000) {
    showError('Queue capacity must be unbounded or an integer from 1 to 100,000.')
    return
  }
  updateSelectedComponent('queueCapacity', capacity)
  globalError.value = ''
}

function updateControl(key: ControlKey, value: ControlDeclaration): void {
  if (!selectedComponent.value) return
  workspace.updateComponent(selectedComponent.value.id, {
    controls: { ...selectedComponent.value.controls, [key]: value },
  })
}

function saveRevision(): void {
  try {
    workspace.saveRevision(revisionName.value || `Revision ${project.value.revisions.length + 1}`)
    revisionName.value = ''
    globalStatus.value = 'Architecture revision saved.'
    globalError.value = ''
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The revision could not be saved.')
  }
}

function importProject(event: Event): void {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  if (!file) return
  if (file.size > maximumImportBytes) {
    showError('Project files must be 1 MiB or smaller.')
    input.value = ''
    return
  }
  void file.text().then((text) => {
    const imported = parseProjectFile(text)
    workspace.replaceProject(imported)
    goTo('architecture')
    globalStatus.value = 'Project imported and validated.'
    globalError.value = ''
  }).catch((error: unknown) => {
    showError(error instanceof Error ? error.message : 'The project file could not be imported.')
  }).finally(() => {
    input.value = ''
  })
}

function exportProject(): void {
  downloadFile(`${safeFileName(project.value.name)}.sentinel.json`, serializeProject(project.value), 'application/json;charset=utf-8')
  globalStatus.value = 'Validated project exported.'
}

function safeFileName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'sentinel-project'
}

function downloadFile(filename: string, content: string, mimeType: string): void {
  const objectUrl = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  link.click()
  URL.revokeObjectURL(objectUrl)
}

async function runSingleSimulation(
  architecture: Project['architecture'],
  configuration: SimulationConfiguration,
): Promise<SimulationResult> {
  if (currentTask.value) throw new Error('A simulation is already running. Cancel it before starting another.')
  simulationState.value = 'running'
  simulationProgress.value = null
  simulationError.value = ''
  const task = startSimulationWorker(architecture, configuration, (progress) => {
    simulationProgress.value = progress
  })
  currentTask.value = task
  try {
    return await task.promise
  } finally {
    currentTask.value = null
  }
}

async function runCurrentSimulation(): Promise<void> {
  if (validationIssues.value.length > 0) {
    simulationError.value = `Fix the architecture first: ${validationIssues.value[0]?.message ?? 'validation failed'}`
    simulationState.value = 'error'
    return
  }
  if (configIssues.value.length > 0) {
    simulationError.value = configIssues.value[0]?.message ?? 'Simulation settings are invalid.'
    simulationState.value = 'error'
    return
  }
  try {
    const result = await runSingleSimulation(project.value.architecture, { ...simulationConfiguration.value })
    workspace.setSimulationResult(result)
    simulationState.value = result.status === 'complete' ? 'complete' : 'partial'
    globalStatus.value = result.status === 'complete' ? 'Simulation completed.' : 'Simulation returned partial results.'
  } catch (error) {
    simulationState.value = 'error'
    simulationError.value = error instanceof Error ? error.message : 'Simulation failed.'
  }
}

function cancelSimulation(): void {
  currentTask.value?.cancel()
  globalStatus.value = 'Cancellation requested.'
}

async function compareSelectedRevision(): Promise<void> {
  if (!selectedRevision.value) {
    comparisonError.value = 'Save a baseline revision before comparing architectures.'
    return
  }
  if (validationIssues.value.length > 0 || configIssues.value.length > 0) {
    comparisonError.value = validationIssues.value[0]?.message ?? configIssues.value[0]?.message ?? 'Fix invalid inputs first.'
    return
  }
  comparison.value = null
  comparisonError.value = ''
  try {
    const configuration = { ...simulationConfiguration.value }
    const baseline = await runSingleSimulation(selectedRevision.value.architecture, configuration)
    if (baseline.status !== 'complete') throw new Error('Baseline run was partial. Cancelled or limited runs cannot support an equivalent comparison.')
    const proposed = await runSingleSimulation(project.value.architecture, configuration)
    if (proposed.status !== 'complete') throw new Error('Proposed run was partial. Cancelled or limited runs cannot support an equivalent comparison.')
    comparison.value = { baseline, proposed }
    globalStatus.value = 'Equivalent-seed comparison completed.'
  } catch (error) {
    comparisonError.value = error instanceof Error ? error.message : 'The architecture comparison failed.'
  } finally {
    simulationState.value = comparison.value ? 'complete' : 'idle'
  }
}

function formatMetric(value: number | null, unit = ''): string {
  if (value === null || !Number.isFinite(value)) return 'Not available'
  const formatted = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value)
  if (unit === '%') return `${new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 2 }).format(value)}`
  return unit ? `${formatted} ${unit}` : formatted
}

function formatErrorRate(value: number | null): string {
  return value === null ? 'Not available' : formatMetric(value, '%')
}

function loadScenario(scenario: ScenarioId): void {
  simulationConfiguration.value = { ...simulationConfiguration.value, scenario }
}

function assessmentReport(): string {
  const latest = project.value.lastSimulation
  const findings = project.value.findings
  const lines = [
    `# Sentinel architecture assessment: ${project.value.name}`,
    '',
    `Generated: ${new Date().toISOString()}`,
    '',
    '> Model-based engineering assessment only. Not a production observation, vulnerability scan, compliance certification, or performance prediction.',
    '',
    '## Architecture',
    '',
    `- Components: ${project.value.architecture.components.length}`,
    `- Data flows: ${project.value.architecture.connections.length}`,
    `- Trust boundaries: ${project.value.architecture.trustBoundaries.length}`,
    `- Saved revisions: ${project.value.revisions.length}`,
    '',
    '## Security findings',
    '',
    findings.length === 0 ? 'No findings were produced by the current deterministic rules. This does not establish that the architecture is secure.' : '',
    ...findings.map((item) =>
      `- **${item.severity.toUpperCase()} ${item.ruleId}** ${item.title}; evidence: ${item.evidence.map((entry) => entry.id).join(', ') || 'none'}; review: ${item.reviewStatus}.`,
    ),
    '',
    '## Latest simulation',
    '',
    latest
      ? `- Status: ${latest.status}; engine ${latest.engineVersion}; seed ${latest.configuration.seed}; scenario ${scenarioNames[latest.configuration.scenario]}.\n- Generated ${latest.metrics.generated}, completed ${latest.metrics.completed}, rejected ${latest.metrics.rejected}, dropped ${latest.metrics.dropped}, timed out ${latest.metrics.timedOut}, in flight ${latest.metrics.inFlight}.\n- Successful throughput: ${formatMetric(latest.metrics.successfulThroughputPerSecond, 'req/s')}; mean completed latency: ${formatMetric(latest.metrics.meanLatencyMs, 'ms')}; P95: ${formatMetric(latest.metrics.p95LatencyMs, 'ms')}.`
      : 'No simulation has been run.',
    '',
    '## Limitations',
    '',
    '- Simulation uses the declared synthetic workload and simplified queueing assumptions only.',
    '- Browser-local project data is not encrypted and may be evicted.',
    '- Controls in the model are declarations and were not independently verified.',
    '- Curated advisor material, if present, is not live AI inference.',
    '',
  ]
  return lines.join('\n')
}

function exportAssessment(): void {
  downloadFile(`${safeFileName(project.value.name)}-assessment.md`, assessmentReport(), 'text/markdown;charset=utf-8')
  globalStatus.value = 'Assessment report exported.'
}

function saveDecision(): void {
  if (!decisionTitle.value.trim() || !decisionContext.value.trim() || !decisionChoice.value.trim()) {
    showError('Add a title, context, and decision before saving the ADR.')
    return
  }
  try {
    workspace.addDecision({
      title: decisionTitle.value.trim(),
      status: 'accepted',
      context: decisionContext.value.trim(),
      decision: decisionChoice.value.trim(),
      consequences: decisionConsequences.value.trim() || 'Consequences have not yet been assessed.',
      evidenceIds: project.value.lastSimulation ? [project.value.lastSimulation.evidenceId] : [],
    })
    decisionTitle.value = ''
    decisionContext.value = ''
    decisionChoice.value = ''
    decisionConsequences.value = ''
    globalStatus.value = 'Architecture decision recorded.'
    globalError.value = ''
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The decision could not be recorded.')
  }
}

function exportDecision(decision: DecisionRecord): void {
  const markdown = [
    `# ADR: ${decision.title}`,
    '',
    `- Status: ${decision.status}`,
    `- Date: ${decision.createdAt}`,
    '',
    '## Context',
    '',
    decision.context,
    '',
    '## Decision',
    '',
    decision.decision,
    '',
    '## Consequences',
    '',
    decision.consequences,
    '',
    '## Evidence references',
    '',
    decision.evidenceIds.length > 0 ? decision.evidenceIds.map((id) => `- ${id}`).join('\n') : 'No simulation evidence was attached.',
    '',
  ].join('\n')
  downloadFile(`${safeFileName(decision.title)}.md`, markdown, 'text/markdown;charset=utf-8')
}

function createSampleProposal(): void {
  const candidates = project.value.architecture.components.filter(
    (component) => ['gateway', 'service', 'database', 'worker'].includes(component.type) && component.replicas < 25,
  )
  if (candidates.length === 0) {
    proposalExplanation.value = 'No eligible component is available for this curated proposal. Add a service, gateway, database, or worker with fewer than 25 replicas.'
    return
  }
  const component = candidates.sort((left, right) => {
    const leftUtilization = project.value.lastSimulation?.metrics.components.find((metric) => metric.componentId === left.id)?.utilization ?? -1
    const rightUtilization = project.value.lastSimulation?.metrics.components.find((metric) => metric.componentId === right.id)?.utilization ?? -1
    return rightUtilization - leftUtilization
  })[0]!
  const evidenceIds = [
    ...(project.value.lastSimulation ? [project.value.lastSimulation.evidenceId] : []),
    ...project.value.findings.filter((finding) => finding.componentIds.includes(component.id)).map((finding) => finding.id),
  ]
  if (evidenceIds.length === 0) {
    proposalExplanation.value = 'Run a simulation or create a model-based finding first so the proposal can cite existing evidence.'
    return
  }
  const utilization = project.value.lastSimulation?.metrics.components.find((metric) => metric.componentId === component.id)?.utilization
  try {
    workspace.addProposal({
      title: `Review an additional replica for ${component.name}`,
      componentId: component.id,
      field: 'replicas',
      beforeValue: component.replicas,
      afterValue: component.replicas + 1,
      rationale: utilization === null || utilization === undefined
        ? 'This curated sample illustrates a replica-count trade-off. The change is not model-generated and must be validated with equivalent scenarios.'
        : `The saved simulation reports ${formatMetric(utilization, '%')} modeled utilization for ${component.name}. A replica may change modeled capacity, but this sample is not live AI analysis and requires equivalent-run validation.`,
      evidenceIds,
      source: 'curated-example',
    })
    proposalExplanation.value = 'A reviewable sample proposal was created from existing project evidence. No model was queried and no architecture changed.'
    globalStatus.value = 'Sample proposal prepared for human review.'
  } catch (error) {
    proposalExplanation.value = error instanceof Error ? error.message : 'The sample proposal could not be created.'
  }
}

async function checkLocalAiGateway(): Promise<void> {
  aiState.value = 'checking'
  aiMessage.value = 'Checking the loopback AI gateway. No project data is sent.'
  try {
    const status = await getLocalGatewayStatus()
    aiState.value = status.modelConfigured ? 'ready' : 'unconfigured'
    aiMessage.value = status.modelConfigured
      ? 'The local gateway reports a configured Ollama model.'
      : 'The gateway is running, but no Ollama model is configured. See the local gateway setup instructions.'
  } catch (error) {
    aiState.value = 'unreachable'
    aiMessage.value = error instanceof TypeError
      ? 'Could not reach the local gateway at 127.0.0.1:5182. Start the gateway and configure a local model.'
      : error instanceof Error ? error.message : 'The local gateway status could not be checked.'
  }
}

async function runLocalAiAnalysis(): Promise<void> {
  if (!aiConsent.value) {
    aiMessage.value = 'Confirm the data-transfer consent before requesting an analysis.'
    return
  }
  if (pendingProposal.value) {
    aiMessage.value = 'Resolve the proposal awaiting review before creating another proposal.'
    return
  }

  const consentAcknowledged = aiConsent.value
  const submittedProject = JSON.parse(JSON.stringify(project.value)) as Project
  const submittedContext = getAnalysisContextFingerprint(submittedProject)
  const controller = new AbortController()
  aiController.value = controller
  aiConsent.value = false
  aiState.value = 'running'
  aiMessage.value = 'Sending the selected project context to the loopback gateway for local analysis.'

  try {
    const result = await analyzeArchitecture(submittedProject, consentAcknowledged, controller.signal)
    if (project.value.id !== submittedProject.id
      || getAnalysisContextFingerprint(project.value) !== submittedContext) {
      throw new Error('The active project changed during analysis. The result was discarded; run the analysis again.')
    }

    const proposal = result.proposals[0]
    if (proposal) {
      workspace.addProposal({
        title: proposal.title,
        componentId: proposal.componentId,
        field: 'replicas',
        beforeValue: proposal.beforeReplicas,
        afterValue: proposal.afterReplicas,
        rationale: proposal.rationale,
        evidenceIds: proposal.evidenceIds,
        source: 'local-ai',
      })
    }

    aiAnalysis.value = result
    aiAnalysisProjectId.value = submittedProject.id
    aiAnalysisContext.value = submittedContext
    aiState.value = 'complete'
    aiMessage.value = proposal
      ? 'Local analysis complete. Its proposed change is saved for human review and has not changed the architecture.'
      : 'Local analysis complete. No design change was proposed; review the evidence-linked observations below.'
    globalStatus.value = 'Local architecture analysis completed.'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      aiState.value = 'cancelled'
      aiMessage.value = 'The local analysis was cancelled.'
    } else {
      aiState.value = 'error'
      aiMessage.value = error instanceof TypeError
        ? 'Could not reach the local gateway at 127.0.0.1:5182. Start the gateway and configure a local model.'
        : error instanceof Error ? error.message : 'The local architecture analysis failed.'
    }
  } finally {
    aiController.value = null
  }
}

function cancelLocalAiAnalysis(): void {
  aiController.value?.abort()
}

function resolveProposal(accepted: boolean): void {
  if (!pendingProposal.value) return
  try {
    workspace.resolveProposal(pendingProposal.value.id, accepted)
    proposalExplanation.value = accepted
      ? 'Proposal accepted. A before-and-after revision and decision record were saved.'
      : 'Proposal rejected. A decision record was saved and the architecture remains unchanged.'
    globalStatus.value = accepted ? 'Proposal applied after human review.' : 'Proposal rejected and recorded.'
  } catch (error) {
    proposalExplanation.value = error instanceof Error ? error.message : 'The proposal could not be resolved.'
  }
}

function toggleMotionPreference(): void {
  reduceMotion.value = !reduceMotion.value
  document.documentElement.classList.toggle('reduce-motion', reduceMotion.value)
}

async function deleteCurrentProject(): Promise<void> {
  if (!window.confirm(`Delete "${project.value.name}" from this browser? This cannot be undone.`)) return
  try {
    await repository.remove(project.value.id)
    workspace.createNewProject('Untitled architecture')
    savedProjects.value = await repository.list()
    goTo('overview')
    globalStatus.value = 'Current project deleted. An empty workspace is ready.'
  } catch (error) {
    showError(error instanceof Error ? error.message : 'The project could not be deleted.')
  }
}

function resolveServiceFinding(componentId: string): string {
  return project.value.architecture.components.find((component) => component.id === componentId)?.name ?? componentId
}
</script>

<template>
  <div class="sentinel-app" :class="{ 'reduce-motion': reduceMotion }">
    <a class="skip-link" href="#main-content">Skip to main content</a>
    <header class="topbar">
      <a class="brand" href="#" @click.prevent="goTo('overview')">
        <span class="brand-mark" aria-hidden="true">SF</span>
        <span class="brand-copy">
          <strong>SPIEGELFORGE</strong>
          <span>Sentinel workbench</span>
        </span>
      </a>
      <div class="topbar-context">
        <span class="local-badge"><span aria-hidden="true"></span> Local workspace</span>
        <span class="save-indicator" :data-state="storageState">
          <span class="save-dot" aria-hidden="true"></span>
          {{ storageState === 'saved' ? 'Saved locally' : storageState === 'saving' ? 'Saving' : storageState === 'loading' ? 'Opening storage' : 'Storage issue' }}
        </span>
      </div>
      <div class="topbar-actions">
        <button class="button button--quiet" type="button" @click="importInput?.click()">Import project</button>
        <button class="button button--primary" type="button" @click="exportProject">Export project</button>
        <input ref="importInput" class="visually-hidden" type="file" accept=".json,.sentinel.json,application/json" aria-label="Choose a Sentinel project file" @change="importProject">
      </div>
    </header>

    <nav class="workspace-nav" aria-label="Sentinel workspaces">
      <button
        v-for="view in views"
        :key="view.id"
        type="button"
        class="nav-item"
        :class="{ 'nav-item--active': activeView === view.id }"
        :aria-current="activeView === view.id ? 'page' : undefined"
        :title="view.description"
        @click="goTo(view.id)"
      >
        <span class="nav-index" aria-hidden="true">{{ String(views.indexOf(view) + 1).padStart(2, '0') }}</span>
        {{ view.label }}
      </button>
    </nav>

    <div v-if="storageMessage" class="storage-notice" role="alert">
      <strong>Local storage issue.</strong> {{ storageMessage }}
    </div>
    <div v-if="globalError" class="global-error" role="alert">
      <span>{{ globalError }}</span>
      <button class="text-button" type="button" @click="globalError = ''">Dismiss</button>
    </div>

    <main id="main-content" class="main-content" tabindex="-1">
      <section v-if="activeView === 'overview'" class="view view--overview" aria-labelledby="page-title">
        <div class="page-heading">
          <div>
            <p class="eyebrow">Architecture · resilience · security</p>
            <h1 id="page-title" tabindex="-1">Design with evidence.</h1>
            <p class="page-lede">Explore how a system behaves before deployment. Every example here uses synthetic components and data.</p>
          </div>
          <div class="heading-stamp"><span>SF</span><span>001 / WORKBENCH</span></div>
        </div>

        <div class="overview-grid">
          <section class="overview-primary">
            <div class="section-title-row">
              <div>
                <p class="eyebrow">Your workspace</p>
                <h2>Continue a project</h2>
              </div>
              <span class="count-label">{{ savedProjects.length }} saved locally</span>
            </div>
            <label class="field-label active-project-name">Active project name
              <input v-model="projectNameDraft" maxlength="120" @change="updateProjectName">
            </label>

            <div v-if="savedProjects.length" class="project-list">
              <article v-for="saved in savedProjects" :key="saved.id" class="project-row">
                <div class="project-symbol" aria-hidden="true">{{ saved.architecture.components.length.toString().padStart(2, '0') }}</div>
                <div class="project-row-copy">
                  <h3>{{ saved.name }}</h3>
                  <p>{{ saved.architecture.components.length }} components · {{ saved.architecture.connections.length }} flows · updated {{ new Date(saved.updatedAt).toLocaleDateString() }}</p>
                </div>
                <div class="project-row-actions">
                  <button class="button button--small button--primary" type="button" @click="openProject(saved)">Open</button>
                  <button class="button button--small button--quiet" type="button" :aria-label="`Duplicate ${saved.name}`" @click="duplicateProject(saved)">Duplicate</button>
                  <button class="button button--small button--danger-quiet" type="button" :aria-label="`Delete ${saved.name}`" @click="deleteProject(saved)">Delete</button>
                </div>
              </article>
            </div>
            <p v-else class="empty-note">No saved workspaces yet. New and imported projects stay in this browser.</p>

            <form class="new-project-form" @submit.prevent="createProject">
              <label for="new-project-name">Start a blank architecture</label>
              <div class="inline-form">
                <input id="new-project-name" v-model="newProjectName" maxlength="120" autocomplete="off">
                <button class="button button--primary" type="submit">Create project</button>
              </div>
            </form>

            <div class="trust-note">
              <span class="trust-mark" aria-hidden="true">i</span>
              <p><strong>Local by default.</strong> Projects stay in browser storage. Nothing is encrypted. The optional local AI gateway receives project context only after you explicitly consent in Advisor.</p>
            </div>
          </section>

          <aside class="overview-aside">
            <div class="section-title-row">
              <div>
                <p class="eyebrow">Start with a scenario</p>
                <h2>Synthetic examples</h2>
              </div>
            </div>
            <div class="example-list">
              <article v-for="(example, index) in examples" :key="example.id" class="example-card">
                <div class="example-card-top">
                  <span class="example-number">0{{ index + 1 }}</span>
                  <span class="example-chip">Synthetic</span>
                </div>
                <h3>{{ example.name }}</h3>
                <p>{{ example.lesson }}</p>
                <button class="text-button" type="button" @click="loadExample(example.id)">Open example <span aria-hidden="true">→</span></button>
              </article>
            </div>
          </aside>
        </div>

        <div class="workflow-strip" aria-label="Sentinel workflow">
          <span>MODEL</span><span aria-hidden="true">→</span>
          <span>SIMULATE</span><span aria-hidden="true">→</span>
          <span>ASSESS</span><span aria-hidden="true">→</span>
          <span>COMPARE</span><span aria-hidden="true">→</span>
          <span>RECORD</span>
        </div>
      </section>

      <section v-else-if="activeView === 'architecture'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div>
            <p class="eyebrow">Workbench / 01</p>
            <h1 id="page-title" tabindex="-1">Architecture model</h1>
            <p class="page-lede">{{ project.architecture.description || 'Add components and connect their modeled data flows.' }}</p>
          </div>
          <div class="revision-action">
            <input v-model="revisionName" aria-label="Revision name" maxlength="120" placeholder="Revision name">
            <button class="button button--quiet" type="button" @click="workspace.undo" :disabled="!workspace.undoAvailable">Undo</button>
            <button class="button button--quiet" type="button" @click="workspace.redo" :disabled="!workspace.redoAvailable">Redo</button>
            <button class="button button--primary" type="button" @click="saveRevision">Save revision</button>
          </div>
        </div>

        <div class="canvas-toolbar">
          <div class="component-picker">
            <label for="component-type">Add component</label>
            <select id="component-type" @change="addComponent(($event.target as HTMLSelectElement).value as ComponentKind); ($event.target as HTMLSelectElement).value = ''">
              <option value="">Choose type…</option>
              <option v-for="item in componentTypes" :key="item.type" :value="item.type" :disabled="project.architecture.components.length >= 100">{{ item.label }}</option>
            </select>
          </div>
          <p class="canvas-hint">Drag to arrange · connect handles to model a flow · select a node to inspect</p>
          <button class="button button--primary" type="button" @click="goTo('simulation')">Configure simulation</button>
        </div>

        <div class="workbench-grid">
          <div class="canvas-column">
            <div class="canvas-frame" role="region" aria-label="Interactive architecture canvas" aria-describedby="canvas-help">
              <VueFlow
                v-model:nodes="graphNodes"
                v-model:edges="graphEdges"
                :delete-key-code="null"
                :fit-view-on-init="true"
                :min-zoom="0.2"
                :max-zoom="1.8"
                :connection-radius="30"
                :aria-label-config="flowAriaLabelConfig"
                @connect="handleConnection"
                @node-click="handleNodeClick"
                @node-drag-stop="handleNodeDragStop"
                @edge-click="handleEdgeClick"
              >
                <Background variant="dots" :gap="22" :size="1">
                </Background>
                <Controls position="bottom-left" />
                <MiniMap position="bottom-right" pannable zoomable aria-label="Architecture overview map" />
              </VueFlow>
            </div>
            <p id="canvas-help" class="canvas-hint canvas-hint--below">The graph is a visual aid. Use the component list below for keyboard-based inspection and selection.</p>
            <details class="graph-alternative">
              <summary>Inspect components and flows as a list</summary>
              <div class="table-wrap">
                <table>
                  <caption>Architecture elements. Select a component to open its inspector.</caption>
                  <thead><tr><th scope="col">Component</th><th scope="col">Type</th><th scope="col">Replicas</th><th scope="col">Data class</th></tr></thead>
                  <tbody>
                    <tr v-for="component in project.architecture.components" :key="component.id">
                      <th scope="row"><button class="table-link" type="button" @click="selectComponent(component.id)">{{ component.name }}</button></th>
                      <td>{{ component.type }}</td><td>{{ component.replicas }}</td><td>{{ component.dataClassification }}</td>
                    </tr>
                    <tr v-if="project.architecture.components.length === 0"><td colspan="4">No components yet. Add a workload source to begin.</td></tr>
                  </tbody>
                </table>
              </div>
              <div v-if="project.architecture.connections.length" class="flow-list">
                <h3>Data flows</h3>
                <ul>
                  <li v-for="connection in project.architecture.connections" :key="connection.id">
                    <button class="table-link" type="button" @click="workspace.selectedConnectionId = connection.id; workspace.selectedComponentId = null">
                      {{ resolveServiceFinding(connection.source) }} → {{ resolveServiceFinding(connection.target) }}<span v-if="connection.label"> · {{ connection.label }}</span>
                    </button>
                  </li>
                </ul>
              </div>
            </details>
          </div>

          <aside class="inspector-panel" aria-label="Selected architecture element">
            <template v-if="selectedComponent">
              <div class="inspector-heading">
                <div><p class="eyebrow">Component inspector</p><h2>{{ selectedComponent.name }}</h2></div>
                <button class="icon-button" type="button" :aria-label="`Remove ${selectedComponent.name}`" @click="workspace.removeComponent(selectedComponent.id)">×</button>
              </div>
              <label class="field-label">Component name
                <input :value="selectedComponent.name" maxlength="120" @change="updateSelectedComponent('name', ($event.target as HTMLInputElement).value)">
              </label>
              <label class="field-label">Description
                <textarea :value="selectedComponent.description" maxlength="1000" rows="2" @change="updateSelectedComponent('description', ($event.target as HTMLTextAreaElement).value)"></textarea>
              </label>
              <fieldset class="move-fieldset">
                <legend>Move component without dragging</legend>
                <div class="move-controls">
                  <button class="button button--small button--quiet" type="button" @click="moveSelectedComponent(0, -40)">Move up</button>
                  <button class="button button--small button--quiet" type="button" @click="moveSelectedComponent(-40, 0)">Move left</button>
                  <button class="button button--small button--quiet" type="button" @click="moveSelectedComponent(40, 0)">Move right</button>
                  <button class="button button--small button--quiet" type="button" @click="moveSelectedComponent(0, 40)">Move down</button>
                </div>
              </fieldset>
              <div v-if="selectedComponent.type !== 'client'" class="field-grid">
                <label class="field-label">Mean service time <span>(ms)</span>
                  <input type="number" min="1" max="60000" step="1" :value="selectedComponent.serviceLatencyMs" @change="updateNumericField('serviceLatencyMs', $event)">
                </label>
                <label class="field-label">Concurrency
                  <input type="number" min="1" max="1000" step="1" :value="selectedComponent.concurrency" @change="updateNumericField('concurrency', $event)">
                </label>
                <label class="field-label">Replicas
                  <input type="number" min="1" max="25" step="1" :value="selectedComponent.replicas" @change="updateNumericField('replicas', $event)">
                </label>
                <label class="field-label">Timeout <span>(ms)</span>
                  <input type="number" min="1" max="60000" step="1" :value="selectedComponent.timeoutMs" @change="updateNumericField('timeoutMs', $event)">
                </label>
                <label class="field-label field-label--wide">Queue capacity <span>(blank = unbounded)</span>
                  <input type="number" min="1" max="100000" step="1" :value="selectedComponent.queueCapacity ?? ''" @change="updateQueueCapacity">
                </label>
                <label class="field-label field-label--wide">Per-request availability <span>(0–1)</span>
                  <input type="number" min="0" max="1" step="0.001" :value="selectedComponent.availability" @change="updateNumericField('availability', $event)">
                </label>
              </div>
              <label class="field-label">Data classification
                <select :value="selectedComponent.dataClassification" @change="updateSelectedComponent('dataClassification', ($event.target as HTMLSelectElement).value as ArchitectureComponent['dataClassification'])">
                  <option value="public">Public</option><option value="internal">Internal</option><option value="confidential">Confidential</option><option value="restricted">Restricted</option>
                </select>
              </label>
              <label class="field-label">Trust boundary
                <select :value="selectedComponent.trustBoundaryId" @change="updateSelectedComponent('trustBoundaryId', ($event.target as HTMLSelectElement).value)">
                  <option v-for="boundary in project.architecture.trustBoundaries" :key="boundary.id" :value="boundary.id">{{ boundary.name }}</option>
                </select>
              </label>
              <fieldset class="control-fieldset">
                <legend>Declared controls</legend>
                <label v-for="control in controlLabels" :key="control.key" class="field-label">
                  {{ control.label }}
                  <select :value="selectedComponent.controls[control.key]" @change="updateControl(control.key, ($event.target as HTMLSelectElement).value as ControlDeclaration)">
                    <option value="unknown">Unknown / undocumented</option><option value="declared">Declared in model</option><option value="absent">Declared absent</option><option value="assumed">Assumed, not verified</option>
                  </select>
                </label>
                <p class="field-note">A declaration records a model assumption; it does not verify a deployed control.</p>
              </fieldset>
            </template>
            <template v-else-if="selectedConnection">
              <div class="inspector-heading">
                <div><p class="eyebrow">Data-flow inspector</p><h2>Connection</h2></div>
                <button class="icon-button" type="button" aria-label="Remove selected connection" @click="workspace.removeConnection(selectedConnection.id)">×</button>
              </div>
              <p class="field-note">{{ resolveServiceFinding(selectedConnection.source) }} → {{ resolveServiceFinding(selectedConnection.target) }}</p>
              <label class="field-label">Flow label
                <input :value="selectedConnection.label" maxlength="120" @change="workspace.updateConnectionLabel(selectedConnection.id, ($event.target as HTMLInputElement).value)">
              </label>
            </template>
            <div v-else class="inspector-empty">
              <span class="empty-cross" aria-hidden="true">＋</span>
              <h2>Select a component</h2>
              <p>Choose an element on the canvas or in the accessible list to edit its modeled configuration.</p>
            </div>
          </aside>
        </div>

        <details class="graph-alternative connection-composer">
          <summary>Create a data flow without dragging</summary>
          <div class="connection-fields">
            <label class="field-label">From component
              <select v-model="connectionSourceId">
                <option v-for="component in project.architecture.components" :key="component.id" :value="component.id">{{ component.name }} · {{ component.type }}</option>
              </select>
            </label>
            <span class="connection-arrow" aria-hidden="true">→</span>
            <label class="field-label">To component
              <select v-model="connectionTargetId">
                <option v-for="component in project.architecture.components" :key="component.id" :value="component.id" :disabled="component.id === connectionSourceId">{{ component.name }} · {{ component.type }}</option>
              </select>
            </label>
            <button class="button button--primary" type="button" :disabled="!connectionSourceId || !connectionTargetId" @click="addAccessibleConnection">Create data flow</button>
          </div>
        </details>

        <section class="validation-panel" aria-labelledby="validation-heading">
          <div class="section-title-row"><div><p class="eyebrow">Model check</p><h2 id="validation-heading">Architecture validation</h2></div><span class="count-label">{{ validationIssues.length ? `${validationIssues.length} issues` : 'Ready to simulate' }}</span></div>
          <ul v-if="validationIssues.length" class="issue-list">
            <li v-for="issue in validationIssues" :key="`${issue.code}-${issue.message}`"><strong>{{ issue.code }}</strong><span>{{ issue.message }}</span></li>
          </ul>
          <p v-else class="success-note">No structural issues detected. This does not evaluate implementation correctness.</p>
        </section>
      </section>

      <section v-else-if="activeView === 'simulation'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 02</p><h1 id="page-title" tabindex="-1">Resilience simulation</h1><p class="page-lede">Seeded discrete-event model · milliseconds · worker-isolated execution.</p></div>
          <span class="version-stamp">ENGINE {{ project.lastSimulation?.engineVersion ?? '1.0.0' }}</span>
        </div>
        <div class="simulation-grid">
          <section class="config-panel">
            <p class="eyebrow">Workload and scenario</p>
            <h2>Run configuration</h2>
            <label class="field-label">Scenario
              <select :value="simulationConfiguration.scenario" @change="loadScenario(($event.target as HTMLSelectElement).value as ScenarioId)">
                <option v-for="(label, scenario) in scenarioNames" :key="scenario" :value="scenario">{{ label }}</option>
              </select>
            </label>
            <div class="field-grid">
              <label class="field-label">Arrival rate <span>(req/s)</span>
                <input v-model.number="simulationConfiguration.arrivalRatePerSecond" type="number" min="0.01" max="1000" step="1">
              </label>
              <label class="field-label">Duration <span>(seconds)</span>
                <input :value="simulationConfiguration.durationMs / 1000" type="number" min="1" max="3600" step="1" @change="simulationConfiguration.durationMs = Number(($event.target as HTMLInputElement).value) * 1000">
              </label>
              <label class="field-label">Request timeout <span>(ms)</span>
                <input v-model.number="simulationConfiguration.requestTimeoutMs" type="number" min="1" max="60000" step="100">
              </label>
              <label class="field-label">Random seed <span>(uint32)</span>
                <input v-model.number="simulationConfiguration.seed" type="number" min="0" max="4294967295" step="1">
              </label>
            </div>
            <p v-if="configIssues.length" class="inline-error" role="alert">{{ configIssues[0]?.message }}</p>
            <p class="scenario-note">{{ project.lastSimulation?.configuration.scenario === simulationConfiguration.scenario ? project.lastSimulation.scenarioNote : 'Fault timing and synthetic workload behavior are fixed by the selected scenario.' }}</p>
            <div class="button-row">
              <button v-if="simulationState !== 'running'" class="button button--primary button--large" type="button" @click="runCurrentSimulation">Run simulation <span aria-hidden="true">→</span></button>
              <button v-else class="button button--danger button--large" type="button" @click="cancelSimulation">Cancel simulation</button>
              <span class="simulation-state" :data-state="simulationState">{{ simulationState === 'running' ? 'RUNNING' : simulationState === 'complete' ? 'COMPLETE' : simulationState === 'partial' ? 'PARTIAL' : simulationState === 'error' ? 'ERROR' : 'READY' }}</span>
            </div>
            <p v-if="simulationProgress" class="progress-label" aria-live="polite">
              {{ simulationProgress.processedEvents.toLocaleString() }} events · {{ simulationProgress.generatedRequests.toLocaleString() }} requests generated · {{ (simulationProgress.simulatedThroughMs / 1000).toFixed(1) }} simulated seconds
            </p>
            <p v-if="simulationError" class="inline-error" role="alert">{{ simulationError }}</p>
          </section>

          <section class="assumptions-panel">
            <p class="eyebrow">Explicit model assumptions</p>
            <h2>What this run represents</h2>
            <ul class="assumption-list">
              <li>Poisson request arrivals and exponential service times use the seeded stream.</li>
              <li>FIFO queues; capacity equals concurrency × replicas.</li>
              <li>One sampled outgoing connection per component; graph must be acyclic.</li>
              <li>Latency is completed request time, measured in milliseconds.</li>
              <li>Resource ceilings cap requests, events, and queue depth; capped runs are partial.</li>
            </ul>
            <p class="notice-inline">A simulation is not an observed production result or calibrated performance prediction.</p>
          </section>
        </div>

        <section v-if="project.lastSimulation" class="results-section" aria-labelledby="results-heading">
          <div class="section-title-row">
            <div><p class="eyebrow">Evidence {{ project.lastSimulation.evidenceId }}</p><h2 id="results-heading">Simulation results</h2></div>
            <span class="result-status" :data-state="project.lastSimulation.status">{{ project.lastSimulation.status === 'complete' ? 'Complete measurement window' : `Partial · ${project.lastSimulation.status}` }}</span>
          </div>
          <p v-if="project.lastSimulation.statusDetail" class="inline-error">{{ project.lastSimulation.statusDetail }}</p>
          <p v-if="project.lastSimulation.scenarioNote" class="scenario-note">{{ project.lastSimulation.scenarioNote }}</p>
          <div class="metric-grid">
            <article class="metric-tile"><span>Generated</span><strong>{{ project.lastSimulation.metrics.generated.toLocaleString() }}</strong><small>requests</small></article>
            <article class="metric-tile"><span>Completed</span><strong>{{ project.lastSimulation.metrics.completed.toLocaleString() }}</strong><small>{{ formatMetric(project.lastSimulation.metrics.successfulThroughputPerSecond, 'req/s') }}</small></article>
            <article class="metric-tile"><span>Error rate</span><strong>{{ formatErrorRate(project.lastSimulation.metrics.errorRate) }}</strong><small>{{ project.lastSimulation.metrics.rejected + project.lastSimulation.metrics.dropped + project.lastSimulation.metrics.timedOut }} terminal errors</small></article>
            <article class="metric-tile"><span>Mean latency</span><strong>{{ formatMetric(project.lastSimulation.metrics.meanLatencyMs) }}</strong><small>completed requests · ms</small></article>
            <article class="metric-tile"><span>P95 latency</span><strong>{{ formatMetric(project.lastSimulation.metrics.p95LatencyMs) }}</strong><small>nearest-rank · ms</small></article>
            <article class="metric-tile"><span>In flight</span><strong>{{ project.lastSimulation.metrics.inFlight.toLocaleString() }}</strong><small>at measurement end</small></article>
          </div>
          <div class="table-wrap results-table-wrap">
            <table>
              <caption>Per-component queue and utilization metrics for the selected run.</caption>
              <thead><tr><th scope="col">Component</th><th scope="col">Visits</th><th scope="col">Queue peak</th><th scope="col">Mean queue wait</th><th scope="col">Utilization</th><th scope="col">Availability</th></tr></thead>
              <tbody>
                <tr v-for="metric in project.lastSimulation.metrics.components" :key="metric.componentId">
                  <th scope="row">{{ resolveServiceFinding(metric.componentId) }}</th>
                  <td>{{ metric.visits.toLocaleString() }}</td><td>{{ metric.maximumQueueDepth }}</td>
                  <td>{{ formatMetric(metric.meanQueueWaitMs, 'ms') }}</td><td>{{ formatMetric(metric.utilization, '%') }}</td><td>{{ formatMetric(metric.availability, '%') }}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
        <section v-else class="empty-run">
          <span class="empty-cross" aria-hidden="true">01</span><h2>No run evidence yet</h2><p>Choose a workload and scenario, then run the model to produce reproducible metrics.</p>
        </section>
      </section>

      <section v-else-if="activeView === 'security'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 03</p><h1 id="page-title" tabindex="-1">Security &amp; risk</h1><p class="page-lede">Deterministic defensive rules evaluate declared architecture metadata, not deployed systems.</p></div>
          <span class="version-stamp">RULES 1.0.0 · MODEL-BASED</span>
        </div>
        <div class="security-summary">
          <div><strong>{{ project.findings.filter((finding) => finding.severity === 'high').length }}</strong><span>High</span></div>
          <div><strong>{{ project.findings.filter((finding) => finding.severity === 'medium').length }}</strong><span>Medium</span></div>
          <div><strong>{{ project.findings.filter((finding) => finding.severity === 'low').length }}</strong><span>Low</span></div>
          <div><strong>{{ project.findings.filter((finding) => finding.reviewStatus === 'needs-review').length }}</strong><span>Needs review</span></div>
          <label class="severity-filter">Filter findings
            <select v-model="selectedFindingSeverity"><option value="all">All severities</option><option value="high">High</option><option value="medium">Medium</option><option value="low">Low</option></select>
          </label>
        </div>
        <p class="notice-inline">A model declaration is not evidence that a control exists. Findings are not confirmed vulnerabilities or compliance results.</p>
        <div v-if="filteredFindings.length" class="finding-list">
          <article v-for="finding in filteredFindings" :key="finding.id" class="finding-card" :data-severity="finding.severity">
            <div class="finding-topline">
              <span class="severity-tag" :data-severity="finding.severity">{{ finding.severity }}</span>
              <span class="finding-rule">{{ finding.ruleId }} · v{{ finding.ruleVersion }}</span>
              <span class="review-tag">{{ finding.reviewStatus === 'needs-review' ? 'Needs review' : finding.reviewStatus }}</span>
            </div>
            <h2>{{ finding.title }}</h2>
            <p>{{ finding.description }}</p>
            <div class="evidence-block">
              <h3>Supporting model evidence <span>Confidence: {{ finding.confidence }}</span></h3>
              <ul><li v-for="evidence in finding.evidence" :key="evidence.id"><strong>{{ evidence.id }}</strong> · {{ evidence.label }} — {{ evidence.detail }}</li></ul>
            </div>
            <p class="finding-assumption"><strong>Assumption:</strong> {{ finding.assumptions.join(' ') }}</p>
            <p class="finding-mitigation"><strong>Suggested mitigation:</strong> {{ finding.recommendation }}</p>
            <div v-if="finding.reviewStatus === 'needs-review'" class="finding-actions">
              <button class="button button--quiet" type="button" @click="workspace.setFindingReviewStatus(finding.id, 'dismissed')">Dismiss model finding</button>
              <button class="button button--primary" type="button" @click="workspace.setFindingReviewStatus(finding.id, 'accepted')">Mark reviewed</button>
            </div>
            <span v-else class="review-confirmation">Review status: {{ finding.reviewStatus }}. This does not change the underlying model.</span>
          </article>
        </div>
        <div v-else class="empty-run"><span class="empty-cross" aria-hidden="true">✓</span><h2>No findings match this filter</h2><p>That does not establish that the model or an implementation is secure.</p></div>
      </section>

      <section v-else-if="activeView === 'compare'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 04</p><h1 id="page-title" tabindex="-1">Compare revisions</h1><p class="page-lede">Run a saved architecture and the current design with matching workload, scenario, engine, and seed.</p></div>
          <span class="version-stamp">SAME SEED · {{ simulationConfiguration.seed }}</span>
        </div>
        <div class="compare-config">
          <label class="field-label">Baseline revision
            <select v-model="selectedRevisionId">
              <option value="" disabled>Select a saved revision</option>
              <option v-for="revision in savedRevisionOptions" :key="revision.id" :value="revision.id">{{ revision.label }} · {{ new Date(revision.savedAt).toLocaleString() }}</option>
            </select>
          </label>
          <div class="compare-description"><strong>Current:</strong> {{ project.architecture.name }} · {{ project.architecture.components.length }} components</div>
          <button class="button button--primary" type="button" :disabled="simulationState === 'running'" @click="compareSelectedRevision">Run equivalent comparison <span aria-hidden="true">→</span></button>
        </div>
        <p v-if="comparisonError" class="inline-error" role="alert">{{ comparisonError }}</p>
        <p v-if="simulationState === 'running' && simulationProgress" class="progress-label" aria-live="polite">Comparison run: {{ simulationProgress.processedEvents.toLocaleString() }} events processed.</p>
        <section v-if="comparison" class="comparison-results" aria-labelledby="comparison-heading">
          <div class="section-title-row"><div><p class="eyebrow">Evidence pair</p><h2 id="comparison-heading">Metric differences</h2></div><span class="count-label">{{ comparison.baseline.evidenceId }} vs {{ comparison.proposed.evidenceId }}</span></div>
          <div class="comparison-head"><span>Metric</span><span>Saved baseline</span><span>Current design</span><span>Difference</span></div>
          <div v-for="row in compareRows" :key="row.key" class="comparison-row">
            <strong>{{ row.label }}</strong>
            <span>{{ row.key === 'errorRate' ? formatErrorRate(row.before) : formatMetric(row.before, row.unit) }}</span>
            <span>{{ row.key === 'errorRate' ? formatErrorRate(row.after) : formatMetric(row.after, row.unit) }}</span>
            <span :class="row.difference === null ? '' : row.difference < 0 && ['errorRate', 'meanLatencyMs', 'p95LatencyMs', 'p99LatencyMs', 'dropped'].includes(row.key) ? 'delta-positive' : row.difference > 0 && ['successfulThroughputPerSecond', 'completed'].includes(row.key) ? 'delta-positive' : 'delta-neutral'">
              {{ row.difference === null ? 'Not comparable' : `${row.difference > 0 ? '+' : ''}${formatMetric(row.difference, row.unit)}${row.percent === null ? '' : ` (${row.percent > 0 ? '+' : ''}${formatMetric(row.percent, '%')})`}` }}
            </span>
          </div>
          <p class="notice-inline">Both runs use the same seed and configuration. This engine does not isolate random streams by component; event-order differences can change later samples. Treat small differences cautiously.</p>
        </section>
        <section v-else class="empty-run"><span class="empty-cross" aria-hidden="true">02</span><h2>Save a baseline, then compare</h2><p>Use Architecture → Save revision before making a change. Only complete runs can support a comparison.</p></section>
      </section>

      <section v-else-if="activeView === 'advisor'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 05</p><h1 id="page-title" tabindex="-1">Architecture advisor</h1><p class="page-lede">Optional local AI analysis and human-reviewed sample proposals grounded in project evidence.</p></div>
          <span class="ai-status"><span aria-hidden="true"></span> {{ aiStatusLabel }}</span>
        </div>
        <section class="ai-analysis-panel" aria-labelledby="local-analysis-title">
          <div class="ai-analysis-heading">
            <div><p class="eyebrow">Optional provider</p><h2 id="local-analysis-title">Analyze with local Ollama</h2></div>
            <button class="button button--quiet" type="button" :disabled="aiState === 'checking' || aiState === 'running'" @click="checkLocalAiGateway">Check local gateway</button>
          </div>
          <p>Analysis stays on this device when the gateway uses its default loopback Ollama configuration. The model can produce incorrect suggestions. Review every observation, evidence reference, and proposal before relying on it.</p>
          <label class="ai-consent">
            <input v-model="aiConsent" type="checkbox" :disabled="aiState === 'running'">
            <span>I explicitly consent to send this architecture, component descriptions and settings, connections, trust boundaries, deterministic security findings, and any completed simulation summary to the local gateway and configured Ollama model. I will not send confidential, classified, operationally sensitive, or personal data.</span>
          </label>
          <div class="ai-analysis-actions">
            <button class="button button--primary" type="button" :disabled="!aiConsent || aiState === 'running' || !!pendingProposal" @click="runLocalAiAnalysis">
              Analyze current architecture locally <span aria-hidden="true">→</span>
            </button>
            <button v-if="aiState === 'running'" class="button button--quiet" type="button" @click="cancelLocalAiAnalysis">Cancel analysis</button>
            <span v-if="pendingProposal" class="field-note">Resolve the pending proposal before requesting another AI proposal.</span>
          </div>
          <p class="ai-message" aria-live="polite">{{ aiMessage || 'The gateway is not contacted until you check its status or submit an explicitly consented analysis.' }}</p>
          <section v-if="aiAnalysis" class="ai-analysis-results" aria-labelledby="ai-results-title">
            <p class="eyebrow">Model-generated, evidence-checked response</p>
            <h3 id="ai-results-title">Analysis summary</h3>
            <p>{{ aiAnalysis.summary }}</p>
            <p v-if="aiAnalysisIsStale" class="notice-inline">The project changed after this analysis. Treat the results as stale and run the analysis again.</p>
            <ul v-if="aiAnalysis.observations.length" class="ai-observation-list">
              <li v-for="(observation, index) in aiAnalysis.observations" :key="`${observation.title}-${index}`">
                <strong>{{ observation.title }}</strong>
                <p>{{ observation.detail }}</p>
                <span>Evidence: <code v-for="evidenceId in observation.evidenceIds" :key="evidenceId">{{ evidenceId }}</code></span>
              </li>
            </ul>
            <p class="field-note">Generated {{ new Date(aiAnalysis.generatedAt).toLocaleString() }} by {{ aiAnalysis.provider }}. This analysis is not persisted as an architecture decision.</p>
          </section>
        </section>
        <div class="advisor-disclosure">
          <span class="disclosure-mark" aria-hidden="true">!</span>
          <div><strong>Curated sample mode — not AI inference.</strong><p>No model or external provider is queried. Recommendations are generated by a small deterministic example workflow from saved simulation metrics and model findings.</p></div>
        </div>
        <div class="advisor-layout">
          <section class="advisor-evidence">
            <p class="eyebrow">Available evidence</p><h2>Current project context</h2>
            <dl class="evidence-summary">
              <div><dt>Architecture</dt><dd>{{ project.architecture.name }}</dd></div>
              <div><dt>Components</dt><dd>{{ project.architecture.components.length }}</dd></div>
              <div><dt>Model findings</dt><dd>{{ project.findings.length }}</dd></div>
              <div><dt>Simulation evidence</dt><dd>{{ project.lastSimulation?.evidenceId ?? 'No run yet' }}</dd></div>
            </dl>
            <button class="button button--primary" type="button" :disabled="!!pendingProposal" @click="createSampleProposal">Prepare sample proposal <span aria-hidden="true">→</span></button>
            <p v-if="proposalExplanation" class="scenario-note" aria-live="polite">{{ proposalExplanation }}</p>
          </section>
          <section class="proposal-panel">
            <p class="eyebrow">Proposed change</p><h2>{{ pendingProposal?.title ?? 'No proposal awaiting review' }}</h2>
            <template v-if="pendingProposal">
              <p>{{ pendingProposal.rationale }}</p>
              <dl class="proposal-diff">
                <div><dt>Component</dt><dd>{{ resolveServiceFinding(pendingProposal.componentId) }}</dd></div>
                <div><dt>Replica count</dt><dd>{{ pendingProposal.beforeValue }} <span aria-hidden="true">→</span> {{ pendingProposal.afterValue }}</dd></div>
                <div><dt>Evidence references</dt><dd><code v-for="evidenceId in pendingProposal.evidenceIds" :key="evidenceId">{{ evidenceId }}</code></dd></div>
                <div><dt>Source</dt><dd>{{ pendingProposal.source === 'local-ai' ? 'Local AI proposal requiring human review' : 'Curated deterministic example' }}</dd></div>
              </dl>
              <div class="proposal-actions">
                <button class="button button--quiet" type="button" @click="resolveProposal(false)">Reject and record</button>
                <button class="button button--primary" type="button" @click="resolveProposal(true)">Accept after review</button>
              </div>
            </template>
            <p v-else class="empty-note">Review the affected component, assumptions, and referenced evidence before accepting or rejecting a proposal. Accepted changes save before-and-after revisions.</p>
          </section>
        </div>
        <section v-if="project.proposals.length" class="proposal-history">
          <p class="eyebrow">Decision trail</p><h2>Proposal history</h2>
          <ul><li v-for="proposal in [...project.proposals].reverse()" :key="proposal.id"><strong>{{ proposal.title }}</strong><span>{{ proposal.status }} · {{ proposal.source }} · {{ proposal.evidenceIds.join(', ') }}</span></li></ul>
        </section>
      </section>

      <section v-else-if="activeView === 'reports'" class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 06</p><h1 id="page-title" tabindex="-1">Reports &amp; decisions</h1><p class="page-lede">Export a traceable model assessment or record a human architecture decision.</p></div>
          <button class="button button--primary" type="button" @click="exportAssessment">Export assessment report</button>
        </div>
        <div class="reports-grid">
          <section class="decision-form-panel">
            <p class="eyebrow">Architecture Decision Record</p><h2>Record a decision</h2>
            <label class="field-label">Decision title<input v-model="decisionTitle" maxlength="200" autocomplete="off"></label>
            <label class="field-label">Context<textarea v-model="decisionContext" maxlength="5000" rows="3"></textarea></label>
            <label class="field-label">Decision<textarea v-model="decisionChoice" maxlength="5000" rows="3"></textarea></label>
            <label class="field-label">Consequences<textarea v-model="decisionConsequences" maxlength="5000" rows="2"></textarea></label>
            <button class="button button--primary" type="button" @click="saveDecision">Save decision record</button>
          </section>
          <section class="decision-list-panel">
            <p class="eyebrow">Decision history</p><h2>{{ project.decisions.length }} recorded</h2>
            <article v-for="decision in [...project.decisions].reverse()" :key="decision.id" class="decision-card">
              <div><span class="review-tag">{{ decision.status }}</span><span class="decision-date">{{ new Date(decision.createdAt).toLocaleDateString() }}</span></div>
              <h3>{{ decision.title }}</h3><p>{{ decision.decision }}</p>
              <p class="field-note">Evidence: {{ decision.evidenceIds.length ? decision.evidenceIds.join(', ') : 'Not attached' }}</p>
              <button class="text-button" type="button" @click="exportDecision(decision)">Download ADR <span aria-hidden="true">↓</span></button>
            </article>
            <p v-if="project.decisions.length === 0" class="empty-note">Decisions made while reviewing proposals are recorded here. Add a decision above to start a traceable record.</p>
          </section>
        </div>
      </section>

      <section v-else class="view" aria-labelledby="page-title">
        <div class="page-heading page-heading--compact">
          <div><p class="eyebrow">Workbench / 07</p><h1 id="page-title" tabindex="-1">Settings &amp; privacy</h1><p class="page-lede">The browser workbench is local-first. No account, telemetry, or cloud project sync is configured. Local AI is optional and requires separate setup and consent.</p></div>
          <span class="local-badge"><span aria-hidden="true"></span> AI transfer requires consent</span>
        </div>
        <div class="settings-grid">
          <section class="settings-panel">
            <p class="eyebrow">Data boundary</p><h2>Browser-local storage</h2>
            <ul class="assumption-list">
              <li>Projects are saved in same-origin IndexedDB on this browser.</li>
              <li>Browser-local data is not encrypted, may be evicted, and can be accessed by software with access to this device/profile.</li>
              <li>Do not store confidential, classified, operationally sensitive, or personal data in this demonstration.</li>
              <li>The optional Advisor gateway receives the current architecture and selected evidence only after you check its explicit consent box and request analysis.</li>
              <li>Import and export transfer project files only when you choose those actions.</li>
            </ul>
            <div class="settings-meta"><span>Saved projects</span><strong>{{ savedProjects.length }}</strong></div>
            <div class="settings-meta"><span>Current project storage</span><strong>{{ storageState === 'saved' ? 'Saved' : storageState === 'saving' ? 'Saving' : storageState === 'error' ? 'Unavailable' : 'Opening' }}</strong></div>
            <button class="button button--danger-quiet" type="button" @click="deleteCurrentProject">Delete current project</button>
          </section>
          <section class="settings-panel">
            <p class="eyebrow">Display</p><h2>Motion preference</h2>
            <p>Sentinel respects the operating system’s reduced-motion preference. You can also reduce motion for this page.</p>
            <button class="button button--quiet" type="button" :aria-pressed="reduceMotion" @click="toggleMotionPreference">{{ reduceMotion ? 'Use system motion preference' : 'Reduce motion' }}</button>
          </section>
          <section class="settings-panel settings-panel--wide">
            <p class="eyebrow">Product limits</p><h2>Read before relying on results</h2>
            <div class="limit-grid">
              <div><strong>Simulation</strong><p>Seeded queueing abstraction; no production telemetry or empirical calibration.</p></div>
              <div><strong>Security</strong><p>Rule findings concern model declarations only; no scanning, exploitation, or compliance certification.</p></div>
              <div><strong>AI</strong><p>Optional local Ollama inference requires a separately configured loopback gateway and explicit consent. Model output is evidence-checked but may still be wrong; review proposals before applying them.</p></div>
              <div><strong>Publication</strong><p>Hosting, source availability, name clearance, manual accessibility, and production headers remain unverified.</p></div>
            </div>
          </section>
          <section class="settings-panel settings-panel--wide" aria-labelledby="license-heading">
            <p class="eyebrow">License and source</p>
            <h2 id="license-heading">GNU Affero General Public License, version 3 only</h2>
            <p>Copyright (C) 2026 SpiegelForge. This software comes with no warranty. You may convey this work under AGPL-3.0-only.</p>
            <a href="/LICENSE">Read the full AGPL-3.0-only license</a>
            <p><a href="/THIRD-PARTY-LICENSES.txt">Read browser runtime third-party licenses and notices</a></p>
            <p><a href="/THIRD-PARTY-GATEWAY-LICENSES.txt">Read .NET AI gateway third-party licenses</a></p>
            <p>Source repository configured for this build: <a :href="sourceRepositoryUrl">SpiegelForge Sentinel on GitHub</a>. Confirm the repository is public and contains the corresponding source before deployment.</p>
          </section>
        </div>
      </section>
    </main>

    <footer class="app-footer">
      <span>SPIEGELFORGE SENTINEL <span aria-hidden="true">·</span> SF-SENTINEL-001 <span aria-hidden="true">·</span> v0.1.0</span>
      <span>{{ globalStatus }}</span>
      <a href="/LICENSE">AGPL-3.0-only license</a>
      <a :href="sourceRepositoryUrl">Sentinel source</a>
      <a href="https://spiegelforge.dk" rel="noreferrer">SpiegelForge <span aria-hidden="true">↗</span></a>
    </footer>
    <div class="visually-hidden" role="status" aria-live="polite">{{ globalStatus }}</div>
  </div>
</template>
