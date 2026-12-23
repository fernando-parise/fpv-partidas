# Partidas FPV

Registro de partidas de FPV por mapa, na ordem da tela final do jogo: tempo, drones usados e perdidos, abates de infantaria, veículos e artilharia. A imperícia e o rank são digitados à parte. Calcula K/D, taxa de imperícia, total do dia e histórico.

Sem os abates por tipo, dá para lançar só o total. Drones perdidos são informativos e não entram em nenhuma conta.

HTML, CSS e JavaScript puros, sem biblioteca externa e sem build.

## Rodar e testar

    npm start    # http://localhost:3010
    npm test

## Onde ficam as partidas

Sem configurar nada, ficam no navegador de quem usa. Na tela Gravação dá para conectar a um repositório privado do GitHub; o que já foi lançado sobe junto, no arquivo `partidas.json`.

Cada jogador usa o próprio repositório, com um token que só abre ele. O token dá acesso ao repositório inteiro, então dois jogadores no mesmo repositório enxergam e alteram as partidas um do outro.

### Conectar as suas partidas

Cada jogador faz com a própria conta do GitHub:

1. [Criar um repositório](https://github.com/new?name=minhas-partidas-fpv&visibility=private) **privado**, por exemplo `minhas-partidas-fpv`.
2. [Gerar um token fine-grained](https://github.com/settings/personal-access-tokens/new?name=Partidas+FPV&expires_in=365&contents=write) com:
   - Repository access: **Only select repositories**, só esse repositório. O GitHub vem com todos marcados.
   - Permissions: **Contents: Read and write**, mais nada.
   - Validade de até um ano.
3. No site, em Gravação, informar usuário, repositório e token.

Com o token vencido nada é gravado. Gerar outro com outro nome, desconectar o aparelho e conectar de novo antes de continuar lançando. Para cada aparelho a mais, gerar outro token.

Para tirar o acesso de um aparelho, apagar o token dele no GitHub.

O token fica no `localStorage` do navegador, que é dividido entre todas as páginas do mesmo endereço (`usuario.github.io`). Este site não carrega script de terceiros, mas qualquer outra página publicada no mesmo endereço consegue ler o token, e este site consegue ler o que elas guardam. O que limita o estrago é o token abrir só o repositório das partidas.
