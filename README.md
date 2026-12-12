# cotas

Um mod do Claude Code que mostra quanto ainda resta das suas cotas do **Codex**, do
**Claude Code** e do **Gemini** (Antigravity CLI) numa faixa acima da caixa de mensagem.

- **No app desktop:** um anel por conta. O arco de fora é o que resta das 5 horas e o de
  dentro, o que resta da semana. Anel inteiro quer dizer janela intacta; ele fica âmbar
  com 30% ou menos e vermelho com 10% ou menos. Ao lado do anel aparece o tempo até a
  janela voltar. Passe o mouse para ver a legenda (`5h: 50% livre · volta em 2h54`). No
  fim da faixa, ↻ relê tudo na hora.
- **No terminal:** um símbolo por conta no rodapé do prompt (`● ◕ ◑ ◔ ○`).
- **`/cotas`:** abre a tabela completa num painel ao lado do chat.

A letra dentro do anel diz de quem é a cota: **X** = Codex, **C** = Claude, **G** = Gemini.

## Instalar

No prompt de uma sessão do Claude Code no terminal:

```
/plugin install cotas --marketplace vineserroni/claude-cotas
```

Ou num shell:

```
claude plugin install cotas --marketplace vineserroni/claude-cotas
```

Responda `y` para adicionar o marketplace e escolha o escopo (user, para valer em todas
as sessões). Instalado no escopo user pelo terminal, o mod também aparece nas sessões
locais do app desktop.

No app desktop, onde `/plugin` não roda: clique no **+** ao lado da caixa de mensagem,
depois em **Plugins**, **Add marketplace** com `vineserroni/claude-cotas` e, por fim,
**Add plugin**.

Requer uma versão do Claude Code com mods (hooks de função; testado na 2.1.332).

## De onde vêm os números

Nada gasta cota: nenhuma leitura abre um turno de modelo, e o mod não lê nem guarda tokens.

| Conta | Como é lida | Precisa de |
| --- | --- | --- |
| Codex | o último `token_count` com `rate_limits` nos rollouts mais novos de `$CODEX_HOME` (padrão `~/.codex/sessions`), lidos uma vez por minuto | ter usado o Codex CLI ou o app nesta máquina |
| Claude Code | `claude -p /usage --output-format json`, com o login da própria sessão, sem salvar sessão, sem MCP e sem hooks; relido quando a leitura passa de 4 min | o comando `claude` no PATH |
| Gemini | `agy -p /usage --output-format json` (Antigravity CLI); relido quando passa de 4 min | o comando `agy` no PATH |

Uma conta sem leitura, ou cujo CLI não está instalado, simplesmente não ganha anel.
As leituras do Claude e do Gemini ficam num arquivo pequeno (`%LOCALAPPDATA%\cotas` no
Windows, `~/.cache/cotas` no macOS e no Linux), que todas as sessões abertas
compartilham, assim só uma delas chama o CLI.

### Várias contas (opcional)

Se existir um registro de contas em `~/.mesa/workers.json` (ou em `$MESA_HOME`), o mod
mostra um anel por conta desse registro, no lugar das duas contas da sessão: homes do
Codex (`codexHome`) e perfis do Claude Code (`kind: "claude"`, `configDir`), cada um com o
estado em `state/workers/<id>.json`. Duas contas com o mesmo login ganham um ponto âmbar.
`MESA_CLI` pode apontar para o script que relê esse registro (`node $MESA_CLI workers`),
que o ↻ então chama.

## Desenvolver

```
claude plugin validate .
claude plugin test .
```

Para rodar a partir da pasta: `claude --plugin-dir <esta pasta>`.

## Licença

MIT

---

### English

A Claude Code mod that shows how much is **left** of your Codex, Claude Code and Gemini
(Antigravity CLI) 5-hour and weekly quotas, as rings above the prompt (desktop app), glyphs
in the prompt footer (terminal), and a full table with `/cotas`. Install with
`/plugin install cotas --marketplace vineserroni/claude-cotas`. The UI is in Brazilian
Portuguese (`livre` = left, `volta em` = resets in).
