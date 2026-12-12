// Pure parts of the quota band, with no `$`: the tests feed them plain values.
//
// With no mesa, a session reads two accounts by itself: Codex from the newest
// rollouts of its home (CODEX_HOME, else ~/.codex), and Claude Code from
// `claude -p /usage`, which starts no model turn.
//
// With a mesa (an orchestrator of several accounts, its registry in
// ~/.mesa/workers.json), each Codex home has two readings. The mesa's probe (its app-server's
// account/rateLimits/read, kept in <MESA_HOME>/state/workers/<id>.json) carries the
// login tag; the home's newest rollout carries the windows the server sent with its
// last turn. The band shows the fresher of the two. A Claude Code profile has the
// mesa's probe alone (`claude -p /usage` in the profile's folder), in the same file.
// Gemini comes from the Antigravity CLI's own answer to
// `agy -p /usage --output-format json`.

import type { CotaEstado, CotaJanela, CotaLeitura, CotaPasta, CotaRetrato, GeminiGrupo, GeminiLeitura } from '../types'

export type Worker = {
  id: string
  label: string
  tipo: 'codex' | 'claude'
  // The Codex home, or the Claude Code profile's folder (its CLAUDE_CONFIG_DIR).
  pasta: string
  priority: number
  enabled: boolean
}

export type Leitura = CotaLeitura

type JanelaMesa = { usedPercent?: number; resetsAt?: number | string | null }

// The parts of a worker's state file the band reads.
export type EstadoMesa = {
  probe?: {
    ok?: boolean
    at?: string
    planType?: string
    accountTag?: string | null
    primary?: JanelaMesa | null
    secondary?: JanelaMesa | null
  } | null
  paused?: { until?: string | null } | null
  loginError?: { message?: string } | null
  cooldownUntil?: string | null
}

export type Pasta = { worker: Worker; mesa: EstadoMesa | null; sessao: Leitura | null }

