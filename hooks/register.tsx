// The quotas of this session's own Codex home and Claude login, or of each account
// of a mesa's registry (its Codex homes, e.g. plus and b1..b5, and its
// Claude Code profiles) and of the Gemini group of the Antigravity CLI: how much of
// their 5-hour and weekly windows is left, how long until each frees up, and a
// warning when two accounts share one login.
//
// On the desktop they stay in the band above the prompt: a ring per home and
// group as long as what is left of its 5 hours, the week's within it, its mark
// inside, the time until it frees up beside it, and both windows in its own legend
// on hover; then ↻. The terminal keeps them in the prompt footer, a ring glyph per
// home, whole while untouched. /cotas opens them whole
// in a pane beside the chat (the desktop app docks it in place of the session
// rail, so it never opens unasked); while no surface has room for that pane, the
// terminal's band shows them, with a button that opens it.
//
// With no mesa, Codex comes from the newest rollouts of its home (CODEX_HOME, else
// ~/.codex), read once a minute, and Claude Code from `claude -p /usage` run with
// this session's own login (no agent turn, no quota spent), shared by every
// session through a small file and asked again once it is four minutes old. An
// account with no reading, or a CLI that is not installed, shows no ring.
//
// With a mesa (~/.mesa/workers.json, or MESA_HOME), its accounts take their place:
// Codex from files the mesa and Codex already write, read once a minute. A
// Claude Code profile comes from the mesa's own reading of it, in the same files:
// the mesa runs `claude -p /usage` in the profile's folder, with none of this
// session's variables (no agent turn, no quota spent), and a session asks it for a
// new reading once the freshest is four minutes old (MESA_CLI names the mesa's
// script; without it ↻ and the profiles' refresh rely on the mesa's own runs).
// Gemini comes from
// `agy -p /usage` (no agent turn, no quota spent). agy takes some 13 s to start and
// sign in, so every session shares its reading through a small file and asks agy
// only once that file is four minutes old. ↻ asks for all of them now. No token is
// read or kept here.

import { atom, read, update } from 'claude-code'
import type { Elements, EngineInterface, FsEntry, Register, RenderSurface } from 'claude-code'

import type { CotaJanela, CotaPasta, GeminiGrupo } from '../types'
import {
  anel,
  aviso,
  claudeGuardado,
  emLista,
  espera,
  expandir,
  glifo,
  gruposVisiveis,
  idade,
  LADO,
  legenda,
  leituraDaSessao,
  leituraDoClaude,
  leituraDoAgy,
  leituraGuardada,
  lerRegistro,
  marca,
  montarRetrato,
  livre,
  nivel,
  restante,
  ROTULO,
  volta,
} from './cotas'
import type { EstadoMesa, Leitura, Pasta, Worker } from './cotas'

const AGY_USO = ['-p', '/usage', '--output-format', 'json']
// Claude Code's /usage with no session saved and none of the person's MCP servers;
// `--settings <file>` (written beside the shared readings) turns their hooks off.
const CLAUDE_USO = ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config']
const PAINEL = 'cotas'
const TITULO = 'Cotas'
const MINUTO = 60_000
// Every five minutes each session looks at the shared reading and asks agy when it
// is four minutes old, so one agy run serves every session.
const GEMINI_A_CADA = 5 * MINUTO
const GEMINI_FRESCA = 4 * MINUTO
// The same for the Claude Code profiles, whose reading the mesa keeps.
const CLAUDE_A_CADA = 5 * MINUTO
const CLAUDE_FRESCA = 4 * MINUTO
// A rollout's last token_count sits near its end: the last 256 KiB are read.
const CAUDA = 256 * 1024
// What heads each window's figures: what is left of it.
const TOPO_5H = '5h livre'
const TOPO_SEMANA = 'semana livre'
// Cells of a percent ("100%") and of a wait ("5d18h"). A window is the two with a
// cell between, at least as wide as its header; the 5-hour one keeps a cell more,
// to stand apart from the week.
const PCT = 4
const TEMPO = 5
const BLOCO_5H = Math.max(PCT + 1 + TEMPO, TOPO_5H.length) + 1
const BLOCO_SEMANA = Math.max(PCT + 1 + TEMPO, TOPO_SEMANA.length)
// Between two columns of lines: a cell, the rule, a cell.
const ENTRE = 3
// The cells the pane asks for where it is docked: one column of lines.
const LARGURA_PAINEL = 36
// A reading older than this shows its age beside ↻ and in a ring's legend.
const VELHO = 30 * MINUTO

