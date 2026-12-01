# HardwareHub: Loja Online de Hardware

Trabalho da disciplina **SCC0219 - Introduction to Web Development**.

## Identificação do grupo

| Nome                     | NUSP     |
| ------------------------ | -------- |
| Bruno Rusca Janini       | 13674917 |
| Gabriel dos Santos Alves | 14614032 |
| Leonardo Ribeiro Zanatta | 5521484  |

**Milestone atual:** Versão final (aplicação completa: cliente React + servidor Node.js/Express + MongoDB)

**Contas para teste** (criadas pelo seed):

| Tipo          | Login                                | Senha         |
| ------------- | ------------------------------------ | ------------- |
| Administrador | `admin` (ou `admin@hardwarehub.com`) | `admin`       |
| Administrador | `admin@gmail.com`                    | `Password123` |
| Cliente       | `user@gmail.com`                     | `Password123` |

---

## 1. Requisitos

### 1.1 Requisitos do enunciado

- 2 tipos de usuário: **Clientes** e **Administradores**. A conta `admin` / `admin` já vem com o sistema e não pode ser excluída.
- O administrador registra e gerencia administradores, clientes e produtos/serviços.
- Cadastro de administrador: nome, id, telefone, e-mail.
- Cadastro de cliente: nome, id, endereço, telefone, e-mail.
- Cadastro de produto/serviço: nome, id, foto, descrição, preço, quantidade em estoque e quantidade vendida.
- Venda: o cliente escolhe produtos, define a quantidade e os coloca no carrinho. O pagamento usa número de cartão (qualquer número é aceito). Ao pagar, o estoque diminui e a quantidade vendida aumenta. O carrinho só é esvaziado no pagamento ou pelo cliente.
- CRUD de produtos/serviços pelo administrador (inclusive alterar estoque).
- Funcionalidade própria da loja (ver 1.2).
- Acessibilidade, usabilidade e boa responsividade (tempo de resposta).

### 1.2 Requisitos específicos da nossa loja

- A loja vende **produtos** (Processador, Placa-mãe, Memória RAM, Placa de vídeo, Armazenamento, Fonte, Gabinete, Periféricos) e **serviços** (Montagem de PC, Instalação de sistema operacional, Limpeza e troca de pasta térmica, Upgrade de memória).
- Serviços não têm limite de estoque (exibidos como "Sob agendamento").
- Catálogo com filtros (categoria, preço, marca, disponibilidade e specs), ordenação e paginação.
- Cada produto tem **especificações** (`specs`) que variam por categoria e são usadas nos filtros e no Montador.
- **Funcionalidade própria: Montador de PC.** O cliente escolhe uma peça por categoria; o sistema valida a compatibilidade e, se não houver erro, adiciona o conjunto ao carrinho (com opção de incluir o serviço de montagem). Montagens podem ser salvas na conta.
- **Assistente de IA no navegador (WebMCP):** agentes de IA compatíveis podem usar a loja pelo próprio site (ver 2.5).
- Acessibilidade: contraste AA, rótulos visíveis nos campos, foco visível, alvos clicáveis ≥ 44 px, informação nunca só por cor (ícone + texto), texto alternativo nas imagens, link "pular para o conteúdo".

---

## 2. Descrição do projeto

### 2.1 Funcionalidades

**Cliente**

- Ver a página inicial, criar conta e fazer login.
- Navegar pelo catálogo (produtos e serviços), filtrar, ordenar e ver detalhes.
- Usar o **Montador de PC** com verificação de compatibilidade e salvar montagens.
- Gerenciar o carrinho (alterar quantidades, remover itens, esvaziar).
- Pagar com número de cartão e receber a confirmação do pedido.
- Editar seus dados, consultar pedidos e montagens salvas.

**Administrador**

- Ver o dashboard (indicadores, gráfico de vendas, pedidos recentes e estoque baixo).
- CRUD de produtos/serviços (inclui edição rápida de estoque).
- CRUD de clientes.
- CRUD de administradores (a conta `admin` padrão não pode ser excluída).

### 2.2 Arquitetura

```mermaid
flowchart LR
  UI[React SPA<br/>Vite] -->|fetch REST / JSON| API[Node.js + Express<br/>:3000]
  API --> DB[(MongoDB)]
```

- **Frontend** (`frontend/`): React + React Router, SPA. Estado global em `AuthContext` e `CartContext`; acesso ao servidor em `src/api/*`; regras de negócio em `src/utils/*`.
- **Backend** (`backend/`): API REST com Express e Mongoose. CRUD genérico para `users`, `products`, `carts`, `orders` e `builds`, e rota `POST /checkout` que baixa o estoque de forma atômica. Detalhes e endpoints em [`backend/README.md`](backend/README.md).

### 2.3 Navegação (SPA)

Header e footer fixos; apenas o conteúdo central muda entre as telas. Rotas protegidas: `/cart`, `/checkout`, `/order/:id` e `/account` (cliente) e `/admin/*` (administrador).

