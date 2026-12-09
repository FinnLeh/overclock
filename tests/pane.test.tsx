import { expect, test } from 'claude-code/testing'

const S = {
  id: 'abc', cwd: '/w/app', repo: null, branch: 'main', state: 'need', reason: 'Replied, your turn',
  since: Date.now() - 60_000, lastActive: Date.now() - 60_000, started: Date.now() - 600_000,
  brief: { headline: 'Other session', waiting: 'Review it', at: Date.now() },
}

test('the pane expands a card with its ▸ button', async ($, on) => {
  const mem: Record<string, unknown> = { 's:abc': S, schema: 1 }
  on('store.get', (_, e) => ({ value: mem[e.key] }))
  on('store.set', (_, e) => { mem[e.key] = e.value; return { value: undefined } })
  on('store.keys', () => ({ value: Object.keys(mem) }))

  const ui = await $.ui.mount({
    plugin: 'overclock', surface: 'desktop', component: 'Pane', requestId: 'overclock',
    props: { title: 'Sessions', isFocused: true, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  })
  expect(await ui.find({ type: 'Button', key: 'chev-abc' })).toBeDefined()
  const r = await ui.press({ key: 'chev-abc' })
  expect(r?.element).toBe('chev-abc')
  expect(await ui.find({ type: 'Button', key: 'go-abc' })).toBeDefined()
  await ui.unmount()
})