// The elements a surface draws with, whichever surface it is.
type Tabela = Elements[RenderSurface]
// One line, a Codex home or a Gemini group: its name as text, to size its column,
// and as drawn.
type Linha = { titulo: string; nome: JSX.Element; h5: CotaJanela | null; semana: CotaJanela | null }
// A column of lines and the cells its names take.
type Coluna = { linhas: Linha[]; nome: number }
// What a drawing shows: the readings as they stand.
type Quadro = {
  agora: number
  cotas: readonly CotaPasta[]
  grupos: readonly GeminiGrupo[]
  velho: string | null
  alerta: string | null
  ocupado: boolean
}
// Where it is drawn: the cells and rows there are, whether one column comes
// first (beside the chat) or the fewest rows (above the prompt), whether ↻ can be
// pressed there, and what closes the drawing.
type Lugar = { colunas: number; linhas: number; umaColuna: boolean; comBotao: boolean; rodape: JSX.Element | null }
// One ring: a Codex home, a Claude Code profile or a Gemini group, the title its
// legend opens with, its two windows, whether it shares a login, and what the
// legend tells past the windows (the login's other accounts, a state, the age of a
// reading over half an hour old).
type Anel = {
  nome: string
  titulo: string
  h5: CotaJanela | null
  semana: CotaJanela | null
  tipo: 'codex' | 'claude' | 'gemini'
  compartilhada: boolean
  extras: string[]
}

// The order of the rings and the lines: Codex's homes, the Claude Code profiles,
// then the Gemini groups, a rule between each two kinds.
const TIPOS = ['codex', 'claude', 'gemini'] as const

// Change a shape tag when its type's fields change: a value an earlier version
// stored, which outlives a reload, is then read as null.
const retrato = atom({ plugin: 'cotas', key: 'retrato' } as const, null, { shape: 'retrato-2' })
const gemini = atom({ plugin: 'cotas', key: 'gemini' } as const, null, { shape: 'gemini-1' })
const claude = atom({ plugin: 'cotas', key: 'claude' } as const, null, { shape: 'claude-1' })
const lendo = atom({ plugin: 'cotas', key: 'lendo' } as const, false)
const painel = atom({ plugin: 'cotas', key: 'painel' } as const, 'nenhum')

// A path under a folder, with the folder's own separator (\\ on Windows, / elsewhere).
const juntar = (base: string, ...partes: string[]): string =>
  [base.replace(/[\\/]+$/, ''), ...partes].join(base.includes('\\') ? '\\' : '/')

type Ambiente = Record<string, string | undefined>

async function ambiente($: EngineInterface): Promise<Ambiente> {
  return {
    USERPROFILE: await $.env.get('USERPROFILE'),
    HOME: await $.env.get('HOME'),
    LOCALAPPDATA: await $.env.get('LOCALAPPDATA'),
    APPDATA: await $.env.get('APPDATA'),
    CODEX_HOME: await $.env.get('CODEX_HOME'),
    XDG_CACHE_HOME: await $.env.get('XDG_CACHE_HOME'),
  }
}

const casa = (env: Ambiente): string => env.USERPROFILE ?? env.HOME ?? '~'

// Where the readings every session shares are kept.
const pastaCache = (env: Ambiente): string | null =>
  env.LOCALAPPDATA
    ? juntar(env.LOCALAPPDATA, 'cotas')
    : env.XDG_CACHE_HOME
      ? juntar(env.XDG_CACHE_HOME, 'cotas')
      : env.HOME
        ? juntar(env.HOME, '.cache', 'cotas')
        : null

// Runs a CLI by its name; on Windows, where an npm install leaves a .cmd that no
// process starts without a shell, again through cmd. Rejects when it cannot start.
async function rodar($: EngineInterface, comando: string, args: readonly string[], timeoutMs: number) {
  try {
    return await $.process.run([comando, ...args], { timeoutMs })
  } catch (err) {
    if (!(await $.env.get('COMSPEC'))) throw err
    return await $.process.run(['cmd', '/d', '/c', comando, ...args], { timeoutMs })
  }
}

// An account a session reads by itself, with no mesa.
const proprio = (tipo: Worker['tipo'], pasta: string): Worker => ({
  id: tipo,
  label: tipo,
  tipo,
  pasta,
  priority: tipo === 'codex' ? 1 : 2,
  enabled: true,
})

// Cells a text takes on screen: one per character, the text-style selector none.
const celulas = (s: string): number => [...s].filter((ch) => ch !== '\uFE0E').length

// The lines in columns of so many, each column as wide as its longest name (the
// first one's at least as wide as what heads it).
function dividir(linhas: readonly Linha[], porColuna: number, larguraTopo: number): Coluna[] {
  const cols: Coluna[] = []
  for (let i = 0; i < linhas.length; i += porColuna) {
    const parte = linhas.slice(i, i + porColuna)
    cols.push({ linhas: parte, nome: Math.max(i === 0 ? larguraTopo : 0, ...parte.map((l) => celulas(l.titulo))) })
  }
  return cols
}

const larguraDe = (cols: readonly Coluna[]): number =>
  cols.reduce((soma, c) => soma + c.nome + 1 + BLOCO_5H + 1 + BLOCO_SEMANA, 0) + ENTRE * (cols.length - 1)

async function listar($: EngineInterface, dir: string): Promise<FsEntry[]> {
  try {
    return await $.fs.list(dir)
  } catch {
    return []
  }
}

