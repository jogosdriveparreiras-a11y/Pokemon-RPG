# Diário de campo — protótipo RPG
Publicação: https://pokemon-rpg-campanha-dusky.vercel.app/
Canal de narração: PR #2 (RPG-WEB-SCENES). Código em web/. A PR deve permanecer aberta.

## Rodar
Duas contas, sessões independentes. Senhas não ficam no Git; USER_HASHES e SESSION_SECRET nas variáveis de produção Vercel. BLOB_READ_WRITE_TOKEN é conectado pelo armazenamento privado. Para jogo local, instalar npm ci em web e usar ambiente Node compatível com o handler. Não usar LOCAL_TEST em produção.

## Ciclo
Cada jogador declara uma ação por rodada, em qualquer ordem. A outra ação fica oculta até as duas estarem recebidas. Cria um UUID e uma solicitação; o narrador oficial via evento de comentário da PR #2 grava ponte/respostas/<UUID>.json em main. O site consulta a resposta, preserva histórico e abre uma nova rodada. Caso não haja GITHUB_TOKEN, o jogador1 copia a solicitação pelo site e publica um único comentário na PR. Não inclua informações pessoais, pois a PR e o repositório são públicos.

## Envio automático (necessita configuração única)
No GitHub, gerar um fine-grained PAT restrito ao repositório Pokemon-RPG, com Contents read/write e Pull requests read/write (e Issues read/write se exigido). No projeto Vercel pokemon-rpg-campanha, criar variável de ambiente sensível GITHUB_TOKEN, somente produção, e redeploy. O site então envia o pedido e copia fichas/logs para ponte/estado.json. Não colar o token em chat, comentários ou código. Revogar quando terminar o teste. A autenticação do narrador é separada. No modo manual, o armazenamento privado mantém o estado integral e apenas os comentários e respostas ficam no GitHub.

## Regras e limites
Fontes versionadas em data/world.json: Redux Complete 1.4.1, documentos por região, walkthrough e mecânicas Gen V. A história, os NPCs e os portraits são originais; não é uma reprodução da ROM. A aventura usa referência de Tepig (moveset e habilidade documentados em Floccesy) e fatos de NPCs/treinamento. A batalha de treino usa @pkmn/sim Gen V, não uma implementação completa de todas as alterações Redux. Não há LLM para batalha; o NPC avalia potência, STAB, tipo, precisão e atributos, compara ações previamente. A decisão fica comprometida via SHA-256 e nonce antes da decisão humana. No PvP, apenas cada participante recebe opções próprias e precisa aguardar a outra escolha; o espectador recebe resultados e selos. Seed de RNG criptográfico revelada no final. Exercícios são treinos: não alteram HP/inventário persistentes. A progressão e a captura completas ainda não foram implementadas. Fichas são editáveis entre rodadas; dados de teste não constituem validação de legalidade integral da ROM. A abertura inclui imagem e três portraits originais; novas cenas têm descrição para futura geração de imagem. Não há API OpenAI, Discord nem Colab.

## Verificação
Teste local: autenticação, PvP, selos, replay por turnos, ações em ordem inversa e uma solicitação. Teste hospedado: login de ambas as contas, NPC vs jogador, espectador sem ações, finalização compartilhada e log persistente. Não armazenar credenciais no Git.