```mermaid
flowchart TD
  C01["C01 Home /"] --> C02["C02 Login /login"]
  C01 --> C03["C03 Cadastro /signup"]
  C01 --> C04["C04 Catálogo /catalog"]
  C01 --> C06["C06 Montador de PC /monte-seu-pc"]
  C04 --> C05["C05 Detalhe /product/:id"]
  C05 --> C07["C07 Carrinho /cart"]
  C06 --> C07
  C07 --> C08["C08 Pagamento /checkout"]
  C08 --> C09["C09 Confirmação /order/:id"]
  C09 --> C10["C10 Minha conta /account"]
  C01 --> C10
  C02 -->|Cliente| C01
  C02 -->|Admin| A01["A01 Dashboard /admin"]
  A01 --> A02["A02 Produtos e serviços /admin/products"]
  A02 --> A03["A03 Form. produto"]
  A02 --> A04[A04 Modal exclusão]
  A01 --> A05["A05 Clientes /admin/clients"]
  A05 --> A06["A06 Form. cliente"]
  A01 --> A07["A07 Administradores /admin/admins"]
  A07 --> A08["A08 Form. administrador"]
```

### 2.4 Mockups (Milestone 1)

Mockup completo: [docs/mockup.pdf](docs/mockup.pdf). Telas em HTML5/CSS3:

| ID  | Tela                     | Mockup                                   |
| --- | ------------------------ | ---------------------------------------- |
| C01 | Home (com área de login) | [HTML](mockups-html/home.html)           |
| C06 | Montador de PC           | [HTML](mockups-html/montar-pc.html)      |
| A02 | Produtos e serviços      | [HTML](mockups-html/admin-produtos.html) |

### 2.5 Funcionalidade própria: compatibilidade e IA

- **Verificação de compatibilidade (implementada).** A função `analyzeCompatibility(parts)` (`frontend/src/utils/compatibility.js`) aplica regras sobre as `specs` das peças e devolve `incomplete`, `ok`, `warning` ou `error`, com a lista de problemas:
  - erro: socket CPU ≠ placa-mãe; tipo de RAM não suportado; formato da placa-mãe não cabe no gabinete; placa de vídeo maior que o gabinete; fonte abaixo do consumo estimado (TDP da CPU + TDP da GPU + 100 W);
  - aviso: fonte abaixo de 1,2 × o consumo estimado.