async function lerJson($: EngineInterface, caminho: string): Promise<unknown> {
  try {
    return JSON.parse(await $.fs.read(caminho)) as unknown
  } catch {
    return null
  }
}

// The newest day folders of <home>\sessions\YYYY\MM\DD, newest first.
async function diasRecentes($: EngineInterface, raiz: string, quantos: number): Promise<string[]> {
  const desc = (xs: FsEntry[]): string[] =>
    xs
      .filter((x) => x.kind === 'dir' && /^\d+$/.test(x.name))
      .map((x) => x.name)
      .sort()
      .reverse()
  const dias: string[] = []
  for (const ano of desc(await listar($, raiz))) {
    for (const mes of desc(await listar($, juntar(raiz, ano)))) {
      for (const dia of desc(await listar($, juntar(raiz, ano, mes)))) {
        dias.push(juntar(raiz, ano, mes, dia))
        if (dias.length >= quantos) return dias
      }
    }
  }
  return dias
}

// A rollout read once is read again only when its size or time changed.
const vistas = new Map<string, { size: number; mtimeMs: number; leitura: Leitura | null }>()

// The quota the server sent with the home's last turn, from its newest rollouts.
async function ultimaSessao($: EngineInterface, home: string): Promise<Leitura | null> {
  const arquivos: { caminho: string; size: number; mtimeMs: number }[] = []
  for (const dia of await diasRecentes($, juntar(home, 'sessions'), 2)) {
    for (const f of await listar($, dia)) {
      if (f.kind === 'file' && /^rollout-.*\.jsonl$/.test(f.name)) {
        arquivos.push({ caminho: juntar(dia, f.name), size: f.size, mtimeMs: f.mtimeMs })
      }
    }
  }
  arquivos.sort((a, b) => b.mtimeMs - a.mtimeMs)
  for (const f of arquivos.slice(0, 3)) {
    const antes = vistas.get(f.caminho)
    let leitura: Leitura | null
    if (antes && antes.size === f.size && antes.mtimeMs === f.mtimeMs) {
      leitura = antes.leitura
    } else {
      const offset = Math.max(0, f.size - CAUDA)
      try {
        leitura = leituraDaSessao(await $.fs.read(f.caminho, { offset, length: f.size - offset }))
      } catch {
        leitura = null
      }
      vistas.set(f.caminho, { size: f.size, mtimeMs: f.mtimeMs, leitura })
    }
    if (leitura) return leitura
  }
  return null
}

let emCurso: Promise<void> | null = null
// Whether the last read found a mesa's registry: its accounts then stand in for
// the session's own Codex home and Claude login.
let modoMesa = false

async function lerTexto($: EngineInterface, caminho: string): Promise<string> {
  try {
    return await $.fs.read(caminho)
  } catch {
    return ''
  }
}

// Reads every account once, the mesa's or the session's own; a call while a read
// runs joins it.
function ler($: EngineInterface): Promise<void> {
  emCurso ??= (async () => {
    try {
      const env = await ambiente($)
      const mesaHomeVar = await $.env.get('MESA_HOME')
      const mesaHome = mesaHomeVar ? expandir(mesaHomeVar, env) : juntar(casa(env), '.mesa')
      const registro = await lerTexto($, juntar(mesaHome, 'workers.json'))
      let pastas: Pasta[]
      if (registro.trim()) {
        // A registry that does not parse throws: the drawing keeps what it last drew.
        const workers = lerRegistro(registro)
        modoMesa = true
        pastas = await Promise.all(
          workers.map(async (worker) => ({
            worker,
            mesa: (await lerJson($, juntar(mesaHome, 'state', 'workers', worker.id + '.json'))) as EstadoMesa | null,
            // A Codex home's own last turn; a Claude Code profile has the mesa's reading alone.
            sessao: worker.tipo === 'codex' ? await ultimaSessao($, expandir(worker.pasta, env)) : null,
          })),
        )
      } else {
        modoMesa = false
        const home = env.CODEX_HOME ? expandir(env.CODEX_HOME, env) : juntar(casa(env), '.codex')
        const codex = await ultimaSessao($, home)
        const doClaude: Leitura | null = await read($, claude)
        pastas = [
          ...(codex ? [{ worker: proprio('codex', home), mesa: null, sessao: codex }] : []),
          ...(doClaude ? [{ worker: proprio('claude', ''), mesa: null, sessao: doClaude }] : []),
        ]
      }
      const agora = await $.clock.now()
      await update($, retrato, () => montarRetrato(pastas, agora))
    } catch {
      // A registry that does not parse: the drawing keeps what it last drew.
    } finally {
      emCurso = null
    }
  })()
  return emCurso
}

// Each Gemini read waits for the one before: a forced read queued behind a timer's
// still runs agy, and a timer's queued behind a forced read finds the file fresh.
let filaGemini: Promise<boolean | null> = Promise.resolve(true)
// agy could not start: it is not installed, so only ↻ tries it again.
let semAgy = false

