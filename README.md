# Partidas FPV

Registro de partidas de FPV: abates, drones utilizados e imperícias por mapa, com K/D, taxa de imperícia, total do dia e histórico.

HTML, CSS e JavaScript puros, sem biblioteca externa e sem build.

## Rodar e testar

    npm start    # http://localhost:3010
    npm test

## Onde ficam as partidas

Sem configurar nada, ficam no navegador de quem usa. Na tela Gravação dá para conectar a um repositório privado do GitHub; o que já foi lançado sobe junto, no arquivo `partidas.json`.

Cada jogador usa o próprio repositório, com um token que só abre ele. O token dá acesso ao repositório inteiro, então dois jogadores no mesmo repositório enxergam e alteram as partidas um do outro.

### Liberar um jogador

1. Criar um repositório **privado**, por exemplo `fpv-partidas-nome`.
2. Com a conta dona do repositório, em GitHub > Settings > Developer settings > Fine-grained tokens, gerar um token com:
   - Repository access: **Only select repositories**, só esse repositório.
   - Permissions: **Contents: Read and write**, mais nada.
   - Uma data de validade.
3. No site, em Gravação, informar usuário, repositório e token.

Para tirar o acesso, apagar o token no GitHub.

O token fica no `localStorage` do navegador, que é dividido entre todas as páginas do mesmo endereço (`usuario.github.io`). Este site não carrega script de terceiros, mas qualquer outra página publicada no mesmo endereço consegue ler o token, e este site consegue ler o que elas guardam. O que limita o estrago é o token abrir só o repositório das partidas.
