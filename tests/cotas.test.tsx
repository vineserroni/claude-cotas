import { expect, mock, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'
import type { FsEntry } from 'claude-code'

import {
  anel,
  apelido,
  aviso,
  CINZA,
  espera,
  falta,
  glifo,
  gruposVisiveis,
  LADO,
  legenda,
  leituraDaSessao,
  leituraDoAgy,
  leituraDoClaude,
  lerRegistro,
  marca,
  montarRetrato,
  planoEsperado,
  resetDoClaude,
  restante,
  TINTA,
  volta,
} from '../hooks/cotas'
import type { EstadoMesa, Pasta, Worker } from '../hooks/cotas'

const NOW = Date.parse('2026-11-27T08:40:00Z')
const MINUTO = 60_000
const seg = (iso: string): number => Date.parse(iso) / 1000

// One token_count line of a rollout, as Codex 0.171 writes it.
const token = (iso: string, plan: string, h5: [number, string], semana: [number, string]): string =>
  JSON.stringify({
    timestamp: iso,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: null,
      rate_limits: {
        plan_type: plan,
        primary: { used_percent: h5[0], window_minutes: 300, resets_at: seg(h5[1]) },
        secondary: { used_percent: semana[0], window_minutes: 10080, resets_at: seg(semana[1]) },
      },
    },
  })

const worker = (id: string, label: string, codexHome: string, priority: number): Worker => ({
  id,
  label,
  tipo: 'codex',
  pasta: codexHome,
  priority,
  enabled: true,
})

// A worker's state file as the mesa writes it after `mesa workers`.
const probe = (tag: string, plan: string, h5: number, semana: number, at = '2026-11-27T08:13:34.699Z'): EstadoMesa => ({
  probe: {
    ok: true,
    at,
    planType: plan,
    accountTag: tag,
    primary: { usedPercent: h5, resetsAt: seg('2026-11-27T11:33:54Z') },
    secondary: { usedPercent: semana, resetsAt: seg('2026-12-03T02:26:03Z') },
  },
})

// What `agy -p /usage --output-format json` printed on 2026-11-27.
const AGY = JSON.stringify({
  conversation_id: '',
  status: 'SUCCESS',
  response:
    'Gemini Models\tWeekly Limit Remaining\t74%\t2026-12-03T08:43:02Z\n' +
    'Gemini Models\tFive Hour Limit Remaining\t70%\t2026-11-27T12:35:37Z\n' +
    'Claude and GPT models\tWeekly Limit Remaining\t100%\t1970-01-01T00:00:00Z\n' +
    'Claude and GPT models\tFive Hour Limit Remaining\t100%\t1970-01-01T00:00:00Z\n',
  duration_seconds: 0,
  num_turns: 0,
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.7424900531768799, reset_time: '2026-12-03T08:43:02Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 0.7032309770584106, reset_time: '2026-11-27T12:35:37Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-weekly', window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            { id: '3p-5h', window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
          ],
        },
      ],
    },
  },
})

test('a rollout tail gives its last reading, the cut first line skipped', () => {
  const tail = [
    'e":"cut mid-line"}',
    token('2026-11-27T08:15:04Z', 'team', [27, '2026-11-27T11:33:54Z'], [19, '2026-12-03T02:26:03Z']),
    '{"timestamp":"2026-11-27T08:20:00Z","type":"response_item","payload":{"type":"message"}}',
    token('2026-11-27T08:39:22Z', 'team', [54, '2026-11-27T11:33:54Z'], [23, '2026-12-03T02:26:03Z']),
    '',
  ].join('\n')
  const l = leituraDaSessao(tail)
  expect(l?.plano).toBe('team')
  expect(l?.h5?.used).toBe(54)
  expect(l?.h5?.resetsAt).toBe(Date.parse('2026-11-27T11:33:54Z'))
  expect(l?.semana?.used).toBe(23)
  expect(leituraDaSessao('{"timestamp":"x","payload":{"type":"token_count","rate_limits"')).toBe(null)
})

test('two homes on one login are flagged, and a Plus home on team is marked', () => {
  const pastas: Pasta[] = [
    { worker: worker('plus', 'ChatGPT Plus', 'D:\\.codex', 1), mesa: probe('aaa', 'team', 50, 23), sessao: null },
    {
      worker: worker('business', 'ChatGPT Business Acme', '%USERPROFILE%\\.codex-business', 2),
      mesa: probe('aaa', 'team', 50, 23),
      sessao: null,
    },
    {
      worker: worker('business2', 'ChatGPT Business Acme, assento 2', 'D:\\.codex-business-2', 3),
      mesa: probe('bbb', 'team', 74, 35),
      sessao: null,
    },
  ]
  const r = montarRetrato(pastas, NOW)
  expect(r.cotas.map((c) => c.nome)).toEqual(['plus', 'b1', 'b2'])
  expect(r.mesmaConta).toEqual([['plus', 'b1']])
  expect(aviso(r.mesmaConta)).toBe('plus e b1: mesma conta')
  expect(r.cotas.map((c) => c.planoTrocado)).toEqual([true, false, false])
})

test('homes on one login both show the freshest reading of the two', () => {
  const sessao = leituraDaSessao(
    token('2026-11-27T08:30:00Z', 'team', [54, '2026-11-27T11:33:54Z'], [24, '2026-12-03T02:26:03Z']),
  )
  const r = montarRetrato(
    [
      { worker: worker('plus', 'ChatGPT Plus', 'D:\\.codex', 1), mesa: probe('aaa', 'team', 50, 23), sessao },
      {
        worker: worker('business', 'ChatGPT Business Acme', 'C:\\b', 2),
        mesa: probe('aaa', 'team', 50, 23),
        sessao: null,
      },
      {
        worker: worker('business2', 'ChatGPT Business Acme, assento 2', 'C:\\b2', 3),
        mesa: probe('bbb', 'team', 74, 35),
        sessao: null,
      },
    ],
    NOW,
  )
  expect(r.mesmaConta).toEqual([['plus', 'b1']])
  expect(r.cotas.map((c) => c.h5?.used)).toEqual([54, 54, 74])
  expect(r.cotas.map((c) => c.semana?.used)).toEqual([24, 24, 35])
  expect(r.cotas.map((c) => c.fonte)).toEqual(['sessao', 'sessao', 'mesa'])
})

test('a newer session on another plan drops the old login tag, and a passed reset reads 0', () => {
  const sessao = leituraDaSessao(
    token('2026-11-27T08:30:00Z', 'plus', [12, '2026-11-27T08:00:00Z'], [61, '2026-12-02T10:29:55Z']),
  )
  const r = montarRetrato(
    [
      { worker: worker('plus', 'ChatGPT Plus', 'D:\\.codex', 1), mesa: probe('aaa', 'team', 50, 23), sessao },
      {
        worker: worker('business', 'ChatGPT Business Acme', 'C:\\b', 2),
        mesa: probe('aaa', 'team', 50, 23),
        sessao: null,
      },
    ],
    NOW,
  )
  expect(r.mesmaConta).toEqual([])
  expect(r.cotas[0]?.plano).toBe('plus')
  expect(r.cotas[0]?.planoTrocado).toBe(false)
  expect(r.cotas[0]?.fonte).toBe('sessao')
  expect(r.cotas[0]?.h5?.used).toBe(0)
  expect(r.cotas[0]?.semana?.used).toBe(61)
})