// True when agy answered (or, unforced, the shared file was fresh), false when it
// failed, null when it is not installed.
function lerGemini($: EngineInterface, forcar: boolean): Promise<boolean | null> {
  filaGemini = filaGemini.then(() => umaLeituraGemini($, forcar))
  return filaGemini
}

async function umaLeituraGemini($: EngineInterface, forcar: boolean): Promise<boolean | null> {
  try {
    const dir = pastaCache(await ambiente($))
    const arquivo = dir ? juntar(dir, 'gemini.json') : null
    const guardada = arquivo ? leituraGuardada(await lerJson($, arquivo)) : null
    if (guardada) await update($, gemini, (atual) => (atual && atual.at >= guardada.at ? atual : guardada))
    if (!forcar && guardada && (await $.clock.now()) - guardada.at < GEMINI_FRESCA) return true
    if (semAgy && !forcar) return null
    let r
    try {
      r = await rodar($, 'agy', AGY_USO, 60_000)
    } catch {
      semAgy = true
      return null
    }
    semAgy = false
    const nova = r.exitCode === 0 ? leituraDoAgy(r.stdout, await $.clock.now()) : null
    if (!nova) return false
    await update($, gemini, () => nova)
    if (arquivo) {
      try {
        await $.fs.write(arquivo, JSON.stringify(nova))
      } catch {
        // Unwritable: each session asks agy itself.
      }
    }
    return true
  } catch {
    return false
  }
}

// Each reading of this session's own Claude login waits for the one before.
let filaProprio: Promise<boolean | null> = Promise.resolve(true)
// The claude CLI could not start: only ↻ tries it again.
let semClaude = false

// True when the CLI answered (or, unforced, the shared file was fresh, or a mesa
// reads the accounts), false when it failed, null when it is not installed.
function lerClaudeProprio($: EngineInterface, forcar: boolean): Promise<boolean | null> {
  filaProprio = filaProprio.then(() => umaLeituraClaudeProprio($, forcar))
  return filaProprio
}

async function umaLeituraClaudeProprio($: EngineInterface, forcar: boolean): Promise<boolean | null> {
  if (modoMesa) return true
  try {
    const dir = pastaCache(await ambiente($))
    const arquivo = dir ? juntar(dir, 'claude.json') : null
    const guardada = arquivo ? claudeGuardado(await lerJson($, arquivo)) : null
    if (guardada) await update($, claude, (atual) => (atual && atual.at >= guardada.at ? atual : guardada))
    if (!forcar && guardada && (await $.clock.now()) - guardada.at < CLAUDE_FRESCA) {
      await ler($)
      return true
    }
    if (semClaude && !forcar) return null
    const semHooks = dir ? juntar(dir, 'sem-hooks.json') : null
    if (semHooks) {
      try {
        await $.fs.write(semHooks, '{"disableAllHooks":true}')
      } catch {
        // Unwritable: the person's hooks run with the read.
      }
    }
    let r
    try {
      r = await rodar($, 'claude', [...CLAUDE_USO, ...(semHooks ? ['--settings', semHooks] : [])], 90_000)
    } catch {
      semClaude = true
      return null
    }
    semClaude = false
    const nova = r.exitCode === 0 ? leituraDoClaude(r.stdout, await $.clock.now()) : null
    if (!nova) return false
    await update($, claude, () => nova)
    if (arquivo) {
      try {
        await $.fs.write(arquivo, JSON.stringify(nova))
      } catch {
        // Unwritable: each session asks the CLI itself.
      }
    }
    await ler($)
    return true
  } catch {
    return false
  }
}

// Each Claude read waits for the one before, so two never ask the mesa at once.
let filaClaude: Promise<void> = Promise.resolve()

function lerClaude($: EngineInterface): Promise<void> {
  filaClaude = filaClaude.then(() => umaLeituraClaude($))
  return filaClaude
}

// Asks the mesa to read the Claude Code profiles once the freshest reading of any
// is four minutes old, then reads its files again. The mesa runs the CLI with the
// profile's own folder and none of this session's variables, so the login read is
// the profile's, never this session's. While ↻ runs, the mesa reads them already.
async function umaLeituraClaude($: EngineInterface): Promise<void> {
  if (sondando || !modoMesa) return
  const mesaCli = await $.env.get('MESA_CLI')
  if (!mesaCli) return
  const contas = ((await read($, retrato))?.cotas ?? []).filter((c) => c.tipo === 'claude')
  const agora = await $.clock.now()
  if (contas.every((c) => c.lidoEm !== null && agora - c.lidoEm < CLAUDE_FRESCA)) return
  try {
    await $.process.run(['node', mesaCli, 'workers', '--tipo', 'claude'], { timeoutMs: 180_000 })
  } catch {
    // No node, or no answer within three minutes: the rings keep what they showed.
    return
  }
  await ler($)
}

