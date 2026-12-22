import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';

const RAIZ = import.meta.dirname;
const PORTA = process.env.PORT || 3010;
const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml' };

createServer(async (req, res) => {
  try {
    const caminho = decodeURIComponent(req.url.split('?')[0]);
    const arquivo = join(RAIZ, caminho === '/' ? 'index.html' : caminho);
    const tipo = TIPOS[extname(arquivo)];
    if (!arquivo.startsWith(RAIZ + sep) || !tipo) throw new Error();
    const conteudo = await readFile(arquivo);
    res.writeHead(200, { 'Content-Type': tipo, 'Cache-Control': 'no-store' }).end(conteudo);
  } catch {
    res.writeHead(404).end('Não encontrado');
  }
}).listen(PORTA, '127.0.0.1', () => console.log(`Partidas FPV em http://localhost:${PORTA}`));