test('the registry: the Codex homes, then the Claude Code profiles, each by priority; a profile is Claude A, marked A', () => {
  const ws = lerRegistro(
    JSON.stringify({
      workers: [
        { id: 'claude-conta-a', kind: 'claude', label: 'Claude conta A (Pro)', configDir: '%USERPROFILE%\\.claude-b', priority: 1 },
        { id: 'plus', label: 'ChatGPT Plus', codexHome: 'D:\\.codex', priority: 1 },
        { id: 'business', label: 'ChatGPT Business Acme', codexHome: 'C:\\b', priority: 2 },
        { id: 'neon', kind: 'agy', label: 'Gemini no agy', priority: 1 },
        { id: 'claude-sem-pasta', kind: 'claude', label: 'sem configDir', priority: 2 },
      ],
    }),
  )
  expect(ws.map((w) => [w.id, w.tipo, w.pasta])).toEqual([
    ['plus', 'codex', 'D:\\.codex'],
    ['business', 'codex', 'C:\\b'],
    ['claude-conta-a', 'claude', '%USERPROFILE%\\.claude-b'],
  ])
  expect([apelido('claude-conta-a', 'claude'), apelido('claude-max', 'claude'), apelido('business')]).toEqual([
    'Claude A',
    'Claude max',
    'b1',
  ])
  expect(['Claude A', 'Claude max', 'Claude/GPT'].map(marca)).toEqual(['A', 'C', 'C'])
  expect([planoEsperado('Claude conta A (Pro)'), planoEsperado('Claude conta B (Max)')]).toEqual(['pro', 'max'])

  // The mesa's probe is a profile's only reading. On another plan than its label
  // promised it is marked, and a profile out of the queue for its login says so.
  const conta = ws[2]
  if (!conta) throw new Error('the profile was not read')
  const r = montarRetrato([{ worker: conta, mesa: probe('ddd', 'max', 18, 2, '2026-11-27T08:30:00.000Z'), sessao: null }], NOW)
  expect(r.cotas[0]).toMatchObject({
    id: 'claude-conta-a',
    tipo: 'claude',
    nome: 'Claude A',
    plano: 'max',
    planoTrocado: true,
    fonte: 'mesa',
    estado: 'livre',
  })
  expect([r.cotas[0]?.h5?.used, r.cotas[0]?.semana?.used]).toEqual([18, 2])
  const semLogin = { ...probe('ddd', 'pro', 18, 2), loginError: { message: 'OAuth token has expired' } }
  const fora = montarRetrato([{ worker: conta, mesa: semLogin, sessao: null }], NOW)
  expect([fora.cotas[0]?.estado, fora.cotas[0]?.planoTrocado]).toEqual(['login', false])
})

test("agy's usage answer gives each group's windows, from the JSON or the plain lines", () => {
  const l = leituraDoAgy(AGY, NOW)
  expect(l?.at).toBe(NOW)
  expect(l?.grupos.map((g) => g.nome)).toEqual(['Gemini', 'Claude/GPT'])
  expect(Math.round(l?.grupos[0]?.h5?.used ?? -1)).toBe(30)
  expect(Math.round(l?.grupos[0]?.semana?.used ?? -1)).toBe(26)
  expect(l?.grupos[0]?.h5?.resetsAt).toBe(Date.parse('2026-11-27T12:35:37Z'))
  expect(l?.grupos[1]?.h5).toEqual({ used: 0, resetsAt: null })

  const linhas = leituraDoAgy((JSON.parse(AGY) as { response: string }).response, NOW)
  expect(
    linhas?.grupos.map((g) => [g.nome, Math.round(g.h5?.used ?? -1), Math.round(g.semana?.used ?? -1)]),
  ).toEqual([
    ['Gemini', 30, 26],
    ['Claude/GPT', 0, 0],
  ])
  expect(leituraDoAgy('{"status":"ERROR","response":"Please sign in"}', NOW)).toBe(null)
  expect(leituraDoAgy('', NOW)).toBe(null)
})

test('only a used group beyond Gemini shows, and each window says how long until it frees up', () => {
  const l = leituraDoAgy(AGY, NOW)
  expect(gruposVisiveis(l, NOW).map((g) => g.nome)).toEqual(['Gemini'])
  const usado = {
    at: NOW,
    grupos: [
      ...(l?.grupos.slice(0, 1) ?? []),
      { nome: 'Claude/GPT', h5: { used: 12, resetsAt: NOW + 60 * MINUTO }, semana: null },
    ],
  }
  expect(gruposVisiveis(usado, NOW).map((g) => g.nome)).toEqual(['Gemini', 'Claude/GPT'])

  // Rounded up: the wait shown is never shorter than the real one.
  expect(falta(30_000)).toBe('1min')
  expect(falta(25 * MINUTO)).toBe('25min')
  expect(falta(74 * MINUTO)).toBe('1h14')
  expect(falta((23 * 60 + 59) * MINUTO + 30_000)).toBe('1d')
  expect(falta(3 * 24 * 60 * MINUTO)).toBe('3d')
  expect(falta((137 * 60 + 46) * MINUTO)).toBe('5d18h')
  expect(restante({ used: 34, resetsAt: NOW + 74 * MINUTO }, NOW)).toBe('1h14')
  expect(restante({ used: 0, resetsAt: null }, NOW)).toBe(null)
  expect(restante({ used: 12, resetsAt: NOW - MINUTO }, NOW)).toBe(null)
  expect(restante(null, NOW)).toBe(null)
  const cheia = { used: 95, resetsAt: NOW + 74 * MINUTO }
  expect(volta(cheia, { used: 40, resetsAt: NOW + 24 * 60 * MINUTO }, NOW)).toBe('1h14')
  expect(volta(cheia, { used: 92, resetsAt: NOW + 3 * 24 * 60 * MINUTO }, NOW)).toBe('3d')
  expect(volta({ used: 80, resetsAt: NOW + MINUTO }, null, NOW)).toBe(null)
})

// One arc of a drawn ring, `h` the 5-hour one or `w` the week's: its ink and the
// share of its circle it covers, or null where the ring draws the track alone.
const arcoDe = (svg: string, classe: 'h' | 'w'): { tinta: string; parte: number } | null => {
  const m = new RegExp(
    `<circle class="a ${classe}(?: s)?"[^>]*\\bstroke="([^"]+)"[^>]*stroke-dasharray="([\\d.]+) ([\\d.]+)"`,
  ).exec(svg)
  return m ? { tinta: m[1] ?? '', parte: Math.round((Number(m[2]) / Number(m[3])) * 100) } : null
}

