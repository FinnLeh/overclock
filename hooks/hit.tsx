// An invisible layer laid under a card or the band: a click anywhere on it
// (anywhere the buttons above it don't cover) tells the hooks module.
import type { ClientModule, JsonValue } from 'claude-code'

const Hit: ClientModule<JsonValue> = (props, surface) => {
  surface.onPointer(ev => {
    if (ev.type === 'up' && (ev.button === undefined || ev.button === 'left')) {
      surface.post(props)
    }
  })

  return surface.elements.Box({ width: '100%', height: '100%' })
}

export default Hit