// Seconds or milliseconds since the epoch, or a date string, as milliseconds.
const toMs = (v: unknown): number => {
  if (v === null || v === undefined || v === '') return Number.NaN
  if (typeof v === 'number') return v < 1e12 ? v * 1000 : v
  return Date.parse(String(v))
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null

// The accounts of the mesa's workers.json: its Codex homes, then its Claude Code
// profiles, each kind by priority. Any other kind is left out.
export function lerRegistro(text: string): Worker[] {
  const raw: unknown = JSON.parse(text)
  const list: unknown[] = isObject(raw) && Array.isArray(raw.workers) ? raw.workers : []
  const workers: Worker[] = []
  list.forEach((w, i) => {
    if (!isObject(w) || typeof w.id !== 'string') return
    const kind = w.kind ?? 'codex'
    const tipo = kind === 'codex' || kind === 'claude' ? kind : null
    const pasta = tipo === 'codex' ? w.codexHome : tipo === 'claude' ? w.configDir : null
    if (!tipo || typeof pasta !== 'string') return
    workers.push({
      id: w.id,
      label: typeof w.label === 'string' ? w.label : w.id,
      tipo,
      pasta,
      priority: typeof w.priority === 'number' ? w.priority : i + 1,
      enabled: w.enabled !== false,
    })
  })
  const ordem = { codex: 0, claude: 1 } as const
  return workers.sort((a, b) => ordem[a.tipo] - ordem[b.tipo] || a.priority - b.priority)
}

// %VAR% from the variables given, and a leading ~ as the user's folder.
export function expandir(path: string, env: Readonly<Record<string, string | undefined>>): string {
  const s = path.replace(/%([A-Za-z0-9_()]+)%/g, (m: string, name: string) => env[name.toUpperCase()] ?? m)
  const home = env.USERPROFILE ?? env.HOME
  return home && /^~([\\/]|$)/.test(s) ? home + s.slice(1) : s
}

// The account a session reads by itself, with no mesa: "Codex" and "Claude". In a
// mesa registry "business" is a workspace's first seat, "business3" its third; the
// Claude Code profile "claude-conta-a" is "Claude A".
export function apelido(id: string, tipo: Worker['tipo'] = 'codex'): string {
  if (id === tipo) return tipo === 'codex' ? 'Codex' : 'Claude'
  if (tipo === 'claude') {
    const resto = /^claude-(?:conta-)?(.+)$/i.exec(id)?.[1]
    return resto ? 'Claude ' + (resto.length === 1 ? resto.toUpperCase() : resto) : id
  }
  const m = /^business(\d*)$/i.exec(id)
  return m ? 'b' + (m[1] || '1') : id
}

// The plan a registry label promises, when it names one.
export function planoEsperado(label: string): string | null {
  if (/\bplus\b/i.test(label)) return 'plus'
  if (/\b(business|team)\b/i.test(label)) return 'team'
  if (/\bpro\b/i.test(label)) return 'pro'
  if (/\bmax\b/i.test(label)) return 'max'
  return null
}

const janelaDaMesa = (w: JanelaMesa | null | undefined): CotaJanela | null => {
  if (!w) return null
  const r = toMs(w.resetsAt)
  return { used: Number(w.usedPercent) || 0, resetsAt: Number.isFinite(r) ? r : null }
}

export function leituraDaMesa(estado: EstadoMesa | null): Leitura | null {
  const p = estado?.probe
  if (!p || p.ok === false) return null
  const at = toMs(p.at)
  if (!Number.isFinite(at)) return null
  return { at, plano: p.planType ?? '', h5: janelaDaMesa(p.primary), semana: janelaDaMesa(p.secondary), fonte: 'mesa' }
}

const janelaDaSessao = (w: unknown, at: number): CotaJanela | null => {
  if (!isObject(w)) return null
  const r =
    w.resets_at !== undefined && w.resets_at !== null
      ? toMs(w.resets_at)
      : typeof w.resets_in_seconds === 'number'
        ? at + w.resets_in_seconds * 1000
        : Number.NaN
  return { used: Number(w.used_percent) || 0, resetsAt: Number.isFinite(r) ? r : null }
}

// The last token_count with rate limits in the end of a rollout. The text may start
// mid-line (a read from an offset): that line does not parse and is skipped.
export function leituraDaSessao(tail: string): Leitura | null {
  const lines = tail.split(/\r?\n/)
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i] ?? ''
    if (!line.includes('"token_count"') || !line.includes('"rate_limits"')) continue
    let ev: unknown
    try {
      ev = JSON.parse(line)
    } catch {
      continue
    }
    if (!isObject(ev) || !isObject(ev.payload)) continue
    const p = ev.payload
    if (p.type !== 'token_count' || !isObject(p.rate_limits)) continue
    const at = toMs(ev.timestamp)
    if (!Number.isFinite(at)) continue
    const rl = p.rate_limits
    return {
      at,
      plano: typeof rl.plan_type === 'string' ? rl.plan_type : '',
      h5: janelaDaSessao(rl.primary, at),
      semana: janelaDaSessao(rl.secondary, at),
      fonte: 'sessao',
    }
  }
  return null
}

// A window whose reset already passed is a new one, with nothing used yet.
export const viva = (j: CotaJanela | null, agora: number): CotaJanela | null =>
  j && j.resetsAt !== null && j.resetsAt <= agora ? { used: 0, resetsAt: null } : j

function estadoDe(m: EstadoMesa | null, agora: number, l: Leitura | null): CotaEstado {
  if (m?.paused && (!m.paused.until || toMs(m.paused.until) > agora)) return 'pausado'
  if (m?.loginError) return 'login'
  if (toMs(m?.cooldownUntil) > agora) return 'limite'
  return l ? 'livre' : 'sem-dados'
}