test("a ring: the terminal's glyph, its wait, its mark, its legend and its drawing", () => {
  // What is left: full only untouched, empty only spent, anything between a
  // quarter short of either; a dash for a window never read.
  expect(
    [null, 0, 0.4, 1, 12, 37, 38, 62, 63, 77, 95, 99, 100].map((u) =>
      glifo(u === null ? null : { used: u, resetsAt: null }),
    ),
  ).toEqual(['–', '●', '●', '◕', '◕', '◕', '◑', '◑', '◔', '◔', '◔', '◔', '○'])

  // A wait only once the window is used.
  const em74 = NOW + 74 * MINUTO
  expect(espera({ used: 0, resetsAt: em74 }, NOW)).toBe(null)
  expect(espera({ used: 0.4, resetsAt: em74 }, NOW)).toBe(null)
  expect(espera({ used: 1, resetsAt: em74 }, NOW)).toBe('1h14')
  expect(espera(null, NOW)).toBe(null)

  // Each ring's mark: a seat by its digit, any other name by its first letter.
  expect(['plus', 'b1', 'b5', 'Gemini', 'Claude/GPT'].map(marca)).toEqual(['P', '1', '5', 'G', 'C'])

  // The legend, a fact a line: how much of each window is left and, once used,
  // when it frees up; what else holds after.
  const h5 = { used: 95, resetsAt: NOW + 174 * MINUTO }
  const semana = { used: 30, resetsAt: NOW + (137 * 60 + 46) * MINUTO }
  expect(legenda('b3', h5, semana, NOW, ['lido há 1 h'])).toBe(
    'b3\n5h: 5% livre · volta em 2h54\nsemana: 70% livre · volta em 5d18h\nlido há 1 h',
  )
  expect(legenda('b4', { used: 0, resetsAt: NOW + 174 * MINUTO }, semana, NOW)).toBe(
    'b4\n5h: 100% livre\nsemana: 70% livre · volta em 5d18h',
  )
  expect(legenda('b9', null, { used: 0, resetsAt: null }, NOW)).toBe('b9\n5h: sem leitura\nsemana: 100% livre')
  expect(legenda('b5', null, null, NOW, ['sem leitura', 'pausado'])).toBe('b5\nsem leitura\npausado')

  // The drawing: what is left of the 5 hours as the outer arc and of the week
  // within it, each as long as what is left, in its level's ink.
  const usada = (used: number) => ({ used, resetsAt: null })
  expect(arcoDe(anel(usada(50), usada(23), 'P', 'plus', false), 'h')).toEqual({ tinta: TINTA.base, parte: 50 })
  expect(arcoDe(anel(usada(77), usada(35), '2', 'b2', false), 'h')).toEqual({ tinta: TINTA.warning, parte: 23 })
  expect(arcoDe(anel(usada(95), usada(30), '3', 'b3', false), 'h')).toEqual({ tinta: TINTA.error, parte: 5 })
  expect(arcoDe(anel(usada(10), usada(92), '1', 'b1', false), 'w')).toEqual({ tinta: TINTA.error, parte: 8 })
  // An idle 5-hour window, as after a night: a whole circle, and the week shows
  // what it has left.
  const ocioso = anel(usada(0), usada(38), '4', 'b4', false)
  expect(arcoDe(ocioso, 'h')).toEqual({ tinta: TINTA.base, parte: 100 })
  expect(arcoDe(ocioso, 'w')).toEqual({ tinta: TINTA.base, parte: 62 })
  // A spent window: no arc, its faint track red.
  const gasto = anel(usada(100), usada(99.6), '2', 'b2', false)
  expect(arcoDe(gasto, 'h')).toBe(null)
  expect(arcoDe(gasto, 'w')).toBe(null)
  expect(/<circle class="t h" [^>]*stroke="#dc2626" stroke-opacity=".35"\/>/.test(gasto)).toBe(true)
  // A window never read: no arc, a dotted gray track, unlike any read one's.
  const nunca = anel(null, null, '5', 'b5', false)
  expect(arcoDe(nunca, 'h')).toBe(null)
  expect(arcoDe(nunca, 'w')).toBe(null)
  expect(/<circle class="t h s"[^>]*stroke-dasharray=/.test(nunca)).toBe(true)
  expect(/<circle class="t [hw][^"]*"[^>]*stroke-dasharray=/.test(ocioso + gasto)).toBe(false)
  // Both tracks, the week's within the 5-hour one with a gap between.
  const trilho = (svg: string, classe: string) => {
    const m = new RegExp(`<circle class="t ${classe} s"[^>]*\\br="([\\d.]+)"[^>]*stroke-width="([\\d.]+)"`).exec(svg)
    return { raio: Number(m?.[1]), largura: Number(m?.[2]) }
  }
  const fora = trilho(nunca, 'h')
  const dentro = trilho(nunca, 'w')
  expect(dentro.raio + dentro.largura / 2 < fora.raio - fora.largura / 2).toBe(true)

  // The mark inside, the legend as the tooltip, escaped; the amber dot and the
  // cut around it only for a shared login.
  const junto = anel(usada(50), usada(23), 'P', 'plus <x> & "y"\n5h: 50%', true)
  expect(junto.startsWith(`<svg xmlns="http://www.w3.org/2000/svg" width="${LADO}" height="${LADO}"`)).toBe(true)
  expect(/>P<\/text><\/g><\/svg>$/.test(junto)).toBe(true)
  expect(junto).toContain('<title>plus &lt;x&gt; &amp; &quot;y&quot;\n5h: 50%</title>')
  expect(junto).toContain('mask="url(#corte)"')
  expect(junto).toContain(`fill="${TINTA.warning}"`)
  const so = anel(usada(50), usada(23), '1', 'b1', false)
  expect(so.includes('mask')).toBe(false)
  expect(so.includes(TINTA.warning)).toBe(false)
  // The gray, of a window with more than 30% left and of the mark, follows the
  // app's theme where the style applies; #808080 stays where it does not. An
  // amber or red window keeps its ink.
  expect(so).toContain(`.s{stroke:${CINZA.claro}}.m{fill:${CINZA.claro}}`)
  expect(so).toContain(`@media (prefers-color-scheme:dark){.s{stroke:${CINZA.escuro}}.m{fill:${CINZA.escuro}}}`)
  expect(/<text class="m"[^>]*fill="#808080"/.test(so)).toBe(true)
  expect(['t h s', 't w s', 'a h s', 'a w s'].every((c) => so.includes(`<circle class="${c}"`))).toBe(true)
  expect(/class="[at] h s"/.test(anel(usada(77), usada(23), '2', 'b2', false))).toBe(false)
  expect(/class="[at] w s"/.test(anel(usada(10), usada(95), '3', 'b3', false))).toBe(false)
  // Nothing the frame's scrub strips, and within the element's size.
  for (const s of [junto, so, gasto, nunca]) {
    expect(/<script|\son\w+=|href=|dominant-baseline|foreignObject/i.test(s)).toBe(false)
    expect(s.length < 131072).toBe(true)
  }
})

