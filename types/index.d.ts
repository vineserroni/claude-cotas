// The quota band's state contract: what its drawing reads from $.state.

// One rate-limit window: percent used (0-100) and when it resets, in epoch ms.
export type CotaJanela = { used: number; resetsAt: number | null }

// One reading of an account: when, on which plan, both windows, and whether it
// came from the mesa's probe or from the account's own session or CLI.
export type CotaLeitura = {
  at: number
  plano: string
  h5: CotaJanela | null
  semana: CotaJanela | null
  fonte: 'mesa' | 'sessao'
}

export type CotaEstado = 'livre' | 'pausado' | 'login' | 'limite' | 'sem-dados'

// One account of the mesa's registry, a Codex home or a Claude Code profile, from
// its freshest reading.
export type CotaPasta = {
  id: string
  tipo: 'codex' | 'claude'
  nome: string
  plano: string
  planoTrocado: boolean
  h5: CotaJanela | null
  semana: CotaJanela | null
  lidoEm: number | null
  fonte: 'mesa' | 'sessao' | null
  estado: CotaEstado
  tag: string | null
}

// Every account, the Codex homes and then the Claude Code profiles, each kind in
// registry order, and the groups of accounts logged in to one login.
export type CotaRetrato = { cotas: CotaPasta[]; mesmaConta: string[][]; montadoEm: number }

// One quota group of the Antigravity CLI (agy): its models share both windows.
export type GeminiGrupo = { nome: string; h5: CotaJanela | null; semana: CotaJanela | null }

// What `agy -p /usage` answered, and when.
export type GeminiLeitura = { at: number; grupos: GeminiGrupo[] }

// The quotas' pane beside the chat: not opened yet, open and drawn, open but
// waiting for room (the band above the prompt shows them meanwhile), or closed.
export type CotaPainel = 'nenhum' | 'aberto' | 'esperando' | 'fechado'

declare module 'claude-code' {
  interface PluginState {
    cotas: {
      retrato: Shaped<CotaRetrato | null>
      gemini: Shaped<GeminiLeitura | null>
      claude: Shaped<CotaLeitura | null>
      lendo: boolean
      painel: CotaPainel
    }
  }
}