// Opens the pane beside the chat, as the person asked (/cotas, a press), and notes
// whether a surface drew it: an asked open is drawn at any width.
async function abrir($: EngineInterface): Promise<boolean> {
  let posto = false
  try {
    posto = (await $.ui.open({ id: PAINEL, title: TITULO, columns: LARGURA_PAINEL })).isPlaced
  } catch {
    // Refused: the band above the prompt keeps the quotas.
  }
  await update($, painel, () => (posto ? 'aberto' : 'esperando'))
  return posto
}

// Whether the pane is open and drawn now, as a surface attached, a terminal
// widened or a reload took the pane away; the person's close stands.
async function sincronizar($: EngineInterface): Promise<void> {
  let aberto: { isPlaced: boolean } | undefined
  try {
    aberto = (await $.ui.panes()).find((p) => p.id === PAINEL)
  } catch {
    return
  }
  await update($, painel, (atual) =>
    atual === 'fechado' ? atual : !aberto ? 'nenhum' : aberto.isPlaced ? 'aberto' : 'esperando',
  )
}

let iniciado = false

// Starts the readings once something can be seen and gives the person /cotas for
// the whole pane. A -p run (the mesa's Claude seats), or an SDK host before its
// app attaches, draws nowhere and does none of it.
function iniciar($: EngineInterface): void {
  if (iniciado) return
  iniciado = true
  void ler($).then(() => {
    void lerClaude($)
    void lerClaudeProprio($, false)
  })
  void lerGemini($, false)
  void (async () => {
    try {
      await $.command.register({
        name: 'cotas',
        description: 'Mostra as cotas do Codex, do Claude e do Gemini ao lado do chat',
      })
    } catch {
      // No commands here: the footer still shows the quotas.
    }
  })()
  $.clock.every(MINUTO, () => {
    void ler($)
    void sincronizar($)
  })
  $.clock.every(GEMINI_A_CADA, () => {
    void lerGemini($, false)
  })
  $.clock.every(CLAUDE_A_CADA, () => {
    void lerClaude($)
    void lerClaudeProprio($, false)
  })
}

// Whether a surface draws the session now: after a reload the desktop app is
// attached already, and the new copy may hear no session.attach.
async function visivel($: EngineInterface): Promise<boolean> {
  try {
    return (await $.session.surfaces()).length > 0
  } catch {
    return false
  }
}

let sondando = false

// Asks for every reading now: the mesa's probe of its accounts (a Codex home by
// read methods only, a Claude Code profile by `claude -p /usage`) when there is a
// mesa and MESA_CLI names it, else the session's own Claude login, and agy for
// Gemini; then reads again, and says so once all answered, as the rings may well
// look the same after. A CLI that is not installed is passed over in silence.
async function sondar($: EngineInterface): Promise<void> {
  if (sondando) return
  sondando = true
  let lidas = false
  await update($, lendo, () => true)
  try {
    const mesaCli = modoMesa ? await $.env.get('MESA_CLI') : undefined
    const mesa = mesaCli
      ? $.process.run(['node', mesaCli, 'workers'], { timeoutMs: 180_000 }).then(
          (r) => {
            if (r.exitCode !== 0) $.ui.toast('A mesa terminou com código ' + r.exitCode + ' ao ler as cotas das contas')
            return r.exitCode === 0
          },
          (err: unknown) => {
            $.ui.toast('Não deu para rodar a mesa: ' + String(err).slice(0, 160))
            return false
          },
        )
      : Promise.resolve(true)
    const [temMesa, temGemini, temClaude] = await Promise.all([mesa, lerGemini($, true), lerClaudeProprio($, true)])
    if (temGemini === false) $.ui.toast('Não deu para ler a cota do Gemini pelo agy')
    if (temClaude === false) $.ui.toast('Não deu para ler a cota do Claude pelo claude /usage')
    lidas = temMesa && temGemini !== false && temClaude !== false
  } finally {
    sondando = false
    await ler($)
    await update($, lendo, () => false)
  }
  if (lidas) $.ui.toast('Cotas relidas')
}

// The readings a drawing shows, or null before there is any.
async function quadro($: EngineInterface): Promise<Quadro | null> {
  const r = await read($, retrato)
  const g = await read($, gemini)
  const agora = await $.clock.now()
  const cotas = r?.cotas ?? []
  const grupos = gruposVisiveis(g, agora)
  if (cotas.length === 0 && grupos.length === 0) return null
  const horas = [...cotas.map((c) => c.lidoEm), g?.at ?? null].filter((t): t is number => t !== null)
  const atraso = horas.length ? agora - Math.min(...horas) : 0
  return {
    agora,
    cotas,
    grupos,
    velho: atraso > VELHO ? 'há ' + idade(atraso) : null,
    alerta: aviso(r?.mesmaConta ?? []),
    ocupado: await read($, lendo),
  }
}