// ---- the band, drawn from files the test lays out ----

const USERPROFILE = 'C:\\Users\\t'
const LOCALAPPDATA = USERPROFILE + '\\AppData\\Local'
const CACHE = LOCALAPPDATA + '\\cotas\\gemini.json'
const MESA = 'C:\\mesa\\cli\\mesa.mjs'
const AGY_USO = ['agy', '-p', '/usage', '--output-format', 'json']

const FILES: Record<string, string> = {
  [USERPROFILE + '\\.mesa\\workers.json']: JSON.stringify({
    workers: [
      { id: 'plus', label: 'ChatGPT Plus', codexHome: 'D:\\.codex', priority: 1 },
      { id: 'business', label: 'ChatGPT Business Acme', codexHome: '%USERPROFILE%\\.codex-business', priority: 2 },
      { id: 'business2', label: 'ChatGPT Business Acme, assento 2', codexHome: 'D:\\.codex-business-2', priority: 3 },
      { id: 'business3', label: 'ChatGPT Business Acme, assento 3', codexHome: 'D:\\.codex-business-3', priority: 4 },
    ],
  }),
  [USERPROFILE + '\\.mesa\\state\\workers\\plus.json']: JSON.stringify(probe('aaa', 'team', 50, 23)),
  [USERPROFILE + '\\.mesa\\state\\workers\\business.json']: JSON.stringify(probe('aaa', 'team', 50, 23)),
  [USERPROFILE + '\\.mesa\\state\\workers\\business2.json']: JSON.stringify(probe('bbb', 'team', 74, 35)),
  [USERPROFILE + '\\.mesa\\state\\workers\\business3.json']: JSON.stringify(
    probe('ccc', 'team', 95, 30, '2026-11-27T07:40:00.000Z'),
  ),
  'D:\\.codex-business-2\\sessions\\2026\\11\\27\\rollout-2026-11-27T05-13-55-x.jsonl':
    token('2026-11-27T08:37:04Z', 'team', [77, '2026-11-27T11:33:48Z'], [35, '2026-12-03T08:38:35Z']) + '\n',
}

// A Claude Code profile: its state file, and the mesa reading the profiles alone.
const ESTADO_CLAUDE = USERPROFILE + '\\.mesa\\state\\workers\\claude-conta-a.json'
const MESA_CLAUDE = ['node', MESA, 'workers', '--tipo', 'claude']

// The registry above with a Claude Code profile ahead of the Codex homes in the
// file and by priority, as the mesa's example has it.
const COM_CLAUDE = JSON.stringify({
  workers: [
    { id: 'claude-conta-a', kind: 'claude', label: 'Claude conta A (Pro)', configDir: '%USERPROFILE%\\.claude-b', priority: 1 },
    ...(JSON.parse(FILES[USERPROFILE + '\\.mesa\\workers.json'] ?? '{"workers":[]}') as { workers: object[] }).workers,
  ],
})

// The profile's state file as the mesa writes it after a probe at `at`: the 5 hours
// free up 1h40 after NOW, the week 2d5h after.
const estadoClaude = (at: number, h5: number, semana: number): string =>
  JSON.stringify({
    probe: {
      ok: true,
      at: new Date(at).toISOString(),
      loggedIn: true,
      accountType: 'claude',
      planType: 'pro',
      accountTag: 'eee',
      primary: { usedPercent: h5, windowDurationMins: 300, resetsAt: (NOW + 100 * MINUTO) / 1000 },
      secondary: { usedPercent: semana, windowDurationMins: 10080, resetsAt: (NOW + 53 * 60 * MINUTO) / 1000 },
    },
    lastProbe: { at: new Date(at).toISOString(), ok: true },
  })

// Every folder above each file, with its entries, as $.fs.list answers them.
function pastasDe(files: Record<string, string>): Map<string, FsEntry[]> {
  const dirs = new Map<string, Map<string, FsEntry>>()
  for (const [caminho, texto] of Object.entries(files)) {
    const partes = caminho.split('\\')
    for (let i = 1; i < partes.length; i++) {
      const dir = partes.slice(0, i).join('\\')
      const name = partes[i] ?? ''
      const isFile = i === partes.length - 1
      const entries = dirs.get(dir) ?? new Map<string, FsEntry>()
      entries.set(name, {
        name,
        kind: isFile ? 'file' : 'dir',
        size: isFile ? new TextEncoder().encode(texto).length : 0,
        mtimeMs: isFile ? NOW - 180_000 : 0,
        isLink: false,
      })
      dirs.set(dir, entries)
    }
  }
  return new Map([...dirs].map(([d, m]) => [d, [...m.values()]]))
}

type No = { type?: string; props?: Record<string, unknown>; children?: unknown[] }

// Every element of a drawn tree, depth first.
const nos = (n: unknown): No[] =>
  Array.isArray(n)
    ? n.flatMap(nos)
    : typeof n === 'object' && n !== null
      ? [n as No, ...((n as No).children ?? []).flatMap(nos)]
      : []

// What an element shows, its nested texts joined.
function texto(node: unknown): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(texto).join('')
  if (typeof node !== 'object' || node === null) return ''
  return ((node as No).children ?? []).map(texto).join('')
}

const textos = (tree: unknown): string[] =>
  nos(tree)
    .filter((n) => n.type === 'Text')
    .map(texto)

// The texts of the drawn line that starts with a name, in order.
const linhaDe = (tudo: No[], nome: string): string[] | undefined =>
  tudo
    .filter((n) => n.type === 'Box' && n.props?.flexDirection === 'row')
    .map(textos)
    .find((t) => t[0] === nome)

const band = (bodyColumns: number, maxRows = 8) =>
  ({
    plugin: 'cotas',
    component: 'AbovePrompt',
    props: {
      hasSurvey: false,
      isCollapsed: false,
      isWorking: false,
      maxRows,
      bodyColumns,
      scroll: { offset: 0, bodyRows: maxRows - 1 },
      view: {},
    },
  }) as const

const rodape = (modes: readonly string[] = []) =>
  ({ plugin: 'cotas', component: 'SessionMode', props: { modes } }) as const

const painel = (placement: 'widget' | 'dock' | 'inline', bodyColumns: number, bodyRows = 30) =>
  ({
    plugin: 'cotas',
    component: 'Pane',
    requestId: 'cotas',
    props: { title: 'Cotas', isFocused: false, bodyColumns, placement, scroll: { offset: 0, bodyRows }, view: {} },
  }) as const

// Whether a surface has room for the pane, whether it is open, what a mesa run
// waits for before it answers (nothing, unless a test holds it), and the state
// file the mesa writes when it reads the Claude Code profiles.
type Mundo = { temLugar: boolean; aberto: boolean; segurar?: Promise<void>; sondaClaude?: () => string }

