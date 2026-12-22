# Receita alethe (comandos exatos, sem adivinhar)

Leia antes do primeiro comando do alethe em um projeto ligado pelo agentic-dev-stack. Rode a partir da raiz do projeto; o usuário não precisa lembrar os comandos.

## Comandos
- Antes de trabalho grande e depois de compactação: `python3 .claude/skills/alethe/scripts/orchestrate.py status` e `... usage`.
- Mais de 2 workers em paralelo, ou unidade cara: mostre o `dry-run` (playbook, workers, modelos, estimativa, cota) e espere o ok.
- Ao fechar uma orquestração: rode `report` e mostre a saída.
- Atalhos que o usuário pode digitar: `/alethe <tarefa>` · `/alethe status` · `/alethe report html` · `/alethe usage` · `/alethe editor` · `/alethe off`.

## Receita
```bash
A=.claude/skills/alethe/scripts/orchestrate.py
python3 $A usage --refresh-claude --refresh-agy   # cota real antes da 1ª onda (senão aparece "unknown")
python3 $A playbook --pick                         # escolhe o playbook
python3 $A new "<título>" --playbook <id> --why "<1 linha>" --lead claude:opus
python3 $A scaffold <strategy> --workers N         # imprime o plano JSON; salve fora do repo
python3 $A validate <plan.json> && python3 $A dry-run <plan.json>
python3 $A run <plan.json> --in current --detach && python3 $A wait --timeout 540
python3 $A report
```
- O `scaffold` aceita **strategy** (`economy|balanced|quality|research|parallel|rescue`), não nome de playbook. Correspondência: `plan-execute`→`economy` · `parallel-worktrees`→`parallel` · `review-gate`→`research` (revisores) e `economy` (fix) · `cascade`→`economy`.
- O campo `mode` do worker só aceita `"read-only"` ou `"write"`.
- `status` antes da primeira onda responde `no runs found`. É normal: ainda não há orquestração.
- Revisão: gere o diff completo com `git diff <base>...HEAD > .alethe/review.diff` (a pasta é excluída do git) e mande o revisor ler esse arquivo. Nunca use diff filtrado à mão: ele gera falso "arquivo faltando".
- Todo brief de agy termina com: "Use só ferramentas de leitura de arquivo, nunca shell. NÃO crie plano nem peça aprovação; execute direto e termine com STATUS/SUMMARY."
- Subagent nativo (Agent tool): só `scout`, `builder` ou `reviewer`, ou um tipo genérico com `model: "haiku"`/`"sonnet"`. O hook `agent-model-guard` bloqueia o resto (Explore/general-purpose sem modelo, fork, opus, salvo se `.claude/model-policy.json` do projeto liberar).
- Worktrees na pasta temporária da sessão são permitidas (`trust.cwdRoots`).
