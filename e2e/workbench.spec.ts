import AxeBuilder from '@axe-core/playwright'
import { expect, test } from '@playwright/test'

test('workbench provides keyboard navigation and architecture alternatives', async ({ page }) => {
  const pageErrors: string[] = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  await page.goto('/')
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()

  await page.keyboard.press('Tab')
  const skipLink = page.getByRole('link', { name: 'Skip to main content' })
  await expect(skipLink).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('main')).toBeFocused()

  await page.getByRole('button', { name: 'Architecture' }).click()
  await expect(page).toHaveTitle('Architecture | SpiegelForge Sentinel')
  await expect(page.getByRole('heading', { name: 'Architecture model' })).toBeFocused()
  await page.getByText('Inspect components and flows as a list').click()
  await page.getByRole('table').getByRole('button').first().click()

  const node = page.locator('.vue-flow__node').first()
  const before = await node.getAttribute('style')
  await page.getByRole('button', { name: 'Move right' }).focus()
  await page.keyboard.press('Enter')
  await expect(node).not.toHaveAttribute('style', before ?? '')
  await expect(page.getByText('Create a data flow without dragging')).toBeVisible()

  await page.getByRole('button', { name: 'Web clients', exact: true }).click()
  await page.getByRole('textbox', { name: 'Component name' }).fill('Keyboard-tested component')
  await page.getByRole('textbox', { name: 'Component name' }).press('Tab')
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()

  await page.reload()
  await page.getByRole('button', { name: 'Architecture' }).click()
  await page.getByText('Inspect components and flows as a list').click()
  await expect(page.getByRole('button', { name: 'Keyboard-tested component', exact: true })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('favicon identifies the SpiegelForge Sentinel product', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()
  await expect(page).toHaveTitle('Overview | SpiegelForge Sentinel')
  await expect(page.locator('link[rel="icon"]')).toHaveAttribute('href', '/favicon.svg')

  const favicon = await page.request.get('/favicon.svg')
  expect(favicon.ok()).toBe(true)
  expect(await favicon.text()).toContain('>SFS</text>')
})

test('baseline simulation completes and reports its measurements', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Simulation' }).click()
  await page.getByRole('button', { name: /Run simulation/ }).click()
  await expect(page.locator('.simulation-state')).toHaveText('COMPLETE', { timeout: 15_000 })
  await expect(page.getByRole('heading', { name: 'Simulation results' })).toBeVisible()
  await expect(page.getByText('Complete measurement window')).toBeVisible()
})

test('simulation scenarios expose reproducible workload and failure outcomes', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Simulation' }).click()
  await page.getByLabel(/Arrival rate/).fill('20')
  const duration = page.getByLabel(/Duration/)
  await duration.fill('10')
  await duration.press('Tab')
  await page.getByLabel(/Random seed/).fill('123')

  const run = async (scenario: string) => {
    await page.getByLabel('Scenario').selectOption(scenario)
    await page.getByRole('button', { name: /Run simulation/ }).click()
    await expect(page.locator('.results-section .eyebrow').first()).toContainText(`-${scenario}-`)
    await expect(page.locator('.simulation-state')).toHaveText('COMPLETE', { timeout: 15_000 })
    const generated = page.locator('.metric-tile').filter({ hasText: /^Generated/ }).locator('strong')
    return Number(await generated.innerText())
  }

  const baselineGenerated = await run('baseline')
  const spikeGenerated = await run('traffic-spike')
  expect(spikeGenerated).toBeGreaterThan(baselineGenerated * 2)
  await expect(page.locator('.results-section .scenario-note')).toContainText('multiplied by 4')

  await run('service-failure')
  const profileService = page.getByRole('row').filter({ hasText: 'Profile service' })
  await expect(profileService.getByRole('cell').last()).toHaveText('60%')
  await expect(page.locator('.metric-tile').filter({ hasText: /^Error rate/ }).locator('strong')).not.toHaveText('0%')
  await expect(page.locator('.results-section .scenario-note')).toContainText('rejected during the middle 40%')
  const serviceFailureGenerated = Number(
    await page.locator('.metric-tile').filter({ hasText: /^Generated/ }).locator('strong').innerText(),
  )
  const errorRateTile = page.locator('.metric-tile').filter({ hasText: /^Error rate/ })
  const terminalErrors = Number((await errorRateTile.locator('small').innerText()).split(' ')[0])
  expect(terminalErrors / serviceFailureGenerated).toBeGreaterThan(0.2)
  const serviceFailureErrorRate = await errorRateTile.locator('strong').innerText()
  console.info(
    `[scenario-qa] seed=123 duration=10s arrival=20 req/s; baseline=${baselineGenerated} generated; traffic-spike=${spikeGenerated} generated; service-failure=${serviceFailureGenerated} generated, terminalErrors=${terminalErrors}, errorRate=${serviceFailureErrorRate}, profileServiceAvailability=60%`,
  )
})