// The engine beneath the plugin: the files above (plus any given), agy's answer,
// writes kept, the pane drawn where the world has room, no surface drawing until
// the test says.
function montar(on: Parameters<TestBody>[1], extra: Record<string, string> = {}, mundo: Mundo = { temLugar: true, aberto: false }) {
  const files: Record<string, string> = { ...FILES, ...extra }
  const dirs = pastasDe(FILES)
  const runs: (readonly string[])[] = []
  const reads: string[] = []
  const opens: { id: string; placement?: string }[] = []
  on('ui.open', (_, e) => {
    opens.push({ id: e.id, placement: e.placement })
    mundo.aberto = true
    return { value: mundo.temLugar ? { isPlaced: true as const } : { isPlaced: false as const, reason: 'below 144 columns' } }
  })
  on('ui.panes', () => ({
    value: mundo.aberto ? [{ id: 'cotas', title: 'Cotas', isShown: true, isFocused: false, isPlaced: mundo.temLugar }] : [],
  }))
  on('ui.close', () => {
    mundo.aberto = false
    return { value: undefined }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('fs.read', (_, e) => {
    reads.push(e.path)
    const all = files[e.path] ?? ''
    const start = e.offset ?? 0
    return { value: all.slice(start, e.length === undefined ? undefined : start + e.length) }
  })
  on('fs.list', (_, e) => ({ value: dirs.get(e.path) ?? [] }))
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  on('process.run', async (_, e) => {
    runs.push(e.argv)
    if (e.argv[0] === 'node') await mundo.segurar
    if (e.argv.includes('--tipo') && mundo.sondaClaude) files[ESTADO_CLAUDE] = mundo.sondaClaude()
    const stdout = e.argv[0] === 'agy' ? AGY : ''
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('session.surfaces', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.attach', (_, e) => ({ clientId: e.clientId }))
  const toasts: string[] = []
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })
  return { files, runs, reads, opens, toasts }
}

test('a -p run reads nothing, runs nothing and opens nothing until a surface attaches', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const { runs, reads, opens } = montar(on)

  await $.session.start({ cwd: 'C:\\', surface: null, isInteractive: false })
  await clock.settle()
  expect(runs).toEqual([])
  expect(reads).toEqual([])
  expect(opens).toEqual([])
  // Nothing read: no rings above the prompt, and the footer the engine's own.
  const faixa = await $.ui.mount({ ...band(140), surface: 'desktop' })
  expect(nos(await faixa.drawn()).some((n) => n.type === 'Svg')).toBe(false)
  await faixa.unmount()
  const vazio = await $.ui.mount({ ...rodape(['focus']), surface: 'terminal' })
  expect(nos(await vazio.drawn()).some((n) => n.type === 'Text' && /[○◔◑◕●]/.test(texto(n)))).toBe(false)
  expect(await vazio.keepsBeneath()).toBe(true)
  await vazio.unmount()

  // Attached, it reads, and still opens nothing: the pane is the person's to ask for.
  await $.session.attach({ surface: 'desktop', clientId: 'desktop:default' })
  await clock.settle()
  expect(runs).toEqual([AGY_USO])
  expect(reads).toContain(USERPROFILE + '\\.mesa\\workers.json')
  expect(opens).toEqual([])
})

test('the band on the desktop: a ring per home and group, its wait beside it, its own legend on hover, then ↻', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const mundo: Mundo = { temLugar: true, aberto: false }
  const { opens, runs, toasts } = montar(on, {}, mundo)

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(opens).toEqual([])

  // An interactive SVG ring per home, then Gemini's after a rule. The four homes
  // free up at 11:33, 2h54 off at 08:40, each wait beside its ring, red for b3's;
  // last, the age of the oldest reading, b3's probe from 07:40.
  const faixa = await $.ui.mount({ ...band(140), surface: 'desktop' })
  const arvore = await faixa.drawn()
  const tudo = nos(arvore)
  const aneis = tudo.filter((n) => n.type === 'Svg')
  expect(aneis.length).toBe(5)
  expect(aneis.every((n) => n.props?.isInteractive === true && n.props?.width === LADO && n.props?.height === LADO)).toBe(
    true,
  )
  expect(textos(arvore)).toEqual(['2h54', '2h54', '2h54', '2h54', '│', '3h56', 'há 1 h'])
  expect(tudo.filter((n) => n.type === 'Text' && n.props?.color === 'error').map(texto)).toEqual(['2h54'])
  // Each ring's own legend, its alt too. plus and b1 share a login, so the
  // freshest of their readings, each naming the other; plus's label promised
  // Plus; b2's rollout is newer than its probe; b3's probe, from 07:40, is an
  // hour old.
  const legendas = aneis.map((n) => String(n.props?.alt))
  expect(legendas).toEqual([
    'plus · plano team\n5h: 50% livre · volta em 2h54\nsemana: 77% livre · volta em 5d18h\nmesma conta que b1',
    'b1\n5h: 50% livre · volta em 2h54\nsemana: 77% livre · volta em 5d18h\nmesma conta que plus',
    'b2\n5h: 23% livre · volta em 2h54\nsemana: 65% livre · volta em 6d',
    'b3\n5h: 5% livre · volta em 2h54\nsemana: 70% livre · volta em 5d18h\nlido há 1 h',
    'Gemini\n5h: 70% livre · volta em 3h56\nsemana: 74% livre · volta em 6d1h',
  ])
  // Inside each ring: its mark, its legend as the tooltip, the 5-hour arc in its
  // level's ink and the week's within it, each as long as what is left, the amber
  // dot and cut of a shared login.
  const fontes = aneis.map((n) => String(n.props?.source))
  expect(fontes.map((s) => />([^<>]+)<\/text>/.exec(s)?.[1])).toEqual(['P', '1', '2', '3', 'G'])
  expect(fontes.map((s, i) => s.includes('<title>' + legendas[i] + '</title>'))).toEqual([true, true, true, true, true])
  expect(fontes.map((s) => arcoDe(s, 'h')?.tinta)).toEqual([
    TINTA.base,
    TINTA.base,
    TINTA.warning,
    TINTA.error,
    TINTA.base,
  ])
  expect(fontes.map((s) => arcoDe(s, 'h')?.parte)).toEqual([50, 50, 23, 5, 70])
  expect(fontes.map((s) => arcoDe(s, 'w')?.parte)).toEqual([77, 77, 65, 70, 74])
  expect(fontes.map((s) => s.includes('mask="url(#corte)"'))).toEqual([true, true, false, false, false])
  // After the rings ↻, named for what it does; nothing opens the pane while it
  // is not waiting for room.
  const ler = await faixa.find({ key: 'ler' })
  expect(ler?.type).toBe('Button')
  expect(ler?.props?.label).toBe('Reler as cotas')
  expect(texto(ler)).toBe('↻')
  expect(await faixa.find({ key: 'lado' })).toBe(undefined)

  // A press asks the mesa to probe every home and agy for Gemini, both now: the
  // band says "lendo…" in ↻'s place until the mesa answers, then shows ↻ again,
  // and a toast says the quotas were read, as the rings may look the same.
  let soltar!: () => void
  mundo.segurar = new Promise<void>((r) => {
    soltar = () => r()
  })
  const antes = runs.length
  const apertado = faixa.press({ key: 'ler' })
  let lendo: unknown = null
  for (let i = 0; i < 50 && !textos(lendo).includes('lendo…'); i++) lendo = await faixa.drawn()
  expect(textos(lendo)).toContain('lendo…')
  expect(nos(lendo).some((n) => n.type === 'Button')).toBe(false)
  expect(toasts).toEqual([])
  soltar()
  await apertado
  expect(runs.slice(antes)).toEqual([['node', MESA, 'workers'], AGY_USO])
  expect(toasts).toEqual(['Cotas relidas'])
  const relida = await faixa.drawn()
  expect(nos(relida).filter((n) => n.type === 'Svg').length).toBe(5)
  expect(textos(relida)).not.toContain('lendo…')
  expect((await faixa.find({ key: 'ler' }))?.type).toBe('Button')
  await faixa.unmount()

  // The desktop's footer, which draws text alone, is the engine's own again.
  const app = await $.ui.mount({ ...rodape(['focus']), surface: 'desktop' })
  expect(nos(await app.drawn()).some((n) => n.type === 'Text' && /[○◔◑◕●]/.test(texto(n)))).toBe(false)
  expect(await app.keepsBeneath()).toBe(true)
  await app.unmount()

  // The terminal: above the prompt nothing while the pane is shut; in the
  // footer each name, a shared login's amber dot right after it, the glyph of
  // what is left, the wait.
  const acima = await $.ui.mount({ ...band(140), surface: 'terminal' })
  expect(textos(await acima.drawn())).toEqual([])
  await acima.unmount()
  const term = await $.ui.mount({ ...rodape(), surface: 'terminal' })
  const desenho = await term.drawn()
  const linhas = nos(desenho)
  const ditos = textos(desenho)
  for (const s of ['plus• ◑ 2h54', 'b1• ◑ 2h54', 'b2 ◔ 2h54', 'b3 ◔ 2h54', 'Gemini ◕ 3h56']) expect(ditos).toContain(s)
  const cores = (cor: string) => linhas.filter((n) => n.type === 'Text' && n.props?.color === cor).map(texto)
  expect(cores('warning')).toEqual(['•', '•', '◔'])
  expect(cores('error')).toEqual(['◔', '2h54'])
  expect(await term.keepsBeneath()).toBe(true)
  await term.unmount()
})

test('a reading another session left in the last four minutes is used, and agy is not run', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const { runs } = montar(on, {
    [CACHE]: JSON.stringify({
      at: NOW - 2 * MINUTO,
      grupos: [
        {
          nome: 'Gemini',
          h5: { used: 81, resetsAt: NOW + 90 * MINUTO },
          semana: { used: 40, resetsAt: NOW + 3 * 24 * 60 * MINUTO },
        },
      ],
    }),
  })

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(runs).toEqual([])
  const ui = await $.ui.mount({ ...painel('widget', 40), surface: 'desktop' })
  const t = textos(await ui.drawn())
  expect(t).toContain('19%')
  expect(t).toContain('60%')
  await ui.unmount()
})

