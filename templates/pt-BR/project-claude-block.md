<!-- BEGIN ALETHE ORCHESTRATION -->
## Orquestração multi-agente (alethe): padrão de trabalho

Este projeto usa a skill `alethe` (`.claude/skills/alethe`), com o **modo passivo ligado**. A sessão principal (Opus) é o **lead**: planeja, decide, integra e valida. Delegue sem esperar comando do usuário e avise em 1 linha quando delegar.

Antes do primeiro comando do alethe, leia `~/.config/alethe/RECIPE.md` (Windows: `%APPDATA%\Alethe\RECIPE.md`): comandos exatos, flags e regras de brief.

### Quem faz o quê (perfil `base`: mais tokens, zero perda de qualidade)
| Trabalho | Quem |
|---|---|
| Planejar, decisões de design, integrar, validação final | lead (Opus) |
| Ler/varrer muito código, mapear, pesquisar (somente leitura) | agy Gemini Flash (gasta a cota Google; só ferramentas de leitura de arquivo, sem shell). Se a unidade precisar de shell: subagent `scout` (haiku) |
| Implementar uma unidade já planejada | Sonnet (padrão). Opus quando a unidade é `deep` ou `risky` (as rules do playbook decidem) |
| Revisão independente de diff (caça a bugs) | agy Claude Opus (ou Codex). A validação final é do lead |
| Edição mecânica com check automático (rename, boilerplate, i18n, docs, scaffolding de teste) | opencode `9router/free` (grátis, via `opencode-safe`), sempre em worktree isolada. Se o check falhar, escala para Sonnet |
| Tarefa pequena, acoplada ou ambígua | o lead faz direto, porque delegar custaria mais |

Segredos **nunca** saem da máquina: `.env*`, chaves (`*.pem`, `*.key`), JSONs de credentials/service account. Nunca ponha esses arquivos em `seedPaths`, nem os cite ou copie em brief.
O worker grátis roda no sandbox do kernel (`~/.local/bin/opencode-safe`), que bloqueia a leitura desses arquivos mesmo que o modelo tente.
Unidades `risky` (auth, pagamentos, migrations, máquina de estados) não vão para o worker grátis por **qualidade**, não por sigilo: vão para Sonnet/Opus com `review-gate`.

### Profundidade da verificação (suba pelo risco, não pela contagem de arquivos)
| Nível | Quando | O quê |
|---|---|---|
| Leve | texto, layout, bug localizado | o lead edita e roda o check |
| Padrão | um módulo | builder ou lead, testes, uma revisão do diff |
| Completo | migration, schema, auth, dinheiro, contrato público, mais de um repo | plano escrito; lentes de revisão separadas para correção, segurança/dados e requisitos; depois dos ajustes, revise de novo só o delta. Se o mesmo blocker sobreviver a três rodadas, pare e pergunte ao usuário |

Um teste de regressão precisa falhar quando o fix é removido. Check que não pôde rodar é reportado como não verificado.

{{WORKFLOW_SECTION}}
- Briefs de worker apontam para arquivos (spec/plan/tasks, este CLAUDE.md) em vez de copiar conteúdo. Todo brief inclui as regras não negociáveis deste arquivo e o comando de check.
- Consulte o graphify antes de grep ou leitura ampla, e mande os scouts fazerem o mesmo. O RTK é automático. Caveman vale só para as respostas ao usuário: briefs, código e commits ficam em texto normal.

### Gates (checks que aceitam o trabalho de um worker)
{{GATES}}

### Unidades naturais de paralelização
{{UNITS}}

### Regras
- Mais de 2 workers em paralelo, ou unidade cara: mostre o `dry-run` e espere o ok.
- Workers nunca fazem commit nem push; quem integra é o lead. Commit/push só quando o usuário pedir.
- Se `ALETHE_ORCHESTRATE_WORKER=1`, você é worker: não delegue, faça só o brief e termine com as linhas `STATUS:` e `SUMMARY:`.
- `.claude/skills/alethe`, `.claude/settings.local.json` e `.alethe/` são locais (git exclude) e nunca entram no git.
- Política e playbooks ficam globais em `~/.config/alethe/`. Para trocar de perfil o usuário diz "use savings", "go aggressive" ou "use base".
<!-- END ALETHE ORCHESTRATION -->