- **Assistente de IA (WebMCP).** Em navegadores com [WebMCP](https://developer.chrome.com/docs/ai/webmcp), a página registra ferramentas (buscar produtos, checar montagem, sugerir peças, gerenciar carrinho, e, para administradores, estoque e produtos). O agente usa as mesmas regras da interface, nunca paga nem faz login, e ações arriscadas pedem aprovação do usuário. Navegadores sem WebMCP ignoram o módulo. Detalhes em [`frontend/src/webmcp/README.md`](frontend/src/webmcp/README.md).

### 2.6 Informações salvas no servidor (MongoDB)

- **users:** id, tipo (`user` | `admin`), nome, username (admin), e-mail (único), senha, telefone, endereço (rua, número, cidade, CEP).
- **products:** id, nome, tipo (`product` | `service`), categoria, marca, foto, descrição, preço, preço anterior (oferta), estoque (`null` em serviços), quantidade vendida, specs.
- **carts:** cliente e itens (produto, quantidade).
- **orders:** itens (nome e preço no momento da compra), total, data, últimos 4 dígitos do cartão, endereço, status.
- **builds:** cliente, nome, peças escolhidas por categoria e total.

---

## 3. Comentários sobre o código

- Funções e arquivos do backend documentados com JSDoc (`@file`, `@param`, `@returns`); comentários no frontend explicam o motivo das decisões (ex.: ids sempre string, rollback no checkout).
- Estilo padronizado: Prettier no backend (`npm run format`) e ESLint no frontend (`npm run lint`, sem erros).
- Organização:

```
.
├── backend/            API Express + Mongoose (src/server.js, crud.js, routes/checkout.js, models, seed.js)
├── frontend/
│   ├── src/pages/      telas (Home, Catalog, Cart, Builder, Admin*...)
│   ├── src/components/ componentes reutilizáveis
│   ├── src/contexts/   autenticação e carrinho
│   ├── src/api/        chamadas à API REST
│   ├── src/utils/      regras (compatibilidade, checkout, filtros, validações)
│   ├── src/webmcp/     ferramentas para agentes de IA
│   └── src/seed.json   dados iniciais
├── mockups-html/       mockups do Milestone 1
└── docs/               mockup em PDF
```

## 4. Plano de testes

1. **Testes automatizados (frontend):** Vitest + React Testing Library + user-event, com verificação de acessibilidade (axe). Cobrem APIs (com `fetch` simulado), páginas, contextos, utilitários, regras de compatibilidade e checkout, e ferramentas WebMCP.
2. **Roteiro manual** (com backend e MongoDB rodando):

| #   | Fluxo                     | Passos                                                               | Resultado esperado                                                |
| --- | ------------------------- | -------------------------------------------------------------------- | ----------------------------------------------------------------- |
| T1  | Cadastro e login          | Criar conta em `/signup`, sair e entrar; recarregar a página         | Sessão mantida; dados salvos no servidor                          |
| T2  | Catálogo                  | Filtrar por categoria/preço/marca, ordenar, abrir um produto         | Lista e detalhe corretos                                          |
| T3  | Carrinho                  | Adicionar itens, alterar quantidade, remover, esvaziar               | Carrinho persiste após recarregar; só esvazia por ação do cliente |
| T4  | Pagamento                 | Pagar com qualquer cartão                                            | Pedido criado, carrinho vazio, estoque −qtd, vendidos +qtd        |
| T5  | Estoque insuficiente      | Comprar mais que o estoque                                           | Erro 409 e nenhum dado alterado                                   |
| T6  | Montador de PC            | Escolher CPU AM5 + placa LGA1700; depois corrigir                    | Erro com ícone e texto; depois "compatível" e botão habilitado    |
| T7  | Montagem no carrinho      | Montagem válida + serviço de montagem, adicionar ao carrinho e pagar | Todas as peças no carrinho; estoque atualizado                    |
| T8  | Minha conta               | Editar endereço, ver pedidos, salvar e carregar montagem             | Dados atualizados                                                 |
| T9  | Admin: produtos           | Criar, editar, alterar estoque e excluir produto                     | Mudanças refletidas no catálogo                                   |
| T10 | Admin: clientes/admins    | Criar, editar e excluir; tentar excluir `admin`                      | Exclusão do `admin` bloqueada (403)                               |
| T11 | Proteção de rotas         | Acessar `/admin` como cliente e `/cart` sem login                    | Redirecionamento                                                  |
| T12 | Acessibilidade/responsivo | Fluxo de compra só pelo teclado; telas em 1440 px e 390 px           | Foco visível, sem rolagem horizontal                              |

3. **API:** testar os endpoints (`/users`, `/products`, `/carts`, `/orders`, `/builds`, `/checkout`) com Postman ou `curl`.

## 5. Resultados dos testes

**Testes automatizados** (`npm run test:run` em `frontend/`):

```
Test Files  49 passed (49)
     Tests  612 passed (612)
```

- `npm run lint`: sem erros.
- `npm run build`: build de produção gerado com sucesso em `frontend/dist` (com `index.html`).

**Roteiro manual (T1 a T12) e testes da API com Postman:** os fluxos T1 a T11 têm cobertura automatizada nas páginas/contextos/utilitários (`Catalog`, `Cart`, `Checkout`, `Builder`, `Account`, `Admin*`, `RequireAuth`, `compatibility`, `checkout`). A execução manual completa contra o backend real, com marcação passou/falhou por item, deve ser registrada nesta tabela pelo grupo:

| #      | Resultado     |
| ------ | ------------- |
| T1–T12 | _a preencher_ |

## 6. Procedimentos de build

**Pré-requisitos:** [Node.js](https://nodejs.org/) 18+ (LTS), npm e [Docker](https://www.docker.com/) (para o MongoDB).

**1. Clonar o repositório**

```bash
git clone https://github.com/brunorjanini/scc0219_hardwarehub
cd scc0219_hardwarehub
```

**2. Backend (terminal 1)**

```bash
cd backend
cp .env.example .env          # Windows: copy .env.example .env
docker compose up -d          # MongoDB (27017) e mongo-express (http://localhost:8081)
npm install
npm run seed                  # inicializa o banco com ../frontend/src/seed.json (APAGA os dados atuais)
npm run dev                   # API em http://localhost:3000
```

Sem Docker: crie um cluster gratuito no MongoDB Atlas e coloque a string de conexão em `MONGODB_URI` no `.env`.

**3. Frontend (terminal 2)**

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

Se a API estiver em outro endereço, crie `frontend/.env` com `VITE_API_URL=http://host:porta`.

**4. Build de produção (opcional)**

```bash
cd frontend
npm run build                 # gera frontend/dist (com index.html)
npm run preview               # serve o build localmente
```

**5. Testes**

```bash
cd frontend
npm run test:run              # testes automatizados
npm run test:a11y             # testes de acessibilidade
npm run lint
```

Para restaurar os dados iniciais, rode `npm run seed` novamente em `backend/`.

**Mockups do Milestone 1:** abra `mockups-html/home.html` em um navegador.

## 7. Problemas

- Sem autenticação no servidor e com **senhas em texto puro**, conforme combinado com o professor (ver `backend/README.md`). Em produção seria necessário usar hash de senha e tokens.
- O WebMCP é experimental e só funciona em navegadores que o suportam (ex.: Chrome com a flag `enable-webmcp-testing`).
- A análise de compatibilidade é baseada em regras (não usa um modelo de IA externo).
- Os testes manuais contra o backend real ainda precisam ser registrados na seção 5.

## 8. Comentários

Sem comentários.