// The rules drawn between columns, in a tree's elements.
const regras = (tudo: No[]): number => tudo.filter((n) => n.type === 'Text' && texto(n) === '│').length

// What one home on a line shows, what is left of its two windows "5h·week".
const UMA_LINHA = ['livre 5h·sem', 'plus 50·77 team', 'b1 50·77', 'b2 23·65', 'b3 5·70 ↺ 2h54', 'Gemini 70·74']

test('the pane, a line per home with each wait beside its percent; above the prompt the rings and ↻', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const { files, runs, opens } = montar(on)

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(runs).toEqual([AGY_USO])
  expect(Object.keys(JSON.parse(files[CACHE] ?? '{}') as object)).toEqual(['at', 'grupos'])
  expect(opens).toEqual([])

  for (const surface of ['terminal', 'desktop'] as const) {
    // Above the prompt with the pane shut: nothing on the terminal, the rings
    // and ↻ on the desktop.
    const faixa = await $.ui.mount({ ...band(140), surface })
    const acima = nos(await faixa.drawn())
    expect(acima.filter((n) => n.type === 'Svg').length).toBe(surface === 'desktop' ? 5 : 0)
    expect(linhaDe(acima, 'b3')).toBe(undefined)
    if (surface === 'terminal') expect(textos(acima)).toEqual([])
    await faixa.unmount()

    // The desktop app's small form: one column, nothing to press.
    const ui = await $.ui.mount({ ...painel('widget', 40), surface })
    const arvore = await ui.drawn()
    const tudo = nos(arvore)
    const t = textos(arvore)
    for (const s of ['5h livre', 'semana livre', 'plus team', 'b1', 'Gemini']) expect(t).toContain(s)
    // What is left of each window. plus and b1 share a login, so the freshest of
    // their readings; b2's rollout is newer than its probe. 08:40 now: 11:33:54
    // is 2h54 off, Dec 3 02:26 5d18h.
    expect(linhaDe(tudo, 'b1')).toEqual(['b1', '50%', '2h54', '77%', '5d18h'])
    expect(linhaDe(tudo, 'b2')).toEqual(['b2', '23%', '2h54', '65%', '6d'])
    expect(linhaDe(tudo, 'b3')).toEqual(['b3', '5%', '2h54', '70%', '5d18h'])
    expect(linhaDe(tudo, 'Gemini')).toEqual(['Gemini', '70%', '3h56', '74%', '6d1h'])
    // Red is the nearly spent window's percent and wait, never the only sign.
    expect(tudo.filter((n) => n.type === 'Text' && n.props?.color === 'error').map(texto)).toEqual(['5%', '2h54'])
    expect(regras(tudo)).toBe(0)
    expect(t).toContain('⚠\uFE0E plus e b1: mesma conta')
    // The oldest reading, b3's probe at 07:40, is an hour old.
    expect(t).toContain('há 1 h')
    expect(t.some((s) => s.includes('↺'))).toBe(false)
    expect(t.some((s) => s.includes('Claude/GPT'))).toBe(false)
    expect(await ui.find({ key: 'ler' })).toBe(undefined)
    await ui.unmount()

    // Expanded beside the chat: the same column, and ↻.
    const aberto = await $.ui.mount({ ...painel('dock', 60), surface })
    const doLado = nos(await aberto.drawn())
    expect(regras(doLado)).toBe(0)
    expect(linhaDe(doLado, 'b3')).toEqual(['b3', '5%', '2h54', '70%', '5d18h'])
    expect((await aberto.find({ key: 'ler' }))?.type).toBe('Button')
    await aberto.unmount()

    // A small form too short for the column: columns side by side that fit it.
    const baixo = await $.ui.mount({ ...painel('widget', 140, 4), surface })
    expect(regras(nos(await baixo.drawn()))).toBe(2 * 3)
    await baixo.unmount()

    // Too narrow for a column: every home on one line that wraps.
    const estreito = await $.ui.mount({ ...painel('widget', 24), surface })
    const linha = textos(await estreito.drawn())
    for (const s of UMA_LINHA) expect(linha).toContain(s)
    expect(linha).toContain('⚠\uFE0E plus e b1: mesma conta')
    await estreito.unmount()
  }

  const ui = await $.ui.mount({ ...painel('dock', 60), surface: 'desktop' })
  await ui.press({ key: 'ler' })
  expect(runs).toContainEqual(['node', MESA, 'workers'])
  expect(runs.filter((a) => a[0] === 'agy').length).toBe(2)
  await ui.unmount()
})