test('local AI sends project context only after explicit consent', async ({ page }) => {
  const gatewayRequests: string[] = []
  let submittedPayload: Record<string, unknown> | undefined
  page.on('request', (request) => {
    if (request.url().startsWith('http://127.0.0.1:5182/')) gatewayRequests.push(request.url())
  })
  await page.route('http://127.0.0.1:5182/api/v1/analysis', async (route) => {
    if (route.request().method() === 'OPTIONS') {
      await route.fulfill({
        status: 204,
        headers: {
          'access-control-allow-origin': 'http://127.0.0.1:4173',
          'access-control-allow-methods': 'POST',
          'access-control-allow-headers': 'content-type',
        },
      })
      return
    }

    submittedPayload = route.request().postDataJSON() as Record<string, unknown>
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      headers: { 'access-control-allow-origin': 'http://127.0.0.1:4173' },
      body: JSON.stringify({
        summary: 'The current model includes a declared service replica count.',
        observations: [{
          title: 'Review service capacity',
          detail: 'Compare the current design against the same seeded workload.',
          evidenceIds: ['component:profile-service'],
        }],
        proposals: [{
          title: 'Review a second profile service replica',
          componentId: 'profile-service',
          beforeReplicas: 2,
          afterReplicas: 3,
          rationale: 'Compare the changed design against the same seeded workload.',
          evidenceIds: ['component:profile-service'],
        }],
        generatedAt: '2026-12-08T12:00:00Z',
        provider: 'Ollama (local)',
      }),
    })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Advisor', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Analyze with local Ollama' })).toBeVisible()
  expect(gatewayRequests).toEqual([])

  await page.getByLabel(/I explicitly consent to send this architecture/).check()
  await page.getByRole('button', { name: /Analyze current architecture locally/ }).click()
  await expect(page.getByRole('heading', { name: 'Analysis summary' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Review a second profile service replica' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Accept after review' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Reject and record' })).toBeVisible()
  expect(gatewayRequests.length).toBeGreaterThanOrEqual(1)
  expect(gatewayRequests.every((url) => url === 'http://127.0.0.1:5182/api/v1/analysis')).toBe(true)
  expect(submittedPayload?.consentAcknowledged).toBe(true)
  expect(submittedPayload).not.toHaveProperty('decisions')
  expect(submittedPayload).not.toHaveProperty('revisions')
})

test('overview has no detected WCAG 2.2 A/AA violations', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(results.violations).toEqual([])
})

test('settings expose the AGPL notice and full license text', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'GNU Affero General Public License, version 3 only' })).toBeVisible()
  await expect(page.getByText('Copyright (C) 2026 SpiegelForge. This software comes with no warranty. You may convey this work under AGPL-3.0-only.')).toBeVisible()
  await expect(page.getByRole('link', { name: 'SpiegelForge Sentinel on GitHub' })).toHaveAttribute('href', 'https://github.com/SpiegelForge/spiegelforge-sentinel')
  await expect(page.getByRole('link', { name: 'Read browser runtime third-party licenses and notices' })).toHaveAttribute('href', '/THIRD-PARTY-LICENSES.txt')
  await expect(page.getByRole('link', { name: 'Read .NET AI gateway third-party licenses' })).toHaveAttribute('href', '/THIRD-PARTY-GATEWAY-LICENSES.txt')
  const browserNotices = await page.request.get('/THIRD-PARTY-LICENSES.txt')
  expect(browserNotices.status()).toBe(200)
  expect(await browserNotices.text()).toContain('Runtime packages (54):')
  const gatewayNotices = await page.request.get('/THIRD-PARTY-GATEWAY-LICENSES.txt')
  expect(gatewayNotices.status()).toBe(200)
  expect(await gatewayNotices.text()).toContain('OllamaSharp 5.5.2')
  await page.getByRole('link', { name: 'Read the full AGPL-3.0-only license' }).click()
  await expect(page.getByText('GNU AFFERO GENERAL PUBLIC LICENSE')).toBeVisible()
})

test('workbench views have no detected WCAG 2.2 A/AA violations', async ({ page }) => {
  await page.goto('/')
  await expect(page.getByText('Saved locally', { exact: true })).toBeVisible()

  for (const view of ['Architecture', 'Simulation', 'Security', 'Compare', 'Advisor', 'Reports', 'Settings']) {
    await page.getByRole('button', { name: view, exact: true }).click()
    const results = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
      .analyze()
    const violations = results.violations.map((violation) => ({
      id: violation.id,
      help: violation.help,
      elements: violation.nodes.map((node) => ({
        target: node.target.join(' '),
        html: node.html,
        failureSummary: node.failureSummary,
      })),
    }))
    expect(violations, `${view} accessibility violations`).toEqual([])
  }
})

test('overview does not overflow supported viewport widths', async ({ page }) => {
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    const sizes = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }))
    expect(sizes.documentWidth, `horizontal overflow at ${width}px`).toBeLessThanOrEqual(sizes.viewportWidth)
  }
})

test('architecture and simulation remain within mobile, tablet, and desktop widths', async ({ page }) => {
  for (const width of [320, 375, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/')
    await page.getByRole('button', { name: 'Architecture', exact: true }).click()
    let sizes = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }))
    expect(sizes.documentWidth, `architecture overflows at ${width}px`).toBeLessThanOrEqual(sizes.viewportWidth)

    await page.getByRole('button', { name: 'Simulation', exact: true }).click()
    sizes = await page.evaluate(() => ({
      documentWidth: document.documentElement.scrollWidth,
      viewportWidth: document.documentElement.clientWidth,
    }))
    expect(sizes.documentWidth, `simulation overflows at ${width}px`).toBeLessThanOrEqual(sizes.viewportWidth)
  }
})
