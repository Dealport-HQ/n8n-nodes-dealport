# n8n-nodes-dealport

Official [n8n](https://n8n.io) community node and **AI Agent Tool** (`usableAsTool: true`) for **[Dealport](https://dealport.com)**: the SMB knowledge layer for agents and humans across **28M+ US private companies**, the commercial buildings they own, and the verified human principals behind them, with primary public-filing citations.

- **Zero runtime dependencies** (uses n8n's native `httpRequestWithAuthentication` transport)
- **1-click AI Agent Tool** (`usableAsTool: true` in `INodeTypeDescription`) so n8n's **AI Agent** node can call Dealport directly
- **Pay-as-you-go USD balance:** Every new Dealport account starts with a **$5.00 free USD balance** at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys)

---

## Installation

### n8n Cloud & Self-Hosted UI (Community Nodes)

1. Open your n8n instance and go to **Settings -> Community Nodes**.
2. Click **Install a community node**.
3. Enter **`n8n-nodes-dealport`**, check the confirmation box, and click **Install**.

### CLI / Docker Custom Build

```bash
npm install n8n-nodes-dealport
```

---

## Credentials Setup (`Dealport API`)

1. Sign in at [app.dealport.com/connect?tab=keys](https://app.dealport.com/connect?tab=keys) and create a workspace API key (`dp_live_...`).
2. In n8n, create a new **Dealport API** credential:
   - **API Key:** `dp_live_...`
   - **Base URL:** `https://app.dealport.com` (default; restricted to trusted HTTPS `dealport.com` hosts)
3. Click **Save** -> n8n verifies your key via `GET /api/v1/balance` for **$0.00**.

---

## Resources & Operations

### 1. `Company`
| Operation | Endpoint | Rate (USD) |
| --- | --- | --- |
| **Preview Market ($0.00)** | `POST /api/v1/companies/preview` | **$0.00** (matching count + up to 5 sample companies) |
| **Search Companies ($0.01/Record)** | `GET /api/v1/companies` | **$0.01** / Record (`$0.00` repeat within 30 days) |
| **Get Record ($0.01)** | `GET /api/v1/records/{id}` (+ optional `/evidence`) | **$0.01** (`$0.00` repeat within 30 days; `/evidence` is `$0.00`) |
| **Match Company List ($0.00)** | `POST /api/v1/companies/match` | **$0.00** (`$0.05`/company/month if weekly watch enabled) |
| **Fetch Website Pages** | `POST /api/v1/pages` | **$0.00** cached (30d) / **$0.01** live fetch |
| **Deep Research Company ($0.50)** | `POST /api/v1/research` (+ optional poll `GET /api/v1/research/{id}`) | **$0.50** (`$0.00` repeat within 30 days; polling is `$0.00`) |

### 2. `Building`
| Operation | Endpoint | Rate (USD) |
| --- | --- | --- |
| **Search Commercial Buildings ($0.01/Record)** | `GET /api/v1/buildings` | **$0.01** / Record (`$0.00` repeat within 30 days) |
| **Research NYC Building Owners ($0.05/Owner)** | `POST /api/v1/buildings/owners` | **$0.00** free quote (`confirmMaxUsd = 0`) / **$0.05** per distinct owner with `confirm_max_usd` cap |

### 3. `Owner & Contact`
| Operation | Endpoint | Rate (USD) |
| --- | --- | --- |
| **Find Verified Owner ($0.09/Hit, $0.00 Miss)** | `POST /api/v1/owners` | **$0.09** per verified phone/email hit (`$0.00` on miss or 30d repeat) |
| **Find Contact by Role ($0.09/Hit, $0.00 Miss)** | `POST /api/v1/contacts` | **$0.09** per verified phone/email hit (`$0.00` on miss or 30d repeat) |

### 4. `Project & Blocklist`
| Operation | Endpoint | Rate (USD) |
| --- | --- | --- |
| **Annotate Companies ($0.00)** | `POST /api/v1/annotations` | **$0.00** (save 0-100 scores, verdicts, rationales, and custom fields into a Dealport `Project`) |
| **Add to Blocklist ($0.00)** | `POST /api/v1/blocklist` | **$0.00** (exclude NDA, portfolio, CRM, or passed-deal domains/companies) |
| **List Blocklist ($0.00)** | `GET /api/v1/blocklist` | **$0.00** |

### 5. `Account`
| Operation | Endpoint | Rate (USD) |
| --- | --- | --- |
| **Get Balance ($0.00)** | `GET /api/v1/balance` | **$0.00** (available USD balance, monthly spend caps, key scopes, and per-action rates) |

---

## Using Dealport Inside n8n's AI Agent Node

Because `Dealport` sets `usableAsTool: true`:
1. Add an **AI Agent** node to your n8n canvas.
2. Click the **+** connector on the **Tool** port and choose **Dealport**.
3. Pick an operation (for example `Preview Market ($0.00)`, `Search Companies ($0.01/Record)`, or `Find Verified Owner ($0.09/Hit, $0.00 Miss)`) and toggle **$fromAI(...)** on parameters you want the agent to fill dynamically.

---

## Two Ways to Use Dealport

1. **API (Pro) - Pay as you go:** No subscription; new accounts start with a **$5.00 free balance** and pay per action in plain USD.
2. **Enterprise - Dealport runs it for you:** Dealport's team runs origination end-to-end (searches, Playbooks, custom domains, campaigns, pipeline, and CRM sync). Talk to Dealport at [dealport.com](https://dealport.com).

## Development

```bash
npm install
npm test
npm pack --dry-run
```

## Links

- **Documentation:** [dealport.com/docs](https://dealport.com/docs)
- **OpenAPI 3.1 Spec:** [app.dealport.com/openapi/v1.json](https://app.dealport.com/openapi/v1.json)
- **AI Bootstrap (`llms.txt`):** [app.dealport.com/llms.txt](https://app.dealport.com/llms.txt)
- **CLI, SDKs & MCP:** [github.com/Dealport-HQ/dealport](https://github.com/Dealport-HQ/dealport)

## License

[MIT](./LICENSE)
