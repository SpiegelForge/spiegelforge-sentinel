import { describe, expect, it } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { maximumImportBytes, parseProjectFile, serializeProject } from './transfer'

describe('project file transfer', () => {
  it('round-trips a synthetic project through the versioned format', () => {
    const project = createExampleProject('digital-service')

    expect(parseProjectFile(serializeProject(project))).toEqual(project)
  })

  it('round-trips a human-reviewable proposal created by the local AI gateway', () => {
    const project = createExampleProject('digital-service')
    project.proposals.push({
      id: 'proposal-local-ai',
      title: 'Review another profile service replica',
      status: 'proposed',
      componentId: 'profile-service',
      field: 'replicas',
      beforeValue: 2,
      afterValue: 3,
      rationale: 'Compare the changed design against the same seeded workload.',
      evidenceIds: ['component:profile-service'],
      source: 'local-ai',
      createdAt: '2026-12-08T12:00:00.000Z',
    })

    expect(parseProjectFile(serializeProject(project))).toEqual(project)
  })

  it('rejects malformed, unsupported, and oversized project files', () => {
    expect(() => parseProjectFile('{')).toThrow(/not valid JSON/)
    expect(() => parseProjectFile('{"schemaVersion":999}')).toThrow(/supported Sentinel project schema/)
    expect(() => parseProjectFile(' '.repeat(maximumImportBytes + 1))).toThrow(/1 MiB or smaller/)
  })
})
