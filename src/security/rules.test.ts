import { describe, expect, it } from 'vitest'
import { createExampleProject } from '../domain/examples'
import { evaluateSecurityRules } from './rules'

describe('defensive model-based security rules', () => {
  it('distinguishes an undocumented public-entry control from a control explicitly marked absent', () => {
    const architecture = createExampleProject('digital-service').architecture
    const gateway = architecture.components.find((component) => component.id === 'edge-gateway')!
    gateway.controls.authentication = 'unknown'
    gateway.controls.rateLimiting = 'absent'

    const findings = evaluateSecurityRules(architecture)
    const authentication = findings.find((finding) => finding.ruleId === 'SEC-ENTRY-AUTHENTICATION-UNKNOWN')
    const rateLimit = findings.find((finding) => finding.ruleId === 'SEC-ENTRY-RATELIMITING')

    expect(authentication?.severity).toBe('medium')
    expect(authentication?.confidence).toBe('low')
    expect(authentication?.assumptions[0]).toMatch(/unknown means undocumented/i)
    expect(rateLimit?.severity).toBe('high')
    expect(rateLimit?.evidence[0]?.componentIds).toContain('edge-gateway')
  })

  it('returns stable evidence identifiers and labels results as model observations', () => {
    const architecture = createExampleProject('restricted-service').architecture
    const first = evaluateSecurityRules(architecture)
    const second = evaluateSecurityRules(architecture)

    expect(first.map((finding) => finding.id)).toEqual(second.map((finding) => finding.id))
    expect(first.every((finding) => finding.ruleVersion && finding.evidence.length > 0 && finding.reviewStatus === 'needs-review')).toBe(true)
  })
})