// The rings of a drawing, Codex's homes first, then the Claude Code profiles (the
// registry gives them in that order), then the Gemini groups.
async function aneisDe($: EngineInterface, q: Quadro): Promise<Anel[]> {
  const juntas = (await read($, retrato))?.mesmaConta ?? []
  const lidoGemini = (await read($, gemini))?.at ?? null
  const velho = (t: number | null): string[] =>
    t !== null && q.agora - t > VELHO ? ['lido há ' + idade(q.agora - t)] : []
  const outras = (nome: string): string[] => juntas.find((g) => g.includes(nome))?.filter((n) => n !== nome) ?? []
  return [
    ...q.cotas.map((c) => ({
      nome: c.nome,
      titulo: c.nome + (c.planoTrocado ? ' · plano ' + c.plano : ''),
      h5: c.h5,
      semana: c.semana,
      tipo: c.tipo,
      compartilhada: outras(c.nome).length > 0,
      extras: [
        ...(outras(c.nome).length > 0 ? ['mesma conta que ' + emLista(outras(c.nome))] : []),
        ...(c.estado === 'livre' ? [] : [ROTULO[c.estado]]),
        ...velho(c.lidoEm),
      ],
    })),
    ...q.grupos.map((g) => ({
      nome: g.nome,
      titulo: g.nome,
      h5: g.h5,
      semana: g.semana,
      tipo: 'gemini' as const,
      compartilhada: false,
      extras: velho(lidoGemini),
    })),
  ]
}

// One line per home and group, under a header of the two windows: one column, or
// columns side by side with a rule between, as the place has room. Where not even
// one column fits across, every home goes on one line that wraps.
function desenhar($: EngineInterface, el: Tabela, q: Quadro, lugar: Lugar): JSX.Element {
  const { Box, Button, Text } = el
  const { agora, cotas, grupos, velho, alerta, ocupado } = q

  // ↻ where it can be pressed, and the oldest reading's age once it is stale;
  // "lendo…" while it reads.
  const topo = ocupado ? (
    <Text dimColor>lendo…</Text>
  ) : lugar.comBotao ? (
    <Box flexDirection="row" columnGap={1}>
      <Button key="ler" plain label="Reler as cotas" onPress={() => sondar($)}>
        ↻
      </Button>
      {velho ? <Text dimColor>{velho}</Text> : null}
    </Box>
  ) : velho ? (
    <Text dimColor>{velho}</Text>
  ) : null
  const larguraTopo = celulas(ocupado ? 'lendo…' : [lugar.comBotao ? '↻' : '', velho ?? ''].filter(Boolean).join(' '))

  // What is left of a window in figures, colored once 30% or less is left, so the
  // color is never the only sign.
  const numero = (j: CotaJanela | null, sufixo: string) => {
    if (!j) return <Text dimColor>–</Text>
    const cor = nivel(j)
    return cor ? (
      <Text color={cor} tabular>
        {livre(j) + sufixo}
      </Text>
    ) : (
      <Text tabular>{livre(j) + sufixo}</Text>
    )
  }

  // How long until a window frees up, beside its percent: faint, and red once 10%
  // or less of the window is left; nothing for a window with no reset to wait for.
  const aguarda = (j: CotaJanela | null) => {
    const t = restante(j, agora)
    if (!t) return null
    return nivel(j) === 'error' ? (
      <Text color="error" tabular>
        {t}
      </Text>
    ) : (
      <Text dimColor tabular>
        {t}
      </Text>
    )
  }

  // One window of a line: the percent right-aligned, its wait beside it.
  const janela = (j: CotaJanela | null, tempo: number) => (
    <Box flexDirection="row" columnGap={1}>
      <Box width={PCT} justifyContent="flex-end">
        {numero(j, '%')}
      </Box>
      <Box width={tempo}>{aguarda(j)}</Box>
    </Box>
  )

  // What to know about a home besides its numbers: a plan unlike its label, a
  // state other than free, and, where no waits are drawn, when a window with 10%
  // or less left frees up.
  const sufixos = (c: CotaPasta, comVolta: boolean) => {
    const t = comVolta ? volta(c.h5, c.semana, agora) : null
    return {
      plano: c.planoTrocado ? ' ' + c.plano : '',
      estado: c.estado === 'livre' ? '' : ' ' + ROTULO[c.estado],
      volta: t ? ' ↺ ' + t : '',
    }
  }

  const nomeConta = (c: CotaPasta, numeros: readonly (string | JSX.Element)[], comVolta: boolean) => {
    const x = sufixos(c, comVolta)
    return (
      <Text dimColor={c.estado !== 'livre'}>
        {c.nome}
        {numeros}
        {x.plano ? <Text color="warning">{x.plano}</Text> : null}
        {x.estado || null}
        {x.volta ? <Text dimColor>{x.volta}</Text> : null}
      </Text>
    )
  }

  const nomeGrupo = (gr: GeminiGrupo, numeros: readonly (string | JSX.Element)[], comVolta: boolean) => {
    const t = comVolta ? volta(gr.h5, gr.semana, agora) : null
    return (
      <Text>
        {gr.nome}
        {numeros}
        {t ? <Text dimColor>{' ↺ ' + t}</Text> : null}
      </Text>
    )
  }

  const linhaDeAviso = alerta ? <Text color="warning">{'⚠\uFE0E ' + alerta}</Text> : null

  const linhas: Linha[] = [
    ...cotas.map((c) => {
      const x = sufixos(c, false)
      return { titulo: c.nome + x.plano + x.estado, nome: nomeConta(c, [], false), h5: c.h5, semana: c.semana }
    }),
    ...grupos.map((gr) => ({ titulo: gr.nome, nome: nomeGrupo(gr, [], false), h5: gr.h5, semana: gr.semana })),
  ]
  const temRodape = alerta !== null || lugar.rodape !== null

  // The first split that fits across and down; beside the chat, one column taller
  // than the room still beats none, as a pane scrolls.
  const tentativas = linhas.map((_, i) => i + 1)
  if (lugar.umaColuna) tentativas.reverse()
  let colunas: Coluna[] | null = null
  let reserva: Coluna[] | null = null
  for (const porColuna of tentativas) {
    const cols = dividir(linhas, porColuna, larguraTopo)
    if (larguraDe(cols) > lugar.colunas) continue
    if (1 + porColuna + (temRodape ? 1 : 0) <= lugar.linhas) {
      colunas = cols
      break
    }
    if (lugar.umaColuna && cols.length === 1) reserva = cols
  }
  colunas ??= reserva

  if (colunas) {
    const altura = Math.max(...colunas.map((c) => c.linhas.length))
    const regua = (
      <Box flexDirection="column">
        {Array.from({ length: altura + 1 }, () => (
          <Text dimColor>│</Text>
        ))}
      </Box>
    )
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" columnGap={1}>
          {colunas.flatMap((col, k) => [
            ...(k > 0 ? [regua] : []),
            <Box flexDirection="column">
              <Box flexDirection="row" columnGap={1}>
                <Box width={col.nome}>{k === 0 ? topo : null}</Box>
                <Box width={BLOCO_5H}>
                  <Text dimColor>{TOPO_5H}</Text>
                </Box>
                <Box width={BLOCO_SEMANA}>
                  <Text dimColor>{TOPO_SEMANA}</Text>
                </Box>
              </Box>
              {col.linhas.map((l) => (
                <Box flexDirection="row" columnGap={1}>
                  <Box width={col.nome}>{l.nome}</Box>
                  {janela(l.h5, BLOCO_5H - PCT - 1)}
                  {janela(l.semana, BLOCO_SEMANA - PCT - 1)}
                </Box>
              ))}
            </Box>,
          ])}
        </Box>
        {temRodape ? (
          <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
            {linhaDeAviso}
            {lugar.rodape}
          </Box>
        ) : null}
      </Box>
    )
  }

  // What is left of each account's and group's two windows, "5h·week", for the one
  // line, under one header, a rule between each two kinds.
  const curtos = (h5: CotaJanela | null, semana: CotaJanela | null) => [' ', numero(h5, ''), '·', numero(semana, '')]
  const blocos = TIPOS.map((tipo) =>
    tipo === 'gemini'
      ? grupos.map((gr) => nomeGrupo(gr, curtos(gr.h5, gr.semana), true))
      : cotas.filter((c) => c.tipo === tipo).map((c) => nomeConta(c, curtos(c.h5, c.semana), true)),
  ).filter((b) => b.length > 0)
  return (
    <Box flexDirection="row" flexWrap="wrap" columnGap={2}>
      {topo}
      <Text dimColor>livre 5h·sem</Text>
      {blocos.flatMap((b, i) => (i > 0 ? [<Text dimColor>│</Text>, ...b] : b))}
      {linhaDeAviso}
      {lugar.rodape}
    </Box>
  )
}