test('/cotas with no room for the pane shows the quotas in the band, with a button to it', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const mundo: Mundo = { temLugar: false, aberto: false }
  const { opens } = montar(on, {}, mundo)

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(opens).toEqual([])
  const vazia = await $.ui.mount({ ...band(140), surface: 'terminal' })
  expect(textos(await vazia.drawn())).toEqual([])
  await vazia.unmount()

  const pedido = (await $.command.run({ command: 'cotas', args: '', origin: { kind: 'human' } } as never)) as {
    text?: string
  }
  expect(pedido.text).toBe('As cotas abriram, mas nenhuma tela tem lugar para elas agora: ficam em cima do chat até ter.')
  expect(opens).toEqual([{ id: 'cotas', placement: undefined }])

  // The terminal's band holds the table. Wide: five lines in three columns of
  // two, under a header each.
  const ui = await $.ui.mount({ ...band(140), surface: 'terminal' })
  const tudo = nos(await ui.drawn())
  expect(linhaDe(tudo, 'b3')).toEqual(['b3', '5%', '2h54', '70%', '5d18h'])
  expect(regras(tudo)).toBe(2 * 3)
  expect(textos(tudo)).toContain('⚠\uFE0E plus e b1: mesma conta')
  expect((await ui.find({ key: 'ler' }))?.type).toBe('Button')
  expect((await ui.find({ key: 'lado' }))?.type).toBe('Button')
  await ui.unmount()

  // About 70 cells: two columns, of three lines and two.
  const meia = await $.ui.mount({ ...band(68), surface: 'terminal' })
  const doMeio = nos(await meia.drawn())
  expect(regras(doMeio)).toBe(1 * 4)
  expect(linhaDe(doMeio, 'Gemini')).toEqual(['Gemini', '70%', '3h56', '74%', '6d1h'])
  await meia.unmount()

  // Too narrow for a column, or too short for one: one line that wraps.
  for (const [largura, linhas] of [
    [30, 8],
    [140, 3],
  ] as const) {
    const estreita = await $.ui.mount({ ...band(largura, linhas), surface: 'terminal' })
    const linha = textos(await estreita.drawn())
    for (const s of UMA_LINHA) expect(linha).toContain(s)
    expect((await estreita.find({ key: 'lado' }))?.type).toBe('Button')
    await estreita.unmount()
  }

  // The desktop's band keeps its rings and ↻, and the button follows them.
  const app = await $.ui.mount({ ...band(64), surface: 'desktop' })
  const doApp = nos(await app.drawn())
  expect(doApp.filter((n) => n.type === 'Svg').length).toBe(5)
  expect(linhaDe(doApp, 'b3')).toBe(undefined)
  expect((await app.find({ key: 'ler' }))?.type).toBe('Button')
  expect((await app.find({ key: 'lado' }))?.type).toBe('Button')

  // The press is the person's, so the pane is drawn: the terminal's band
  // empties, and the desktop's keeps its rings and ↻.
  const faixa = await $.ui.mount({ ...band(140), surface: 'terminal' })
  mundo.temLugar = true
  await app.press({ key: 'lado' })
  expect(opens.length).toBe(2)
  expect(textos(await faixa.drawn())).toEqual([])
  const depois = nos(await app.drawn())
  expect(depois.filter((n) => n.type === 'Svg').length).toBe(5)
  expect(await app.find({ key: 'lado' })).toBe(undefined)
  expect((await app.find({ key: 'ler' }))?.type).toBe('Button')
  await app.unmount()

  // A pane gone with no close of the person's (a reload): within a minute the
  // record says so, and the band stays empty, the footer showing the quotas.
  mundo.aberto = false
  await clock.advance(MINUTO)
  expect(textos(await faixa.drawn())).toEqual([])
  expect(opens.length).toBe(2)

  // /cotas brings the pane back.
  const r = (await $.command.run({ command: 'cotas', args: '', origin: { kind: 'human' } } as never)) as { text?: string }
  expect(r.text).toBe('Cotas ao lado do chat.')
  expect(opens.length).toBe(3)
  expect(textos(await faixa.drawn())).toEqual([])
  await faixa.unmount()
})

const mesasDe = (runs: readonly (readonly string[])[]) => runs.filter((a) => a[0] === 'node')

test('a Claude Code profile: the mesa reads it once its reading is four minutes old, and its ring sits between Codex and Gemini', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  // The mesa answers with a reading made at that moment, 40% of the 5 hours used.
  const mundo: Mundo = { temLugar: true, aberto: false, sondaClaude: () => estadoClaude(clock.now(), 40, 5) }
  const { runs } = montar(
    on,
    { [USERPROFILE + '\\.mesa\\workers.json']: COM_CLAUDE, [ESTADO_CLAUDE]: estadoClaude(NOW - 10 * MINUTO, 30, 5) },
    mundo,
  )

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  // Its reading was ten minutes old: the mesa read the Claude profiles alone.
  expect(mesasDe(runs)).toEqual([MESA_CLAUDE])

  // Its ring after the Codex homes and before Gemini, a rule each side; its mark
  // A; its wait beside it; its legend with what the mesa just read.
  const faixa = await $.ui.mount({ ...band(140), surface: 'desktop' })
  const arvore = await faixa.drawn()
  const aneis = nos(arvore).filter((n) => n.type === 'Svg')
  expect(aneis.map((n) => />([^<>]+)<\/text>/.exec(String(n.props?.source))?.[1])).toEqual(['P', '1', '2', '3', 'A', 'G'])
  expect(textos(arvore)).toEqual(['2h54', '2h54', '2h54', '2h54', '│', '1h40', '│', '3h56', 'há 1 h'])
  expect(String(aneis[4]?.props?.alt)).toBe('Claude A\n5h: 60% livre · volta em 1h40\nsemana: 95% livre · volta em 2d5h')
  expect(arcoDe(String(aneis[4]?.props?.source), 'h')).toEqual({ tinta: TINTA.base, parte: 60 })
  await faixa.unmount()

  // Its line in the pane, after the Codex homes; its glyph in the terminal's footer.
  const ui = await $.ui.mount({ ...painel('dock', 60), surface: 'desktop' })
  const doLado = nos(await ui.drawn())
  expect(linhaDe(doLado, 'Claude A')).toEqual(['Claude A', '60%', '1h40', '95%', '2d5h'])
  await ui.unmount()
  const term = await $.ui.mount({ ...rodape(), surface: 'terminal' })
  expect(textos(await term.drawn())).toContain('Claude A ◑ 1h40')
  await term.unmount()
  // On one line, a rule between each two kinds.
  const estreito = await $.ui.mount({ ...painel('widget', 24), surface: 'desktop' })
  const linha = textos(await estreito.drawn())
  expect(linha).toContain('Claude A 60·95')
  expect(linha.filter((t) => t === '│').length).toBe(2)
  await estreito.unmount()

  // Within four minutes the mesa is not asked again; at five, the reading made at
  // the start is five minutes old, and the timer asks it once more.
  await clock.advance(MINUTO)
  expect(mesasDe(runs).length).toBe(1)
  await clock.advance(4 * MINUTO)
  expect(mesasDe(runs)).toEqual([MESA_CLAUDE, MESA_CLAUDE])
})

