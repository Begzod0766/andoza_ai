import { test, expect, phoneOnly, signIn, studioReady } from './fixtures'

phoneOnly()

test('Space Planner previews three free layouts, saves only the selection and can undo it', async ({ page, api }) => {
  await signIn(page, api)
  const room = api.rooms[0]
  const washer = { id: 'w1', wallId: 'B', positionMm: 1600 }
  const sofa = { id: 's1', furniture_id: 'couch_84', x: 0, y: 0, rotation: 0 }
  room.state = { furniture: [sofa], lights: [{ id: 'l1', type: 'floor_lamp', xMm: 2800, zMm: 2400 }], washers: [washer] }
  api.on('POST', '/rooms/:id/thumbnail', () => undefined)
  api.on('GET', '/rooms/:id/ai-concepts/latest', () => null)
  await page.goto('/studio/room-1/ichkarida')
  await studioReady(page, api)
  const unlock = page.getByRole('button', { name: 'Tahrirlashni yoqish' })
  if (await unlock.isVisible()) await unlock.tap()
  const saved = () => room.state as { furniture: typeof sofa[]; washers: typeof washer[] }
  const before = saved().furniture
  await page.getByRole('button', { name: 'AI dizayner' }).tap()
  await page.getByTestId('planner-open').tap()
  const choices = page.getByTestId('planner-options').getByRole('button')
  await expect(choices).toHaveCount(3)
  const locate = page.getByRole('button', { name: /^Rejada ko‘rsatish .*Kir yuvish/ })
  const marker = page.getByRole('button', { name: /^2 · Kir yuvish/ })
  await locate.tap()
  await expect(locate).toHaveAttribute('aria-pressed', 'true')
  await expect(marker).toHaveAttribute('aria-pressed', 'true')
  await expect(marker).toBeInViewport()
  for (const i of [0, 1, 2]) {
    await choices.nth(i).tap()
    await expect(choices.nth(i)).toHaveAttribute('aria-pressed', 'true')
  }
  await expect(marker).toHaveAttribute('aria-pressed', 'true')
  expect(saved().furniture).toEqual(before)
  await page.getByTestId('planner-apply').tap()
  await expect.poll(() => saved().furniture).not.toEqual(before)
  expect(saved().washers[0]).toMatchObject(washer)
  await page.getByRole('status').filter({ hasText: 'AI Space Planner' }).getByText('Qaytarish', { exact: true }).tap()
  await expect.poll(() => saved().furniture).toEqual(before)
  expect(api.calls.filter(c => /^POST .*(ai-design|ai-concept|render)/.test(c))).toEqual([])
})