export const register: Register = (on) => {
  on('session.start', async ($, e, next) => {
    const res = await next(e)
    await update($, lendo, () => false)
    if (e.surface !== null || e.isInteractive || (await visivel($))) iniciar($)
    return res
  })

  on('session.attach', async ($, e, next) => {
    const res = await next(e)
    iniciar($)
    await sincronizar($)
    return res
  })

  on('command.run', { command: 'cotas' }, async ($) => {
    iniciar($)
    const posto = await abrir($)
    return {
      text: posto
        ? 'Cotas ao lado do chat.'
        : 'As cotas abriram, mas nenhuma tela tem lugar para elas agora: ficam em cima do chat até ter.',
    }
  })

  // The person's close (or this plugin's) keeps the band away too, until /cotas;
  // an unload is a reload's, which the minute's sync settles.
  on('ui.close', async ($, e, next) => {
    const res = await next(e)
    if (e.id === PAINEL && e.origin.kind !== 'unload') await update($, painel, () => 'fechado')
    return res
  })

  // The terminal's prompt footer, at its right: each home's and group's name, a
  // shared login's amber dot after it, what is left of its 5-hour window as a ring
  // glyph (whole while untouched; gray, amber once 30% or less is left, red once
  // 10% or less) and, once used, the time until it frees up.
  // What the engine and other mods draw there (the footer's own modes) stays,
  // after them. The desktop draws this site as text alone, one cut line under one
  // tooltip, so there the rings are in the band above the prompt instead.
  on('ui.render', { component: 'SessionMode' }, async ($, e, next) => {
    if (e.surface === 'desktop') return next(e)
    const q = await quadro($)
    if (!q) return next(e)
    const aneis = await aneisDe($, q)
    const { Box, Text } = $.ui.resolve(e)
    const embaixo = await next(e)
    return (
      <Box flexDirection="row" columnGap={2}>
        {aneis.map((a) => {
          const cor = nivel(a.h5)
          const t = espera(a.h5, q.agora)
          return (
            <Text>
              <Text dimColor>{a.nome}</Text>
              {a.compartilhada ? <Text color="warning">•</Text> : null}
              {' '}
              {cor ? <Text color={cor}>{glifo(a.h5)}</Text> : <Text>{glifo(a.h5)}</Text>}
              {t ? ' ' : null}
              {t === null ? null : cor === 'error' ? <Text color="error">{t}</Text> : <Text dimColor>{t}</Text>}
            </Text>
          )
        })}
        {embaixo}
      </Box>
    )
  })

  // The band above the prompt. On the desktop, a ring per account and group, drawn
  // as an SVG: the outer arc what is left of its 5 hours and the inner one what is
  // left of its week (gray, amber once 30% or less is left, red once 10% or less),
  // its mark inside (X for Codex, C for Claude; with a mesa P for plus, 1 to 5 for b1
  // to b5, A for Claude A; G for Gemini),
  // a shared login as an amber dot on its corner, the time until it frees up beside
  // it, and on hover its own legend with both windows and whatever else holds; the
  // Codex homes, the Claude Code profiles and the Gemini groups with a rule between
  // each two kinds; after them ↻, which reads every account and group now, with the
  // oldest reading's age beside it once that is stale. Elsewhere, the whole table, only while the pane waits for
  // room; while it waits, a button that opens it follows, there and on the desktop.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const esperando = (await read($, painel)) === 'esperando'
    const el = $.ui.resolve(e)
    const comAneis = e.surface === 'desktop' && 'Svg' in el
    if (!comAneis && !esperando) return next(e)
    const q = await quadro($)
    if (!q) return next(e)
    const { Button } = el
    const lado = esperando ? (
      <Button
        key="lado"
        plain
        label="abrir ao lado"
        onPress={async () => {
          await abrir($)
        }}
      />
    ) : null
    if (e.surface === 'desktop' && 'Svg' in el) {
      const { Box, Svg, Text } = el
      const { agora, velho, ocupado } = q
      const item = (a: Anel) => {
        const dica = legenda(a.titulo, a.h5, a.semana, agora, a.extras)
        const t = espera(a.h5, agora)
        return (
          <Box flexDirection="row" alignItems="center" columnGap={1}>
            <Svg
              source={anel(a.h5, a.semana, marca(a.nome), dica, a.compartilhada)}
              alt={dica}
              width={LADO}
              height={LADO}
              isInteractive
            />
            {t === null ? null : nivel(a.h5) === 'error' ? (
              <Text color="error" tabular>
                {t}
              </Text>
            ) : (
              <Text dimColor tabular>
                {t}
              </Text>
            )}
          </Box>
        )
      }
      const aneis = await aneisDe($, q)
      const blocos = TIPOS.map((tipo) => aneis.filter((a) => a.tipo === tipo)).filter((b) => b.length > 0)
      // "lendo…" while it reads, so a press shows at once and cannot run twice.
      const ler = ocupado ? (
        <Text dimColor>lendo…</Text>
      ) : (
        <Box flexDirection="row" alignItems="center" columnGap={1}>
          <Button key="ler" plain label="Reler as cotas" onPress={() => sondar($)}>
            ↻
          </Button>
          {velho ? <Text dimColor>{velho}</Text> : null}
        </Box>
      )
      return (
        <Box flexDirection="row" flexWrap="wrap" alignItems="center" columnGap={2}>
          {blocos.flatMap((b, i) => (i > 0 ? [<Text dimColor>│</Text>, ...b.map(item)] : b.map(item)))}
          {ler}
          {lado}
        </Box>
      )
    }
    return desenhar($, el, q, {
      colunas: e.props.bodyColumns,
      linhas: e.props.maxRows,
      umaColuna: false,
      comBotao: true,
      rodape: lado,
    })
  })

  // The pane: one column beside the chat, the fewest rows above the prompt. The
  // desktop app's small form gets nothing to press, as clicks may not reach it.
  on('ui.render', { component: 'Pane', requestId: PAINEL }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Text } = el
    const q = await quadro($)
    if (!q) return <Text dimColor>lendo…</Text>
    return desenhar($, el, q, {
      colunas: e.props.bodyColumns,
      linhas: e.props.scroll.bodyRows,
      umaColuna: e.props.placement !== 'inline',
      comBotao: e.props.placement !== 'widget',
      rodape: null,
    })
  })
}