export function montarRetrato(pastas: readonly Pasta[], agora: number): CotaRetrato {
  const cotas = pastas
    .filter((p) => p.worker.enabled)
    .map(({ worker, mesa, sessao }): CotaPasta => {
      const daMesa = leituraDaMesa(mesa)
      const melhor =
        [daMesa, sessao].filter((l): l is Leitura => l !== null).sort((a, b) => b.at - a.at)[0] ?? null
      // The probe's login tag holds while the fresher reading is on the same plan: a
      // newer session on another plan means the home changed account after the probe.
      const tagDaMesa = mesa?.probe?.accountTag ?? null
      const tag = daMesa && tagDaMesa && (melhor === daMesa || melhor?.plano === daMesa.plano) ? tagDaMesa : null
      const plano = melhor?.plano ?? ''
      const esperado = planoEsperado(worker.label)
      return {
        id: worker.id,
        tipo: worker.tipo,
        nome: apelido(worker.id, worker.tipo),
        plano,
        planoTrocado: esperado !== null && plano !== '' && plano !== esperado,
        h5: viva(melhor?.h5 ?? null, agora),
        semana: viva(melhor?.semana ?? null, agora),
        lidoEm: melhor?.at ?? null,
        fonte: melhor?.fonte ?? null,
        estado: estadoDe(mesa, agora, melhor),
        tag,
      }
    })
  const porTag = new Map<string, CotaPasta[]>()
  for (const c of cotas) if (c.tag) porTag.set(c.tag, [...(porTag.get(c.tag) ?? []), c])
  const grupos = [...porTag.values()].filter((g) => g.length > 1)
  // Homes on one login spend one quota: each shows the group's freshest reading.
  const iguais = cotas.map((c) => {
    const g = c.tag ? porTag.get(c.tag) : undefined
    if (!g || g.length < 2) return c
    const nova = g.reduce((a, b) => ((b.lidoEm ?? 0) > (a.lidoEm ?? 0) ? b : a))
    return nova === c ? c : { ...c, h5: nova.h5, semana: nova.semana, lidoEm: nova.lidoEm, fonte: nova.fonte }
  })
  return { cotas: iguais, mesmaConta: grupos.map((g) => g.map((c) => c.nome)), montadoEm: agora }
}

// ---- the Antigravity CLI's quota: `agy -p /usage --output-format json` ----

const nomeDoGrupo = (nome: string): string =>
  /gemini/i.test(nome) ? 'Gemini' : /claude|gpt/i.test(nome) ? 'Claude/GPT' : nome

// A bucket's remaining fraction as the part used. A reset at the epoch's start
// (1970) marks a window never used, which has no reset to wait for.
const janelaDoAgy = (restante: unknown, reset: unknown): CotaJanela | null => {
  if (typeof restante !== 'number' || !Number.isFinite(restante)) return null
  const t = toMs(reset)
  return { used: Math.min(100, Math.max(0, (1 - restante) * 100)), resetsAt: t > 0 ? t : null }
}

// The plain answer: one "<group>\t<bucket>\t<NN>%\t<reset>" per line.
function leituraDoTexto(texto: string, agora: number): GeminiLeitura | null {
  const grupos = new Map<string, GeminiGrupo>()
  for (const line of texto.split(/\r?\n/)) {
    const [grupo = '', balde = '', valor = '', reset] = line.split('\t')
    const m = /^(\d+(?:\.\d+)?)%$/.exec(valor.trim())
    if (!grupo || !m) continue
    const nome = nomeDoGrupo(grupo)
    const g = grupos.get(nome) ?? { nome, h5: null, semana: null }
    const j = janelaDoAgy(Number(m[1]) / 100, reset)
    if (/five|5\s*h/i.test(balde)) g.h5 = j
    else if (/week/i.test(balde)) g.semana = j
    grupos.set(nome, g)
  }
  return grupos.size ? { at: agora, grupos: [...grupos.values()] } : null
}

// What agy printed: its groups, or its plain lines when the structured part is
// missing; null for an error or no answer at all.
export function leituraDoAgy(saida: string, agora: number): GeminiLeitura | null {
  let raw: unknown
  try {
    raw = JSON.parse(saida)
  } catch {
    return leituraDoTexto(saida, agora)
  }
  if (!isObject(raw) || (raw.status !== undefined && raw.status !== 'SUCCESS')) return null
  const data = isObject(raw.command) && isObject(raw.command.data) ? raw.command.data : null
  const grupos: GeminiGrupo[] = []
  for (const g of data && Array.isArray(data.groups) ? data.groups : []) {
    if (!isObject(g) || typeof g.name !== 'string' || !Array.isArray(g.buckets)) continue
    const grupo: GeminiGrupo = { nome: nomeDoGrupo(g.name), h5: null, semana: null }
    for (const b of g.buckets) {
      if (!isObject(b)) continue
      const j = janelaDoAgy(b.remaining_fraction, b.reset_time)
      if (b.window === '5h') grupo.h5 = j
      else if (b.window === 'weekly') grupo.semana = j
    }
    grupos.push(grupo)
  }
  if (grupos.length) return { at: agora, grupos }
  return typeof raw.response === 'string' ? leituraDoTexto(raw.response, agora) : null
}

