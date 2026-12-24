# 02. Instalação passo a passo

Tempo estimado: 20–30 min, a maior parte criando contas e chaves.

## 0. Pré-requisitos

| Item | Como |
|---|---|
| SO | macOS, Linux (Debian/Ubuntu) ou Windows (PowerShell; **WSL2 recomendado**). Ver "Notas por sistema" no fim |
| Node ≥ 22, git | macOS: `brew install node git` · Linux: `sudo apt install git` e Node via nvm ou NodeSource (o pacote da distro costuma ser anterior ao 22) · Windows: `winget install OpenJS.NodeJS.LTS Git.Git` |
| Python ≥ 3.9 (alethe, curador, resumo) | macOS: `brew install python` · Linux: `sudo apt install python3` · Windows: `winget install Python.Python.3.12` |
| Claude Code logado | macOS: `brew install --cask claude-code`; depois `claude` (assinatura Pro/Max ou API) |

## 1. Rodar o wizard de setup (recomendado)

```bash
npx agentic-dev-stack
```

Funciona como o `create-next-app`: algumas perguntas com as setas, depois ele instala tudo e diz o que falta. Rode de novo quando quiser: ele abre já preenchido com as suas respostas e oferece **Atualizar / reparar**, **Mudar configurações**, **Ligar mais projetos**, **Criar um projeto novo**, **doctor** e **Desinstalar**.

O que ele pergunta, e o que ele faz sozinho:

| Etapa | Pergunta | O que acontece sem você |
|---|---|---|
| Idioma | English ou Português | Mensagens, blocos dos projetos e resumos do Hermes seguem a escolha |
| Preset | Recomendado / Só economia de tokens / Personalizado | O personalizado mostra uma lista com todos os componentes, marcando com ✓ o que já está instalado |
| caveman | Intensidade padrão (caveman, megacave, ultracave, off) | Instala o plugin do Claude Code e grava `~/.config/caveman/config.json` |
| Spec Kit, graphify | (fazem parte da lista) | Instala o `uv` se preciso, depois `specify-cli` e `graphifyy` + a skill `/graphify` |
| Modelos grátis | Sua chave da NVIDIA (oculta), nova senha do painel do 9Router, frequência do curador | Conecta o provider NVIDIA, cria o combo `free` com os melhores modelos do momento, cria a API key, aponta o OpenCode para `9router/free`, roda o curador uma vez |
| Hermes | Discord, Telegram ou nenhum; token do bot (oculto); seu ID | Valida o token, mostra o link de convite do Discord, detecta seu ID do Telegram quando você manda mensagem para o bot |
| Resumo | Horário, seções (modelos grátis, tokens, atualizações, Spec Kit, radar de IA, ontem, horas, plano), idioma, avisos do combo | O coletor roda 10 min antes; as rotinas são criadas ou atualizadas |
| Projetos | Qual pasta, quais repos, idioma dos blocos | Liga cada repo escolhido (só acrescenta) e guarda a lista para as próximas atualizações |
| E-mail do git | Já vem do `git config` | Usado pelo resumo para contar seus commits |

Nada é gravado antes de você confirmar o resumo; recusar não deixa rastro. As respostas vão para `~/.config/agentic-dev-stack/stack.env` (segredos não: tokens vão para `~/.hermes/.env` com permissão 600, a chave da NVIDIA só para o 9Router).

### Já roda um setup que você montou à mão?

Se você já montou curador, resumo, autostart do 9Router ou rotinas do Hermes por conta própria (ou com uma cópia antiga destes scripts), o stack rodaria uma segunda cópia ao lado da sua. O wizard confere isso antes de instalar, e dá para rodar a checagem sozinha:

```bash
npx agentic-dev-stack adopt --dry-run   # só lista o que achou
npx agentic-dev-stack adopt             # para cada um: trocar pela versão do stack, ou manter a sua
```

Ele olha jobs agendados (launchd, crontab, units do systemd do usuário, Agendador de Tarefas) que rodam curador, coletor do resumo ou 9Router; rotinas do Hermes cujo prompt lê a pasta do resumo ou o status do curador; e uma seção "Orchestration: plan big, execute small" no `~/.claude/CLAUDE.md` fora do bloco do stack.

- **Trocar**: a sua ganha backup antes (`~/.local/share/agentic-dev-stack/backups/`) e depois é desativada. Rotinas do Hermes são renomeadas para o nome do stack, então o histórico fica e a próxima instalação atualiza no lugar.
- **Manter**: nada seu muda; o stack pula a cópia dele (salvo como `KEEP_EXISTING` no `stack.env`, sem perguntar de novo).

