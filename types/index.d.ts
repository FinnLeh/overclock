export type OpenRow = string | null

declare module 'claude-code' {
  interface PluginState {
    switchboard: { openRow: OpenRow; bandHidden: boolean; tickerHidden: boolean; tick: number; detail: string }
  }
}
