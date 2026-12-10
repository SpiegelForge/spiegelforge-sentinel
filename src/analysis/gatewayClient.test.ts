import { afterEach, describe, expect, it, vi } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { analyzeArchitecture } from './gatewayClient'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('local AI gateway client', () => {
  it('does not make a request unless the user explicitly consents', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    const project = createExampleProject('digital-service')

    await expect(analyzeArchitecture(project, false)).rejects.toThrow(/Explicit consent/)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('sends a bounded project projection and accepts a proposal linked to current evidence', async () => {
    const project = createExampleProject('digital-service')
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        summary: 'The service has declared spare capacity.',
        observations: [{
          title: 'Replica capacity',
          detail: 'A second replica can improve modeled service capacity.',
          evidenceIds: ['component:profile-service'],
        }],
        proposals: [{
          title: 'Review another profile service replica',
          componentId: 'profile-service',
          beforeReplicas: 2,
          afterReplicas: 3,
          rationale: 'Compare the changed design against the same seeded workload.',
          evidenceIds: ['component:profile-service'],
        }],
        generatedAt: '2026-12-08T12:00:00Z',
        provider: 'Ollama (local)',
      }),
    } as Response)
    vi.stubGlobal('fetch', fetchMock)

    const result = await analyzeArchitecture(project, true)
    const request = JSON.parse(fetchMock.mock.calls[0]![1]!.body as string) as Record<string, unknown>

    expect(fetchMock).toHaveBeenCalledWith(
      'http://127.0.0.1:5182/api/v1/analysis',
      expect.objectContaining({ method: 'POST' }),
    )
    expect(request.consentAcknowledged).toBe(true)
    expect(request).not.toHaveProperty('decisions')
    expect(request).not.toHaveProperty('revisions')
    expect(result.proposals[0]?.componentId).toBe('profile-service')
  })

  it('rejects model evidence references not present in the submitted project', async () => {
    const project = createExampleProject('digital-service')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        summary: 'Analysis summary.',
        observations: [{
          title: 'Unsupported claim',
          detail: 'This observation cites an unknown identifier.',
          evidenceIds: ['unknown-evidence'],
        }],
        proposals: [],
        generatedAt: '2026-12-08T12:00:00Z',
        provider: 'Ollama (local)',
      }),
    } as Response))

    await expect(analyzeArchitecture(project, true)).rejects.toThrow(/valid evidence references/)
  })

  it('rejects a proposal when its before value no longer matches the architecture', async () => {
    const project = createExampleProject('digital-service')
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        summary: 'Analysis summary.',
        observations: [],
        proposals: [{
          title: 'Stale proposal',
          componentId: 'profile-service',
          beforeReplicas: 1,
          afterReplicas: 2,
          rationale: 'This proposal was generated against an older architecture.',
          evidenceIds: ['component:profile-service'],
        }],
        generatedAt: '2026-12-08T12:00:00Z',
        provider: 'Ollama (local)',
      }),
    } as Response))

    await expect(analyzeArchitecture(project, true)).rejects.toThrow(/does not match the current architecture/)
  })
})
