export type OpenRow = string | null

declare module 'claude-code' {
  interface PluginState {
    overclock: { openRow: OpenRow; bandHidden: boolean; tickerHidden: boolean; tick: number; detail: string }
  }
}
