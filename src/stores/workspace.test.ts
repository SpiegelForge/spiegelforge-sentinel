import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it } from 'vitest'
import { useWorkspaceStore } from './workspace'

describe('workspace proposal resolution', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it('can replace a project using the reactive project exposed by the store', () => {
    const workspace = useWorkspaceStore()
    const projectName = workspace.project.name

    expect(() => workspace.replaceProject(workspace.project)).not.toThrow()
    expect(workspace.project.name).toBe(projectName)
  })

  it('keeps a proposal proposed when its rejection decision cannot be recorded', () => {
    const workspace = useWorkspaceStore()
    const proposalId = workspace.addProposal({
      title: 'Review replica increase',
      componentId: workspace.project.architecture.components[0]!.id,
      field: 'replicas',
      beforeValue: 1,
      afterValue: 2,
      rationale: 'Synthetic test proposal.',
      evidenceIds: [],
      source: 'curated-example',
    })
    for (let index = 0; index < 100; index += 1) {
      workspace.addDecision({
        title: `Existing decision ${index}`,
        status: 'rejected',
        context: '',
        decision: '',
        consequences: '',
        evidenceIds: [],
      })
    }

    expect(() => workspace.resolveProposal(proposalId, false)).toThrow('at most 100 architecture decisions')
    expect(workspace.project.proposals[0]?.status).toBe('proposed')
    expect(workspace.project.decisions).toHaveLength(100)
  })

  it('records a rejection before changing proposal status', () => {
    const workspace = useWorkspaceStore()
    const architectureBefore = JSON.stringify(workspace.project.architecture)
    const proposalId = workspace.addProposal({
      title: 'Review replica increase',
      componentId: workspace.project.architecture.components[0]!.id,
      field: 'replicas',
      beforeValue: 1,
      afterValue: 2,
      rationale: 'Synthetic test proposal.',
      evidenceIds: [],
      source: 'curated-example',
    })

    workspace.resolveProposal(proposalId, false)

    expect(workspace.project.proposals[0]?.status).toBe('rejected')
    expect(workspace.project.decisions.at(-1)?.status).toBe('rejected')
    expect(JSON.stringify(workspace.project.architecture)).toBe(architectureBefore)
  })
})