Rodadas sem interação (`--yes`, `ADS_ANSWERS`) e o `install` sempre mantêm, a não ser que o arquivo de respostas diga `"adopt_<tipo>": "replace"`.

### Sem interação (CI, dotfiles, várias máquinas)

```bash
npx agentic-dev-stack setup --yes                       # aceita as respostas recomendadas
ADS_ANSWERS=respostas.json npx agentic-dev-stack setup  # responde a partir de um arquivo
```

O arquivo usa os ids das perguntas, por exemplo `{"lang": "pt-BR", "preset": "savers", "caveman_mode": "ultracave", "projects_dir": "/home/eu/projetos", "docs_lang": "pt-BR", "confirm": true}`.

### Projeto novo num comando

```bash
npx agentic-dev-stack new meu-app
```

Pergunta onde criar e se quer começar de um framework (Next.js, Vite, Astro, Python com `uv`; as perguntas do próprio framework rodam no seu terminal), faz `git init`, opcionalmente `specify init`, e já liga ao stack.

## 1b. Configurar à mão

O instalador é um CLI Node multiplataforma, sem dependências. Na primeira execução ele copia `config/stack.env.example` para `~/.config/agentic-dev-stack/stack.env`; edite essa cópia:

```bash
$EDITOR ~/.config/agentic-dev-stack/stack.env
```

Campos importantes:
- `PROJECTS_DIR`: onde ficam seus repos (o resumo diário descobre os projetos ali).
- `TIMEZONE`, `CURATOR_TIMES`, `DIGEST_COLLECT_TIME`, `DIGEST_SEND_TIME`.
- `HERMES_PLATFORM`: `discord`, `telegram` ou `none`.
- `SUMMARY_LANGUAGE`: idioma dos resumos do Hermes.
- `PROJECT_DOCS_LANG`: `en` ou `pt-BR`, idioma do bloco que o `add-project` anexa ao `CLAUDE.md`/`AGENTS.md`.
- `WITH_AGY`, `WITH_OPENCODE`, `WITH_CODEX`, `WITH_HEADROOM`.
- `ALLOW_UNSANDBOXED_FREE_WORKER`: só Windows (ver notas no fim).
- `ALETHE_COMMIT`: o commit auditado do alethe. Só troque depois de auditar outro.

## 2. Rodar o instalador por fases

Três métodos equivalentes:

```bash
npx agentic-dev-stack install --all   # qualquer SO, sem clonar
./install.sh --all                                         # clone, macOS/Linux
```
```powershell
.\install.ps1 --all                                        # clone, Windows PowerShell
```
(Também vale `node bin/cli.mjs install --all` dentro do clone.)