test('a Claude Code profile read in the last four minutes is shown as it is, and the mesa is not asked', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA, MESA_CLI: MESA })
  const { runs } = montar(on, {
    [USERPROFILE + '\\.mesa\\workers.json']: COM_CLAUDE,
    [ESTADO_CLAUDE]: estadoClaude(NOW - 2 * MINUTO, 30, 5),
  })

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  expect(mesasDe(runs)).toEqual([])
  const faixa = await $.ui.mount({ ...band(140), surface: 'desktop' })
  const aneis = nos(await faixa.drawn()).filter((n) => n.type === 'Svg')
  expect(String(aneis[4]?.props?.alt)).toBe('Claude A\n5h: 70% livre · volta em 1h40\nsemana: 95% livre · volta em 2d5h')
  await faixa.unmount()
})

// ---- with no mesa: the session's own Codex home and Claude login ----

// What `claude -p /usage --output-format json` prints: 25% of the 5 hours used,
// freeing up 1h40 after NOW; 60% of the week, freeing up four days after it.
const USO_CLAUDE = JSON.stringify({
  type: 'result',
  is_error: false,
  result:
    'Current session: 25% used · resets Nov 27, 10:20am (UTC)\n' +
    'Current week (all models): 60% used · resets Dec 1, 8:40am (UTC)\n',
})

test("claude's /usage answer gives both windows, read in the zone it names", () => {
  expect(resetDoClaude('resets Nov 27, 10:20am (UTC)', NOW)).toBe(Date.parse('2026-11-27T10:20:00Z'))
  expect(resetDoClaude('resets 6pm (Europe/Lisbon)', NOW)).toBe(Date.parse('2026-11-27T18:00:00Z'))
  // A date half a year behind is next year's.
  expect(resetDoClaude('resets Jan 2, 9am (UTC)', NOW)).toBe(Date.parse('2027-01-02T09:00:00Z'))
  expect(leituraDoClaude(USO_CLAUDE, NOW)).toEqual({
    at: NOW,
    plano: '',
    h5: { used: 25, resetsAt: Date.parse('2026-11-27T10:20:00Z') },
    semana: { used: 60, resetsAt: Date.parse('2026-12-01T08:40:00Z') },
    fonte: 'sessao',
  })
  expect(leituraDoClaude(JSON.stringify({ is_error: true, result: 'Not logged in' }), NOW)).toBe(null)
  expect(leituraDoClaude('not json', NOW)).toBe(null)
})

test('with no mesa: a ring for the Codex home and one for this Claude login; no agy, no Gemini ring', async ($, on) => {
  const clock = mock.clock(on, { now: NOW })
  mock.env(on, { USERPROFILE, LOCALAPPDATA })
  const files: Record<string, string> = {
    [USERPROFILE + '\\.codex\\sessions\\2026\\11\\27\\rollout-2026-11-27T05-13-55-x.jsonl']:
      token('2026-11-27T08:37:04Z', 'plus', [10, '2026-11-27T11:33:48Z'], [20, '2026-12-03T08:38:35Z']) + '\n',
  }
  const dirs = pastasDe(files)
  const runs: (readonly string[])[] = []
  const toasts: string[] = []
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('fs.read', (_, e) => {
    const all = files[e.path]
    if (all === undefined) throw new Error('ENOENT')
    const start = e.offset ?? 0
    return { value: all.slice(start, e.length === undefined ? undefined : start + e.length) }
  })
  on('fs.list', (_, e) => ({ value: dirs.get(e.path) ?? [] }))
  on('fs.write', (_, e) => {
    files[e.path] = e.text
    return { value: undefined }
  })
  on('process.run', (_, e) => {
    runs.push(e.argv)
    if (e.argv[0] !== 'claude') throw new Error('spawn ' + e.argv[0] + ' ENOENT')
    return { value: { exitCode: 0, stdout: USO_CLAUDE, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('ui.panes', () => ({ value: [] }))
  on('session.surfaces', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.toast', (_, e) => {
    toasts.push(e.text)
    return { value: undefined }
  })

  await $.session.start({ cwd: 'C:\\', surface: 'desktop', isInteractive: true })
  await clock.settle()
  const cache = LOCALAPPDATA + '\\cotas\\'
  const CLAUDE_USO = ['claude', '-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--strict-mcp-config']
  expect(runs).toContainEqual([...CLAUDE_USO, '--settings', cache + 'sem-hooks.json'])
  expect(runs).toContainEqual(AGY_USO)
  expect(files[cache + 'sem-hooks.json']).toBe('{"disableAllHooks":true}')
  expect((JSON.parse(files[cache + 'claude.json'] ?? '{}') as { at?: number }).at).toBe(NOW)

  const faixa = await $.ui.mount({ ...band(140), surface: 'desktop' })
  const arvore = await faixa.drawn()
  const aneis = nos(arvore).filter((n) => n.type === 'Svg')
  expect(aneis.map((n) => />([^<>]+)<\/text>/.exec(String(n.props?.source))?.[1])).toEqual(['X', 'C'])
  expect(aneis.map((n) => String(n.props?.alt))).toEqual([
    'Codex\n5h: 90% livre · volta em 2h54\nsemana: 80% livre · volta em 6d',
    'Claude\n5h: 75% livre · volta em 1h40\nsemana: 40% livre · volta em 4d',
  ])
  expect(textos(arvore)).toEqual(['2h54', '│', '1h40'])

  // Within four minutes no session asks the CLI again; agy, not installed, is
  // never asked again by the timers.
  const antes = runs.length
  await clock.advance(MINUTO)
  expect(runs.length).toBe(antes)
  await clock.advance(5 * MINUTO)
  expect(runs.slice(antes).filter((a) => a[0] === 'agy')).toEqual([])
  expect(runs.slice(antes).filter((a) => a[0] === 'claude').length).toBe(1)

  // ↻ asks both now, and the missing agy brings no complaint.
  const depois = runs.length
  await faixa.press({ key: 'ler' })
  expect(runs.slice(depois).map((a) => a[0]).sort()).toEqual(['agy', 'claude'])
  expect(toasts).toEqual(['Cotas relidas'])
  await faixa.unmount()
})