// A reading kept in the shared file, while it still has the shape written.
export function leituraGuardada(v: unknown): GeminiLeitura | null {
  if (!isObject(v) || typeof v.at !== 'number' || !Array.isArray(v.grupos)) return null
  const grupos = v.grupos.filter((g): g is GeminiGrupo => isObject(g) && typeof g.nome === 'string')
  return grupos.length ? { at: v.at, grupos } : null
}

// Gemini always; another group (Claude and GPT inside agy) once it has been used.
export const gruposVisiveis = (l: GeminiLeitura | null, agora: number): GeminiGrupo[] =>
  (l?.grupos ?? [])
    .map((g) => ({ ...g, h5: viva(g.h5, agora), semana: viva(g.semana, agora) }))
    .filter((g) => g.nome === 'Gemini' || (g.h5?.used ?? 0) > 0 || (g.semana?.used ?? 0) > 0)

// ---- Claude Code's own quota: `claude -p /usage --output-format json` ----
//
// The CLI answers its /usage with no model turn: an envelope whose `result` holds
// "Current session: 5% used · resets Dec 10, 6:19pm (America/Sao_Paulo)" for the 5
// hours and "Current week (all models): 0% used · resets Dec 17, 12:59pm (…)" for the
// week.

const MESES = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']

// An IANA zone the runtime knows, else '' (this machine's).
function zonaValida(nome: string | undefined): string {
  const zona = (nome ?? '').trim()
  if (!zona) return ''
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zona })
    return zona
  } catch {
    return ''
  }
}

type Relogio = { ano: number; mes: number; dia: number; hora: number; minuto: number; segundo: number }

