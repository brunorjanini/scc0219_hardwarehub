# WebMCP: the store for in-browser AI agents

This folder lets an AI agent that lives **inside the browser** use the open
HardwareHub page: search products, check PC builds, fill the cart, and (for
administrators) manage stock. It uses [WebMCP](https://developer.chrome.com/docs/ai/webmcp),
a proposed web standard where the page itself registers tools with
`document.modelContext.registerTool()`.

> WebMCP is experimental and may change. Browsers without it ignore this
> module completely: its code is not even downloaded (`LazyWebMCP.jsx`).

## How it differs from the `mcp/` server

|                | `mcp/` (MCP server)                    | `webmcp/` (this folder)                  |
| -------------- | -------------------------------------- | ---------------------------------------- |
| Runs           | Node process, talks to the REST API    | Inside the web page                      |
| Client         | Claude Desktop, Claude Code, Cursor... | An agent in the browser                  |
| Acts as        | A fixed user id from the config        | Whoever is logged in on the page         |
| Screen updates | After reloading the page               | Immediately (cart badge, lists, Builder) |

Both reuse the same rules (`utils/`), so they agree on prices, stock and
compatibility.

## Files

```
src/webmcp/
├── LazyWebMCP.jsx   Loads the module only when the browser has WebMCP (mounted in main.jsx)
├── WebMCP.jsx       Registers the tools of the current role; shows the panel and the approval dialog
├── AgentPanel.jsx   "Assistente de IA" button: activity log, visible-mode switch, Parar
├── modelContext.js  The only code that touches document.modelContext; logs every call
├── errors.js        ToolError, StoppedError + conversion of any error into a readable message
├── input.js         Strict validation of tool input
├── views.js         Shapes products, cart, orders and users for the agent (no passwords)
├── ui/
│   ├── driver.js    Cursor, highlight, caption; clicks and types on the real page
│   ├── activity.js  Observable log of calls + the visible-mode preference
│   └── agent.css    Styles of the cursor, caption and panel
└── tools/
    ├── index.js     Which tools each role gets
    ├── flows.js     Visible flows: the same actions done through the page's buttons
    ├── session.js   get_session, open_page
    ├── catalog.js   search_products, get_product, list_categories, list_brands
    ├── builder.js   check_build, suggest_parts, open_build_in_builder
    ├── cart.js      get_cart, add_to_cart, update_cart_item, clear_cart, add_build_to_cart
    ├── account.js   save_build, list_saved_builds, list_my_orders, get_order
    └── admin.js     dashboard_stats, list_low_stock, update_stock, create_product,
                     update_product, delete_product, list_users
```

## Visible mode

With visible mode on (the default; the panel has a switch) the assistant uses the
page like a person: a cursor glides to each button, the element is highlighted, a
caption says what is happening, and the real button is pressed or the real field typed in.

| Tool                    | What it does on screen                                                                  |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `search_products`       | Fills the catalog filters, presses "Aplicar filtros", picks the order                   |
| `open_page`             | Clicks the link in the header                                                           |
| `add_to_cart`           | Opens each product page, types the quantity, presses "Adicionar ao carrinho"            |
| `update_cart_item`      | Types the quantity in the cart row, or presses "Remover"                                |
| `clear_cart`            | After the user approves, presses "Esvaziar carrinho" and confirms                       |
| `open_build_in_builder` | Opens each slot and presses "Escolher" on the part                                      |
| `add_build_to_cart`     | Fills the Builder, ticks the assembly box, presses "Adicionar configuração ao carrinho" |
| `update_stock`          | Types in the stock field of the admin list and presses "Salvar estoque"                 |

Rules every flow follows (`tools/flows.js`):

- **Validate first.** Stock, limits and compatibility are checked before the first click,
  so a refusal changes nothing and costs no animation.
- **Fall back, never fail.** Elements are found by accessible name (the same names a screen
  reader announces). If one is missing, the flow answers `false` before clicking and the tool
  does the action directly.
- **Never twice.** After the final button is pressed a flow either confirms the result or
  throws; it never answers `false`, so the tool cannot repeat the action.
- **One at a time.** Flows are queued: there is a single cursor and a single page.
- **The user is in charge.** "Parar" (in the caption and in the panel) cancels the running
  call; the agent receives "A ação foi interrompida pelo usuário.". Reduced-motion settings are respected.

Turn it off in the panel and tools act directly (same results, no animation). Pauses are
the `DEFAULTS` of `ui/driver.js`.

## Tools by role

The set changes when the user logs in or out.

| Role          | Tools                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Visitor       | get_session, open_page, search_products, get_product, list_categories, list_brands, check_build, suggest_parts, open_build_in_builder                   |
| Client        | everything above, plus get_cart, add_to_cart, update_cart_item, clear_cart, add_build_to_cart, save_build, list_saved_builds, list_my_orders, get_order |
| Administrator | get_session, open_page, search_products, get_product, list_categories, list_brands, plus the seven admin tools listed above                             |

## Design decisions

- **One rule layer.** Tools call the same `api/*`, `utils/*` and `CartContext`
  the pages use. An agent cannot do anything a user could not do on screen.
- **The agent never pays or logs in.** `open_page` can show the payment page,
  but the user reviews the order and pays. There is no login tool.
- **The user approves risky actions.** `clear_cart` and `delete_product`
  open the site's own confirmation dialog and wait. They are also annotated
  `consequentialHint`. If the user declines, the tool answers `false`, not an error.
- **Same-origin only.** Tools are registered without `exposedTo`, so other
  origins embedded in the page cannot call them (the default `tools`
  permissions policy is `self`).
- **No passwords, ever.** `views.js` is the only exit for data; `userView`
  drops the password field.
- **Strict inputs, helpful errors.** The JSON Schema is only a hint to the
  agent, so `input.js` validates again and every error says what to fix.
  No `outputSchema` is declared: a mismatch would turn good results into errors.
- **The screen follows the agent.** In visible mode the assistant presses the real
  buttons (see above). In direct mode searches open the catalog with the same filters,
  builds open in the Builder, and product changes reload open lists (`utils/dataChanged.js`).

## Changes to existing files

| File                      | Change                                                                |
| ------------------------- | --------------------------------------------------------------------- |
| `main.jsx`                | Mounts `<WebMCP router={router} />` inside the providers              |
| `pages/Builder.jsx`       | Also applies `location.state.openBuild` when the page is already open |
| `hooks/usePagedList.js`   | Reloads a list when `hardwarehub:data-changed` fires                  |
| `pages/AdminProducts.jsx` | The row stock input follows `product.stock` when the list reloads     |

## Trying it in Chrome

1. Open `chrome://flags/#enable-webmcp-testing`, set it to **Enabled** and relaunch Chrome
   (or join the origin trial, available from Chrome 149).
2. Start the backend and the frontend, open the site and log in.
3. Inspect the registered tools in Chrome DevTools (Application panel, WebMCP).
4. Talk to the tools with an agent. Chrome provides two test extensions:
   - **Model Context Tool Inspector** (Chrome Web Store): paste a Gemini API key and use natural language.
   - **Example Agentic Chrome Extension** (`GoogleChromeLabs/webmcp-extension`): runs a small local
     Node server and supports OpenAI, Google and Anthropic keys.

Note: both extensions are separate from Gemini in Chrome. A built-in assistant
only sees these tools if that product implements WebMCP.

## Adding a tool

1. Add an object `{ name, title, description, inputSchema, annotations, execute(input, ctx, extra) }`
   to the right file in `tools/` and to the array exported there.
2. Validate input with `input.js` and throw `ToolError` with a message that says what to fix.
3. Return plain, JSON-serializable data built with `views.js`.
4. For irreversible actions, call `ctx.approve({ title, lines, confirmLabel, signal: extra.signal })`
   and use the `CONSEQUENTIAL` annotations.
5. Add a test in `WebMCP.test.jsx` (the `agent.call(name, input)` helper calls it like an agent would).

## Tests

```bash
npm run test:run -- src/webmcp
```

`test/webmcp.jsx` fakes `document.modelContext` and mounts the real app, so the
tests cover tool, API, context and screen together.