Ou por fases, na ordem: `--core`, `--workers`, `--free-models`, `--extras`, `--hermes`. Use `--dry-run` para só mostrar o que seria feito. Ferramentas vêm via npm quando possível (`opencode-ai`, `@openai/codex`, `9router`); o agy é cask do Homebrew no macOS e download manual nos demais (https://antigravity.google/product/antigravity-cli); o RTK vem de brew/cargo, e no Windows é o zip das releases. Cada fase:
- é idempotente (rodar de novo não duplica);
- faz backup de qualquer config que altera em `~/.local/share/agentic-dev-stack/backups/<data>/`;
- só **anexa** ao `~/.claude/CLAUDE.md`, nunca apaga.

No fim, ele imprime a lista de passos manuais. Eles estão detalhados abaixo.

## 3. Passos manuais (só você pode fazer)

> Usou o wizard? Quase tudo desta seção já foi feito; ele mostra só o que falta (normalmente: entrar no agy e mandar `/sethome` no canal do Discord). Os passos abaixo são para a instalação por fases ou para fazer à mão.

### 3.1 caveman
```bash
claude plugin marketplace add JuliusBrussee/caveman && claude plugin install caveman@caveman
```
O plugin já liga sozinho em toda sessão. Intensidade padrão: `{"defaultMode": "ultracave"}` em `~/.config/caveman/config.json` (`caveman`, `megacave`, `ultracave` ou `off`); para trocar numa sessão, `/caveman`, `/ultracave` ou `/megacave`. Rodar o instalador de novo mantém o seu `defaultMode`, a não ser que `CAVEMAN_MODE` esteja no `stack.env`. O `ultracave` só liga pela config ou por você (o modelo não consegue carregá-lo como skill), então uma regra no `CLAUDE.md` não o ativa. Um plugin já instalado não é atualizado: rode `claude plugin marketplace remove caveman` e depois os dois comandos acima.

### 3.2 Login no agy
Rode `agy` uma vez e faça login com a conta Google. Confira com `agy models`.

> **Gemini CLI:** o login com conta pessoal foi descontinuado ("This client is no longer supported for Gemini Code Assist for individuals"). Use o agy, ou uma chave grátis do AI Studio como provider no 9Router.

### 3.3 9Router + modelos grátis da NVIDIA
O wizard faz os passos 2 a 6 pela API local do 9Router quando você informa a chave. À mão:
1. Crie uma chave grátis em **build.nvidia.com** (avatar → API Key → Generate). O limite é 40 requisições/min. Não precisa ter placa NVIDIA.
2. Abra `http://127.0.0.1:20128` (o instalador já deixa o 9Router subindo no login). A senha inicial é `123456`: **troque em Settings → Security**.
3. Em **Providers → NVIDIA NIM → Add connection**, cole a chave e valide.
4. Em **Combos → Create**, crie o combo `free` com estratégia **Fallback** e qualquer modelo que passe no **Test**.
5. Em **CLI Tools → OpenCode**, selecione o combo `free` e clique em **Apply**.
6. Rode o curador uma vez à mão. Ele substitui o combo pelos melhores modelos que estão funcionando:
   ```bash
   python3 -I ~/.local/share/agentic-dev-stack/model-curator/curate.py
   ```

### 3.4 Projetos
Para cada repo:
```bash
npx agentic-dev-stack add-project ~/projects/meu-app --dry-run   # veja o bloco que seria anexado
npx agentic-dev-stack add-project ~/projects/meu-app
```
No clone: `node bin/cli.mjs add-project ...`. Opções: `--dry-run`, `--no-docs`, `--lang en|pt-BR`, `--refresh`, `--remove`, `--local`.
Revise no fim do `CLAUDE.md` do projeto os **Gates** (comandos de check) e as **Unidades de paralelização**: elas são detectadas automaticamente a partir de Makefile, package.json, pyproject, Cargo e go.mod.

**Nada da pasta é apagado.** Um `CLAUDE.md`/`AGENTS.md` que já existe só ganha um bloco no fim, entre os marcadores `BEGIN/END ALETHE ORCHESTRATION`; se não existe, é criado. O `.claude/settings.local.json` é mesclado. Rodar duas vezes não muda nada.

#### Projeto novo do zero
O bloco é gerado a partir do que a pasta tem *naquele momento*; numa pasta vazia, os gates saem genéricos. Dois jeitos de acertar:

```bash
mkdir loja && cd loja && git init      # git primeiro: os arquivos locais já entram no git exclude
# base do projeto: package.json/pyproject com scripts de test, lint, typecheck
specify init .                         # opcional: Spec Kit -> o bloco já sai no fluxo SDD
npx agentic-dev-stack add-project . --lang pt-BR
```

Ou ligue no primeiro dia e atualize depois da base pronta:

```bash
npx agentic-dev-stack add-project . --lang pt-BR            # dia 1, pasta vazia
# ...base do projeto, scripts, specify init...
npx agentic-dev-stack add-project . --lang pt-BR --refresh  # regera só o nosso bloco; o seu texto em volta e em Gates / Unidades fica
```

#### Atualizar o bloco
O `--refresh` reescreve o bloco mas mantém o que você tem em **Gates** e **Unidades naturais de paralelização** (só a linha automática de "nada detectado" é trocada por uma nova detecção). Para detectar de novo uma seção, esvazie-a antes.

O bloco é curto de propósito: os comandos do alethe ficam em `~/.config/alethe/RECIPE.md` (Windows: `%APPDATA%\Alethe\RECIPE.md`), instalado junto com o alethe.

#### Repositórios compartilhados: `--local`
```bash
npx agentic-dev-stack add-project ~/projects/app-do-time --local
```
Todo arquivo que o comando cria ou altera fica fora do versionamento via `.git/info/exclude` (nunca `.gitignore`), inclusive em worktrees. Um `CLAUDE.md`/`AGENTS.md` já versionado não é tocado: o bloco vai para o `CLAUDE.local.md`. O `--refresh` e o `--remove` detectam o modo sozinhos. Antes de escrever, o comando consulta o `git check-ignore`; um arquivo que o git ainda veria (por exemplo, reincluído por uma regra `!*.md` no `.gitignore`) não é criado nem alterado, e o comando diz o motivo. Um bloco deixado num doc versionado por uma ligação anterior é avisado, não editado. Como o `.git/info/exclude` é compartilhado entre os worktrees de um repo, o `--remove` mantém as linhas que outro worktree ainda usa.

#### Desligar um projeto
```bash
npx agentic-dev-stack add-project ~/projects/meu-app --remove   # --dry-run para ver antes
```
Remove o nosso bloco, o link do alethe, os hooks do alethe no `settings.local.json` e as nossas linhas no `.git/info/exclude`. Um `CLAUDE.md`/`AGENTS.md` que só tinha o nosso bloco é apagado; o que você escreveu fica.

> **Repos versionados:** o bloco é anexado ao `CLAUDE.md`/`AGENTS.md`, que normalmente estão no git, então aparece no `git status`. Commite se o time usa o stack, ou não commite se é só seu. A skill, o hook e a pasta `.alethe/` já ficam fora do git via `.git/info/exclude`. Para deixar o bloco fora também, use `--local`.

### 3.5 Hermes
Ver [06-hermes.md](06-hermes.md): criar o bot no Discord ou no Telegram e pegar o seu ID. O instalador pede o token com `read -s`, então ele não aparece na tela nem no histórico.

### 3.6 Codex (opcional)
Ver [04-codex-e-outros-clis.md](04-codex-e-outros-clis.md).

## 4. Verificar

```bash
npx agentic-dev-stack doctor                                     # ferramentas, hooks, config e agendamentos
npx agentic-dev-stack doctor --fix                               # roda de novo só as fases das checagens que falharam
rtk gain                                                         # RTK contando economia
python3 -I ~/.agents/skills/alethe/scripts/orchestrate.py doctor # alethe: playbooks/policy válidos
python3 -I ~/.agents/skills/alethe/scripts/orchestrate.py usage --refresh-claude --refresh-agy
opencode run -m 9router/free "Responda só: OK"                   # combo grátis respondendo
~/.local/bin/hermes gateway status                               # Hermes supervisionado
```

Teste do guard: dentro do claude, peça "lance um subagente Explore para listar arquivos". Ele deve ser **negado**, com uma mensagem indicando o `scout`.

## 5. Desinstalar

```bash
npx agentic-dev-stack uninstall --dry-run   # veja o que seria removido
npx agentic-dev-stack uninstall             # --purge remove também a skill do alethe e o seu stack.env
```

Remove só o que o instalador criou ou anexou:
- o bloco `AGENTIC-DEV-STACK` do `~/.claude/CLAUDE.md` (o seu texto fica);
- o hook do guard e o `CLAUDE_CODE_SUBAGENT_MODEL=sonnet` do `~/.claude/settings.json` (as outras chaves ficam; um modelo diferente que você escolheu fica);
- o script do guard e os subagentes `scout`/`builder`/`reviewer`, **a menos que você tenha editado**;
- os agendamentos do curador, do resumo e do 9Router (launchd, crontab/systemd ou Agendador de Tarefas);
- o `opencode-safe`, o perfil do sandbox e os scripts agendados.

Todo arquivo editado ganha backup antes, em `~/.local/share/agentic-dev-stack/backups/<data>/`, mantendo o caminho original. As ferramentas de terceiros continuam instaladas; o comando mostra como remover cada uma (hook do RTK: `rtk init -g --uninstall`; rotinas do Hermes: `hermes cron list`). Projetos ligados são desligados um a um com `add-project <pasta> --remove`.

## Notas por sistema

### macOS
Suporte completo, incluindo o sandbox de kernel (`sandbox-exec`), launchd para agendamentos e autostart do 9Router, e agy via cask do Homebrew.

### Linux (Debian/Ubuntu)
- **Sandbox:** instale `sudo apt install bubblewrap`; o `bin/opencode-safe-linux` vira `~/.local/bin/opencode-safe`. Detalhes em [07-seguranca.md](07-seguranca.md).
- **Agendamentos:** `crontab` do usuário. Autostart do 9Router: unit `systemd --user` `agentic-dev-stack-9router`. O Hermes também usa serviço systemd de usuário (`hermes gateway install`).
- **Antigravity:** baixe manualmente (link acima). Sem ele, o revisor independente vira Codex ou o próprio Claude (o `configure-alethe` decide sozinho).

### Windows
- Agendamentos no Agendador de Tarefas; autostart do 9Router por tarefa `schtasks` `ONLOGON` (`agentic-dev-stack-9router`).
- **Sem sandbox de kernel:** o worker grátis fica **desligado por padrão**. `ALLOW_UNSANDBOXED_FREE_WORKER=1` cria um `opencode-safe.cmd` **sem sandbox** (só worktree isolada + permissões do OpenCode); use apenas em repos sem segredos.
- RTK: baixe o zip nas releases e coloque no `PATH`. agy: download manual.
- **Recomendado:** WSL2 (`wsl --install -d Ubuntu`) e siga as instruções de Linux dentro dele.