// The wall clock of a zone ('' = this machine's) at an instant.
function relogio(zona: string, ms: number): Relogio {
  if (!zona) {
    const d = new Date(ms)
    return {
      ano: d.getFullYear(),
      mes: d.getMonth(),
      dia: d.getDate(),
      hora: d.getHours(),
      minuto: d.getMinutes(),
      segundo: d.getSeconds(),
    }
  }
  const p: Record<string, string> = {}
  for (const x of new Intl.DateTimeFormat('en-US', {
    timeZone: zona,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(new Date(ms)))
    p[x.type] = x.value
  return {
    ano: Number(p.year),
    mes: Number(p.month) - 1,
    dia: Number(p.day),
    hora: Number(p.hour) % 24,
    minuto: Number(p.minute),
    segundo: Number(p.second),
  }
}

// A wall time of a zone as epoch ms; the offset is read twice, so a summer-time
// change between the guess and the answer still lands on the hour asked.
function horaNaZona(zona: string, ano: number, mes: number, dia: number, hora: number, minuto: number): number {
  if (!zona) return new Date(ano, mes, dia, hora, minuto).getTime()
  const parede = Date.UTC(ano, mes, dia, hora, minuto)
  const desvio = (ms: number): number => {
    const w = relogio(zona, ms)
    return Date.UTC(w.ano, w.mes, w.dia, w.hora, w.minuto, w.segundo) - Math.floor(ms / 1000) * 1000
  }
  return parede - desvio(parede - desvio(parede))
}

// "resets Dec 10, 6:19pm (America/Sao_Paulo)" or "resets 6pm (Europe/Lisbon)" as
// epoch ms. The CLI gives no year: a date more than half a year behind is next
// year's; a time alone is its next occurrence. null when no time is said.
export function resetDoClaude(linha: string, agora: number): number | null {
  const m =
    /resets\s+(?:(?:on|at)\s+)?(?:([A-Za-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(\d{4}),?\s+)?(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(?:([ap])\.?m\b\.?)?\s*(?:\(([^)]+)\))?/i.exec(
      linha,
    )
  if (!m) return null
  let hora = Number(m[4])
  const minuto = Number(m[5] ?? 0)
  if (m[6]) hora = (hora % 12) + (/p/i.test(m[6]) ? 12 : 0)
  if (hora > 23 || minuto > 59) return null
  const zona = zonaValida(m[7])
  const hoje = relogio(zona, agora)
  if (m[1]) {
    const mes = MESES.indexOf(m[1].slice(0, 3).toLowerCase())
    if (mes < 0) return null
    const ano = m[3] ? Number(m[3]) : hoje.ano
    const dia = Number(m[2])
    const ms = horaNaZona(zona, ano, mes, dia, hora, minuto)
    return !m[3] && ms < agora - 180 * 864e5 ? horaNaZona(zona, ano + 1, mes, dia, hora, minuto) : ms
  }
  const ms = horaNaZona(zona, hoje.ano, hoje.mes, hoje.dia, hora, minuto)
  return ms > agora ? ms : horaNaZona(zona, hoje.ano, hoje.mes, hoje.dia + 1, hora, minuto)
}

// What `claude -p /usage --output-format json` printed, as a reading; null for an
// error, a refusal or an answer with neither window.
export function leituraDoClaude(saida: string, agora: number): Leitura | null {
  let raw: unknown
  try {
    raw = JSON.parse(saida)
  } catch {
    return null
  }
  if (!isObject(raw) || raw.is_error === true || typeof raw.result !== 'string') return null
  const linhas = raw.result.split(/\r?\n/)
  const janela = (rotulo: RegExp): CotaJanela | null => {
    const linha = linhas.find((l) => rotulo.test(l)) ?? ''
    const usado = /(\d+(?:[.,]\d+)?)\s*%\s*used/i.exec(linha)
    if (!usado?.[1]) return null
    return { used: Number(usado[1].replace(',', '.')), resetsAt: resetDoClaude(linha, agora) }
  }
  const h5 = janela(/^\W*current session\b/i)
  const semana = janela(/^\W*current week \(all models\)/i)
  return h5 || semana ? { at: agora, plano: '', h5, semana, fonte: 'sessao' } : null
}

// A Claude reading kept in the shared file, while it still has the shape written.
export function claudeGuardado(v: unknown): Leitura | null {
  if (!isObject(v) || typeof v.at !== 'number' || !('h5' in v) || !('semana' in v)) return null
  return {
    at: v.at,
    plano: typeof v.plano === 'string' ? v.plano : '',
    h5: (v.h5 as CotaJanela | null) ?? null,
    semana: (v.semana as CotaJanela | null) ?? null,
    fonte: 'sessao',
  }
}

// ---- what the band writes ----

// How much of a window is left, in whole percent: what every surface shows, the
// rings by their length and the legends, the pane and the footer in figures.
export const sobra = (j: CotaJanela): number => 100 - Math.round(Math.min(100, Math.max(0, j.used)))

export const livre = (j: CotaJanela | null): string => (j ? String(sobra(j)) : '–')

// A window's level, on the figure shown: amber once 30% or less of it is left,
// red once 10% or less.
export const nivel = (j: CotaJanela | null): 'error' | 'warning' | null =>
  !j ? null : sobra(j) <= 10 ? 'error' : sobra(j) <= 30 ? 'warning' : null

export const emLista = (nomes: readonly string[]): string =>
  nomes.length < 2 ? nomes.join('') : nomes.slice(0, -1).join(', ') + ' e ' + nomes[nomes.length - 1]

export const aviso = (grupos: readonly (readonly string[])[]): string | null =>
  grupos.length ? grupos.map(emLista).join('; ') + ': mesma conta' : null

export function idade(ms: number): string {
  const min = Math.max(0, Math.round(ms / 60_000))
  if (min < 60) return min + ' min'
  const h = Math.round(min / 60)
  return h < 48 ? h + ' h' : Math.round(h / 24) + ' d'
}

// How long until then, short: "54min", "2h54", "5d18h". Minutes are rounded up under
// a day and hours past it, so the wait shown is never shorter than the real one.
export function falta(ms: number): string {
  const min = Math.max(1, Math.ceil(ms / 60_000))
  if (min < 60) return min + 'min'
  if (min < 24 * 60) return Math.floor(min / 60) + 'h' + String(min % 60).padStart(2, '0')
  const horas = Math.ceil(ms / 3_600_000)
  return Math.floor(horas / 24) + 'd' + (horas % 24 ? (horas % 24) + 'h' : '')
}

// How long until a window frees up; null for one with no reset to wait for.
export const restante = (j: CotaJanela | null, agora: number): string | null =>
  j && j.resetsAt !== null && j.resetsAt > agora ? falta(j.resetsAt - agora) : null

// When a window with 10% or less left frees up; the week first, as it outlasts
// the 5 hours.
export function volta(h5: CotaJanela | null, semana: CotaJanela | null, agora: number): string | null {
  for (const j of [semana, h5]) {
    const t = nivel(j) === 'error' ? restante(j, agora) : null
    if (t) return t
  }
  return null
}

export const ROTULO: Record<Exclude<CotaEstado, 'livre'>, string> = {
  pausado: 'pausado',
  login: 'sem login',
  limite: 'no limite',
  'sem-dados': 'sem leitura',
}

// ---- what the rings draw ----

// What is left of a window as one glyph, by quarters, as the ring draws it, for
// the terminal's footer, where a cell holds no drawing: a full ring for a window
// untouched, an empty one only for a spent window, anything between a quarter
// short of either, so a little use and a little left both show; a dash for a
// window never read.
export function glifo(j: CotaJanela | null): string {
  if (!j) return '–'
  const resta = sobra(j)
  if (resta === 100) return '●'
  if (resta === 0) return '○'
  return ['◔', '◑', '◕'][Math.min(3, Math.max(1, Math.round(resta / 25))) - 1] ?? '◔'
}

// How long until a window frees up, once it has been used: an untouched window
// has nothing to wait for.
export const espera = (j: CotaJanela | null, agora: number): string | null =>
  j && Math.round(j.used) >= 1 ? restante(j, agora) : null

// The side of a ring in the band above the desktop's prompt, in CSS pixels: room
// for two arcs around the mark within the band's line.
export const LADO = 24

// The ring's inks. The band draws it in a frame of its own, which the app's
// theme keys do not reach, so mid tones that read on the light ground and on the
// dark one: gray, amber once 30% or less is left, red once 10% or less.
export const TINTA = { base: '#808080', warning: '#d97706', error: '#dc2626' } as const

// The gray of a window with more than 30% left, track and arc, and of the mark,
// set to each theme where the frame's style applies: the app keeps
// prefers-color-scheme on its own theme, and the frame follows it. These hold the
// mark at 4.5:1 or more on each ground; TINTA.base stays in the attributes for a
// frame with no style.
export const CINZA = { claro: '#73726c', escuro: '#a3a19b' } as const

const xml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

// The mark inside a ring: Codex by X (C is Claude's), b1..b5 by their digit, a
// Claude Code profile ("Claude A") by its letter, any other name (plus, Claude,
// Gemini) by its first letter.
export const marca = (nome: string): string =>
  (/^codex$/i.test(nome) ? 'X' : null) ??
  /^b(\d+)$/i.exec(nome)?.[1] ?? /^claude (\S)$/i.exec(nome)?.[1]?.toUpperCase() ?? nome.slice(0, 1).toUpperCase()

// The legend of one ring, a fact a line: its title, how much of each window is
// left and, once used, when it frees up, then whatever else holds (the login's
// other homes, a state, an old reading).
export function legenda(
  titulo: string,
  h5: CotaJanela | null,
  semana: CotaJanela | null,
  agora: number,
  extras: readonly string[] = [],
): string {
  const semLeitura = ROTULO['sem-dados']
  if (!h5 && !semana) return [titulo, semLeitura, ...extras.filter((x) => x !== semLeitura)].join('\n')
  const janela = (rotulo: string, j: CotaJanela | null): string => {
    if (!j) return rotulo + ': ' + semLeitura
    const t = espera(j, agora)
    return rotulo + ': ' + livre(j) + '% livre' + (t ? ' · volta em ' + t : '')
  }
  return [titulo, janela('5h', h5), janela('semana', semana), ...extras].join('\n')
}

// One ring as an SVG LADO pixels square: what is left of the 5 hours as an arc
// outside and of the week as a thinner arc within it, each from the top over a
// faint track, both in the window's level ink, so a window untouched is a whole
// circle, a spent one its faint red track alone and one never read a dotted
// track; the mark in the middle; and for a login shared with another home an
// amber dot on the corner, the arcs cut around it. Its legend shows on hover,
// and the arcs thicken under the pointer.
//
// The band draws an interactive SVG in a sandboxed frame of its own, after a
// scrub, so one ring's id and style never meet another's. What the ring needs to
// be seen sits in plain attributes the scrub keeps, the mark on a baseline worked
// out here rather than by dominant-baseline; the style only adds the hover.
export function anel(
  h5: CotaJanela | null,
  semana: CotaJanela | null,
  letra: string,
  dica: string,
  compartilhada: boolean,
): string {
  const k = LADO / 24
  const n = (v: number): string => String(Math.round(v * 100) / 100)
  const c = n(LADO / 2)
  // One window's circle, `h` the 5-hour one and `w` the week's: its track, and
  // over it an arc as long as what is left, in the level's ink; the gray of either
  // follows the theme (`s`). A window never read keeps a dotted gray track, so it
  // reads neither as whole nor as spent.
  const volta = (j: CotaJanela | null, classe: 'h' | 'w', raio: number, largura: number): string => {
    const roda = 2 * Math.PI * raio
    const circulo = `cx="${c}" cy="${c}" r="${n(raio)}" fill="none" stroke-width="${n(largura)}"`
    if (!j) {
      // Dots that divide the circle evenly, so no seam shows at the top.
      const passo = roda / Math.round(roda / (3.2 * k))
      return (
        `<circle class="t ${classe} s" ${circulo} stroke="${TINTA.base}" stroke-opacity=".5"` +
        ` stroke-dasharray="${n(passo * 0.4)} ${n(passo * 0.6)}"/>`
      )
    }
    const cor = nivel(j)
    const s = cor ? '' : ' s'
    const tinta = `stroke="${TINTA[cor ?? 'base']}"`
    const resta = sobra(j)
    const trilho = `<circle class="t ${classe}${s}" ${circulo} ${tinta} stroke-opacity=".35"/>`
    const arco =
      resta > 0
        ? `<circle class="a ${classe}${s}" ${circulo} ${tinta} stroke-linecap="round"` +
          ` stroke-dasharray="${n((resta / 100) * roda)} ${n(roda)}" transform="rotate(-90 ${c} ${c})"/>`
        : ''
    return trilho + arco
  }
  const px = n(LADO - 2.9 * k)
  const py = n(2.9 * k)
  const corte = compartilhada
    ? `<defs><mask id="corte"><rect width="${LADO}" height="${LADO}" fill="#fff"/>` +
      `<circle cx="${px}" cy="${py}" r="${n(4 * k)}" fill="#000"/></mask></defs>`
    : ''
  const ponto = compartilhada ? `<circle cx="${px}" cy="${py}" r="${n(2.4 * k)}" fill="${TINTA.warning}"/>` : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${LADO}" height="${LADO}" viewBox="0 0 ${LADO} ${LADO}">` +
    `<style>.s{stroke:${CINZA.claro}}.m{fill:${CINZA.claro}}` +
    `@media (prefers-color-scheme:dark){.s{stroke:${CINZA.escuro}}.m{fill:${CINZA.escuro}}}` +
    `.t,.a{transition:stroke-width .15s ease-out}` +
    `svg:hover .h{stroke-width:${n(2.8 * k)}}svg:hover .w{stroke-width:${n(2.5 * k)}}` +
    `@media (prefers-reduced-motion:reduce){.t,.a{transition:none}}</style>` +
    corte +
    `<g><title>${xml(dica)}</title><rect width="${LADO}" height="${LADO}" fill="transparent"/>` +
    `<g${compartilhada ? ' mask="url(#corte)"' : ''}>` +
    volta(h5, 'h', 10.7 * k, 2.2 * k) +
    volta(semana, 'w', 7.4 * k, 2 * k) +
    `</g>${ponto}` +
    `<text class="m" x="${c}" y="${n(LADO / 2 + 3.3 * k)}" fill="${TINTA.base}" font-family="'Segoe UI',system-ui,sans-serif"` +
    ` font-size="${n(9.5 * k)}" font-weight="600" text-anchor="middle">${xml(letra)}</text></g></svg>`
  )
}
