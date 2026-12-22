<!-- BEGIN AGENTIC-DEV-STACK -->
# Orquestração: delegue quando compensa
- Leitura pesada cuja saída bruta você não precisa → `scout` (haiku).
- Unidade planejada, autocontida e com check próprio → `builder` (sonnet). Unidades independentes rodam em paralelo com `isolation: "worktree"`; em um build grande, delegue assim desde a primeira fase.
- Diff grande ou que toca dados, auth, dinheiro, migrations ou contratos públicos → `reviewer` (sonnet). Passe a tarefa e o diff, não a sua conclusão; os achados dele são hipóteses a conferir.
- Trabalho pequeno, acoplado ou ambíguo → faça você mesmo.

## Limites
- O hook `~/.claude/hooks/agent-model-guard.mjs` nega chamadas Agent que rodariam em Opus ou Fable (tipos genéricos sem `model: haiku|sonnet`, opus explícito, fork). Passam sem modelo: os subagentes do stack e agentes cuja definição declara haiku ou sonnet. Modelo padrão de subagente = sonnet (`CLAUDE_CODE_SUBAGENT_MODEL`).
- Exceções: `.claude/model-policy.json` no projeto com `{"allow_opus_subagents": true}` libera subagentes Opus ali (Fable e fork seguem negados; agente genérico ainda precisa de modelo, salvo se `CLAUDE_CODE_SUBAGENT_MODEL` o cobrir); `ALLOW_OPUS_SUBAGENT=1` na inicialização desliga o guard.
- Segredos (`.env*`, chaves, JSON de credenciais) nunca entram em briefs, planos ou `seedPaths`.
- Projetos com `.claude/skills/alethe` → siga a seção "Orquestração multi-agente (alethe)" daquele projeto. Config: `~/.config/alethe/` (Windows: `%APPDATA%\Alethe\`); skill canônica: `~/.agents/skills/alethe` (commit auditado em `.audited-commit`).
<!-- END AGENTIC-DEV-STACK -->
