'use strict';

const assert = require('node:assert/strict');
const { existsSync, readdirSync, readFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { join, relative, resolve } = require('node:path');
const { after, before, describe, it } = require('node:test');

const { Expression, NodeApiError, NodeOperationError } = require('n8n-workflow');
const { DealportApi } = require('../dist/credentials/DealportApi.credentials.js');
const {
  DEFAULT_DEALPORT_BASE_URL,
  resolveDealportBaseUrl,
} = require('../dist/credentials/dealportBaseUrl.js');
const { Dealport } = require('../dist/nodes/Dealport/Dealport.node.js');

const REPO_ROOT = resolve(__dirname, '..');
const SAMPLE_UUID_1 = '11111111-2222-3333-4444-555555555555';
const SAMPLE_UUID_2 = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const RESEARCH_UUID = '99999999-8888-7777-6666-555555555555';
let defaultMockServerUrl;

function buildParameterDefaults(nodeDescription) {
  const defaults = {};
  for (const prop of nodeDescription.properties) {
    if (!(prop.name in defaults)) {
      defaults[prop.name] = prop.default;
    }
  }
  return defaults;
}

function createMockExecuteContext({
  parameters,
  items = [{ json: {} }],
  credentials,
  continueOnFail = false,
  nodeDescription,
  mockServerUrl = defaultMockServerUrl,
  requestHandler,
}) {
  const defaults = buildParameterDefaults(nodeDescription);
  const credentialDef = new DealportApi();

  return {
    getInputData: () => items,
    continueOnFail: () => continueOnFail,
    getNode: () => ({
      id: 'node_dealport_1',
      name: 'Dealport',
      type: 'n8n-nodes-dealport.dealport',
      typeVersion: 1,
      position: [0, 0],
      parameters: Array.isArray(parameters) ? parameters[0] : parameters,
    }),
    getCredentials: async (typeName) => {
      assert.equal(typeName, 'dealportApi');
      return credentials;
    },
    getNodeParameter: (name, itemIndex, fallback) => {
      const paramSet = Array.isArray(parameters)
        ? (parameters[itemIndex] ?? parameters[0] ?? {})
        : (parameters ?? {});
      if (Object.prototype.hasOwnProperty.call(paramSet, name)) {
        return paramSet[name];
      }
      if (fallback !== undefined) {
        return fallback;
      }
      return defaults[name];
    },
    helpers: {
      httpRequestWithAuthentication:
        requestHandler ??
        async function (credName, requestOptions) {
          assert.equal(credName, 'dealportApi');
          assert.equal(credentialDef.authenticate.type, 'generic');

          const urlObj = new URL(requestOptions.url);
          if (mockServerUrl) {
            const expectedOrigin = credentials.baseUrl ?? DEFAULT_DEALPORT_BASE_URL;
            assert.equal(urlObj.origin, expectedOrigin);
            const target = new URL(mockServerUrl);
            urlObj.protocol = target.protocol;
            urlObj.hostname = target.hostname;
            urlObj.port = target.port;
          }
          if (requestOptions.qs && typeof requestOptions.qs === 'object') {
          for (const [k, v] of Object.entries(requestOptions.qs)) {
            if (v !== undefined && v !== null) {
              urlObj.searchParams.set(k, String(v));
            }
          }
        }

        const headers = {
          ...(requestOptions.headers ?? {}),
          Authorization: `Bearer ${credentials.apiKey}`,
        };
        let bodyPayload;
        if (requestOptions.body !== undefined) {
          headers['Content-Type'] = 'application/json';
          bodyPayload = JSON.stringify(requestOptions.body);
        }

        const res = await fetch(urlObj, {
          method: requestOptions.method ?? 'GET',
          headers,
          body: bodyPayload,
        });
        const rawText = await res.text();
        const parsed = rawText ? JSON.parse(rawText) : {};

        if (!res.ok) {
          const err = new Error(parsed.message || `HTTP ${res.status}`);
          err.statusCode = res.status;
          err.httpCode = String(res.status);
          err.response = { status: res.status, data: parsed };
          throw err;
        }
        return parsed;
      },
    },
  };
}

describe('n8n-nodes-dealport community package & execution suite', () => {
  let server;
  let mockServerUrl;
  const baseUrl = DEFAULT_DEALPORT_BASE_URL;
  let requests = [];
  let researchPolls = 0;

  before(async () => {
    server = createServer(async (req, res) => {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const rawBody = Buffer.concat(chunks).toString('utf8');
      const parsedBody = rawBody ? JSON.parse(rawBody) : null;
      const url = new URL(req.url || '/', 'http://127.0.0.1');

      requests.push({
        method: req.method,
        pathname: url.pathname,
        query: Object.fromEntries(url.searchParams.entries()),
        auth: req.headers.authorization || null,
        userAgent: req.headers['user-agent'] || null,
        body: parsedBody,
      });

      const send = (status, payload) => {
        res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
        res.end(JSON.stringify(payload));
      };

      const auth = req.headers.authorization || '';
      if (!auth.startsWith('Bearer dp_')) {
        return send(401, { error: 'unauthorized', message: 'Missing active API key.' });
      }
      if (auth === 'Bearer dp_depleted_key') {
        return send(402, {
          error: 'insufficient_balance',
          message: 'Top up your USD balance at https://app.dealport.com/settings/billing.',
          balance_usd: 0,
          needed_usd: 0.09,
        });
      }

      if (url.pathname === '/api/v1/balance' && req.method === 'GET') {
        return send(200, {
          data: {
            billing: 'pay_as_you_go',
            balance_usd: 5.0,
            available_usd: 4.85,
            key_scopes: ['read', 'watch', 'owners', 'avery', 'blocklist'],
            action_rates_usd: {
              preview_companies: 0,
              record: 0.01,
              owner_hit: 0.09,
              owner_miss: 0,
              playbook_check: 0.05,
              watch_monthly: 0.05,
              research: 0.5,
              avery_email: 0.02,
              avery_warm_yes: 25.0,
            },
          },
        });
      }

      if (url.pathname === '/api/v1/companies/preview' && req.method === 'POST') {
        return send(200, {
          matching_count: 1420,
          matching_count_more: false,
          sample: [
            {
              id: SAMPLE_UUID_1,
              name: 'Buckeye Climate Control LLC',
              city: 'Columbus',
              state: 'OH',
              independent: true,
            },
          ],
          cost_usd: 0,
          remaining_balance_usd: 4.85,
        });
      }

      if (url.pathname === '/api/v1/companies' && req.method === 'GET') {
        return send(200, {
          data: [
            { id: SAMPLE_UUID_1, name: 'Buckeye Climate Control LLC', state: 'OH' },
            { id: SAMPLE_UUID_2, name: 'Scioto Mechanical Group Inc', state: 'OH' },
          ],
          next_cursor: '25',
        });
      }

      if (url.pathname === `/api/v1/records/${SAMPLE_UUID_1}/evidence` && req.method === 'GET') {
        return send(200, {
          data: {
            schemaVersion: 1,
            evidence: [{ id: 'ev_1', statement: 'Ohio Contractor License #HV-44812', basis: 'filed' }],
          },
        });
      }

      if (url.pathname.startsWith('/api/v1/records/') && req.method === 'GET') {
        const id = decodeURIComponent(url.pathname.slice('/api/v1/records/'.length));
        return send(200, {
          data: {
            id,
            kind: 'company',
            name: 'Buckeye Climate Control LLC',
            facts: [{ kind: 'revenue', value: 6200000, basis: 'filed' }],
            people: [{ name: 'Martin Kowalski', role: 'President', owner: true }],
            identifiers: [{ type: 'NAICS', values: ['238220'] }],
            sources: [{ name: 'Ohio Secretary of State' }],
          },
          cost_usd: 0.01,
          remaining_balance_usd: 4.84,
        });
      }

      if (url.pathname === '/api/v1/companies/match' && req.method === 'POST') {
        return send(200, {
          data: {
            matched_count: 1,
            unmatched_count: 0,
            matched_company_ids: [SAMPLE_UUID_1],
            cost_usd: parsedBody?.watch ? 0.05 : 0,
          },
        });
      }

      if (url.pathname === '/api/v1/pages' && req.method === 'POST') {
        return send(200, {
          data: {
            count: 2,
            cached_count: 1,
            live_fetched_count: parsedBody?.force_refresh ? 2 : 1,
            items: [{ company_id: SAMPLE_UUID_1, domain: 'buckeyeclimate.example' }],
          },
          cost_usd: 0.01,
        });
      }

      if (url.pathname === '/api/v1/research' && req.method === 'POST') {
        researchPolls = 0;
        return send(202, {
          data: {
            research_id: RESEARCH_UUID,
            company: { id: parsedBody?.company_id, name: 'Buckeye Climate Control LLC' },
            status: 'running',
            fields: {},
            sources: [],
          },
        });
      }

      if (url.pathname === `/api/v1/research/${RESEARCH_UUID}` && req.method === 'GET') {
        researchPolls += 1;
        const done = researchPolls >= 2;
        return send(200, {
          data: {
            research_id: RESEARCH_UUID,
            company: { id: SAMPLE_UUID_1, name: 'Buckeye Climate Control LLC' },
            status: done ? 'done' : 'running',
            fields: done ? { owner_name: { value: 'Martin Kowalski', status: 'found' } } : {},
            sources: done ? [{ n: 1, title: 'Ohio SOS' }] : [],
          },
        });
      }

      if (url.pathname === '/api/v1/buildings' && req.method === 'GET') {
        return send(200, {
          data: [
            {
              bbl: '3012340056',
              borough: url.searchParams.get('borough'),
              address: '412 Atlantic Avenue',
              residential_units: 36,
            },
          ],
          next_cursor: null,
        });
      }

      if (url.pathname === '/api/v1/buildings/owners' && req.method === 'POST') {
        const quotedOnly = parsedBody?.confirm_max_usd === undefined;
        return send(quotedOnly ? 200 : 202, {
          data: {
            bbl_count: parsedBody?.bbls?.length ?? 0,
            quoted_only: quotedOnly,
            total_usd: 0.1,
            cost_usd: quotedOnly ? 0 : 0.1,
          },
        });
      }

      if ((url.pathname === '/api/v1/owners' || url.pathname === '/api/v1/contacts') && req.method === 'POST') {
        return send(200, {
          company: { id: parsedBody?.company_id, name: 'Buckeye Climate Control LLC' },
          person: {
            name: parsedBody?.person || 'Martin Kowalski',
            role: parsedBody?.role || 'President',
          },
          phone: '+16145550199',
          email: 'mkowalski@buckeyeclimate.example',
          cost_usd: 0.09,
          remaining_balance_usd: 4.75,
        });
      }

      if (url.pathname === '/api/v1/annotations' && req.method === 'POST') {
        return send(200, {
          data: {
            updated_count: Array.isArray(parsedBody?.items) ? parsedBody.items.length : 1,
            board_url: 'https://app.dealport.com/projects',
          },
        });
      }

      if (url.pathname === '/api/v1/blocklist') {
        if (req.method === 'POST') {
          return send(200, {
            data: {
              ok: true,
              added: parsedBody?.entries?.length ?? 0,
              default_reason: parsedBody?.default_reason ?? 'manual',
            },
          });
        }
        if (req.method === 'GET') {
          return send(200, {
            data: {
              count: 2,
              entries: [
                { id: 'bl_1', domain: 'portfoliofirm.example', reason: 'portfolio' },
                { id: 'bl_2', domain: 'ndatarget.example', reason: 'nda' },
              ],
            },
          });
        }
      }

      return send(404, { error: 'not_found', message: `Unhandled ${req.method} ${url.pathname}` });
    });

    await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
    mockServerUrl = `http://127.0.0.1:${server.address().port}`;
    defaultMockServerUrl = mockServerUrl;
  });

  after(async () => {
    defaultMockServerUrl = undefined;
    if (server) {
      await new Promise((resolveClose) => server.close(resolveClose));
    }
  });

  it('validates package.json, compiled dist layout, DealportApi credential, and AI Agent usableAsTool metadata', () => {
    const pkg = JSON.parse(readFileSync(join(REPO_ROOT, 'package.json'), 'utf8'));
    assert.equal(pkg.name, 'n8n-nodes-dealport');
    assert.equal(pkg.version, '0.1.0');
    assert.equal(pkg.license, 'MIT');
    assert.equal(pkg.homepage, 'https://dealport.com/docs');
    assert.equal(pkg.repository.url, 'git+https://github.com/Dealport-HQ/n8n-nodes-dealport.git');
    assert.equal(pkg.keywords.includes('n8n-community-node-package'), true);
    assert.equal(pkg.dependencies, undefined, 'Must have zero runtime dependencies');
    assert.deepEqual(pkg.files, ['dist']);
    assert.equal(pkg.n8n.n8nNodesApiVersion, 1);
    assert.deepEqual(pkg.n8n.credentials, ['dist/credentials/DealportApi.credentials.js']);
    assert.deepEqual(pkg.n8n.nodes, ['dist/nodes/Dealport/Dealport.node.js']);

    for (const requiredDistFile of [
      'dist/credentials/DealportApi.credentials.js',
      'dist/nodes/Dealport/Dealport.node.js',
      'dist/nodes/Dealport/dealport.svg',
      'dist/nodes/Dealport/Dealport.node.json',
    ]) {
      assert.equal(
        existsSync(join(REPO_ROOT, requiredDistFile)),
        true,
        `Missing compiled dist artifact: ${requiredDistFile}`,
      );
    }

    const cred = new DealportApi();
    assert.equal(cred.name, 'dealportApi');
    assert.equal(cred.displayName, 'Dealport API');
    assert.equal(cred.documentationUrl, 'https://dealport.com/docs');
    const apiKeyProp = cred.properties.find((p) => p.name === 'apiKey');
    const baseUrlProp = cred.properties.find((p) => p.name === 'baseUrl');
    assert.equal(apiKeyProp.typeOptions.password, true);
    assert.equal(apiKeyProp.default, '');
    assert.equal(baseUrlProp.type, 'options');
    assert.equal(baseUrlProp.noDataExpression, true);
    assert.deepEqual(
      baseUrlProp.options.map((o) => o.value),
      ['https://app.dealport.com', 'https://api.dealport.com', 'https://staging.dealport.com'],
    );
    assert.equal(baseUrlProp.default, 'https://app.dealport.com');
    assert.equal(cred.authenticate.properties.headers.Authorization, '=Bearer {{$credentials.apiKey}}');
    assert.equal(cred.test.request.url, '/api/v1/balance');
    assert.equal(cred.test.request.method, 'GET');

    const node = new Dealport();
    assert.equal(node.description.name, 'dealport');
    assert.equal(node.description.displayName, 'Dealport');
    assert.equal(node.description.icon, 'file:dealport.svg');
    assert.equal(node.description.usableAsTool, true);
    assert.deepEqual(node.description.credentials, [{ name: 'dealportApi', required: true }]);

    const resourceProp = node.description.properties.find((p) => p.name === 'resource');
    assert.deepEqual(
      resourceProp.options.map((o) => o.value),
      ['company', 'building', 'ownerContact', 'projectBlocklist', 'account'],
    );
  });

  it('executes all 6 Company operations (Preview Market, Search Companies, Get Record + Evidence, Match List, Fetch Pages, Deep Research + Poll)', async () => {
    const node = new Dealport();
    const credentials = { apiKey: 'dp_live_n8n_test', baseUrl };

    // 1. Preview Market ($0.00)
    requests = [];
    const previewRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'previewMarket',
          state: 'oh',
          naics: '238220, 332710',
          q: 'Buckeye',
          keywords: 'chiller, boiler',
          minEmployees: 15,
          maxEmployees: 200,
          minRevenue: 2000000,
          maxRevenue: 25000000,
          independent: true,
          additionalFilters: {
            counties: 'Franklin, Delaware',
            licensed: true,
          },
        },
      }),
    );
    assert.equal(previewRes[0][0].json.matching_count, 1420);
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].pathname, '/api/v1/companies/preview');
    assert.equal(requests[0].auth, 'Bearer dp_live_n8n_test');
    assert.deepEqual(requests[0].body, {
      state: 'OH',
      naics: ['238220', '332710'],
      q: 'Buckeye',
      store_words: ['chiller', 'boiler'],
      min_employees: 15,
      max_employees: 200,
      min_revenue: 2000000,
      max_revenue: 25000000,
      independent: true,
      counties: ['Franklin', 'Delaware'],
      licensed: true,
    });

    // 2. Search Companies ($0.01/Record) - splits items by default & supports envelope mode
    requests = [];
    const searchItemsRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'searchCompanies',
          state: 'oh',
          naics: '238220',
          keywords: 'hvac',
          independent: true,
          limit: 10,
          cursor: '5',
        },
      }),
    );
    assert.equal(searchItemsRes[0].length, 2);
    assert.equal(searchItemsRes[0][0].json.id, SAMPLE_UUID_1);
    assert.equal(searchItemsRes[0][1].json.id, SAMPLE_UUID_2);
    assert.equal(requests[0].method, 'GET');
    assert.equal(requests[0].pathname, '/api/v1/companies');
    assert.deepEqual(requests[0].query, {
      state: 'OH',
      naics: '238220',
      store_words: 'hvac',
      independent: '1',
      limit: '10',
      cursor: '5',
    });

    const searchEnvRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'searchCompanies',
          state: 'OH',
          returnFullResponse: true,
        },
      }),
    );
    assert.equal(searchEnvRes[0].length, 1);
    assert.equal(searchEnvRes[0][0].json.next_cursor, '25');

    // 3. Get Record ($0.01) + optional primary filing evidence ($0.00)
    requests = [];
    const recWithEvRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'getRecord',
          recordId: SAMPLE_UUID_1,
          includeEvidence: true,
        },
      }),
    );
    assert.equal(requests.length, 2);
    assert.equal(requests[0].pathname, `/api/v1/records/${SAMPLE_UUID_1}`);
    assert.equal(requests[1].pathname, `/api/v1/records/${SAMPLE_UUID_1}/evidence`);
    assert.equal(recWithEvRes[0][0].json.data.name, 'Buckeye Climate Control LLC');
    assert.equal(recWithEvRes[0][0].json.evidence.evidence.length, 1);

    // 4. Match Company List ($0.00) - CSV and JSON modes
    requests = [];
    const matchRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'matchCompanyList',
          matchInputMode: 'csv',
          csv: 'name,domain\nBuckeye,buckeyeclimate.example',
          matchProjectName: 'Ohio Rollup',
          matchWatch: true,
        },
      }),
    );
    assert.equal(matchRes[0][0].json.data.matched_count, 1);
    assert.equal(requests[0].body.project_name, 'Ohio Rollup');
    assert.equal(requests[0].body.watch, true);

    // 5. Fetch Website Pages
    requests = [];
    const pagesRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'fetchPages',
          targets: `${SAMPLE_UUID_1}, buckeyeclimate.example`,
          paths: '/, /about',
          forceRefresh: true,
        },
      }),
    );
    assert.equal(pagesRes[0][0].json.data.count, 2);
    assert.deepEqual(requests[0].body, {
      company_ids: [SAMPLE_UUID_1],
      domains: ['buckeyeclimate.example'],
      paths: ['/', '/about'],
      force_refresh: true,
    });

    // 6. Deep Research Company ($0.50) with Wait for Completion polling
    requests = [];
    const researchRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'company',
          operation: 'deepResearch',
          researchCompanyId: SAMPLE_UUID_1,
          waitForCompletion: true,
          pollIntervalMs: 20,
          maxWaitSeconds: 5,
        },
      }),
    );
    assert.equal(researchRes[0][0].json.data.status, 'done');
    assert.equal(researchRes[0][0].json.data.fields.owner_name.value, 'Martin Kowalski');
    assert.equal(requests[0].method, 'POST');
    assert.equal(requests[0].pathname, '/api/v1/research');
    assert.ok(
      requests.filter((r) => r.method === 'GET' && r.pathname === `/api/v1/research/${RESEARCH_UUID}`)
        .length >= 2,
    );
  });

  it('executes Building, Owner & Contact, Project & Blocklist, and Account operations + safety caps & error modes', async () => {
    const node = new Dealport();
    const credentials = { apiKey: 'dp_live_n8n_test', baseUrl };

    // Building: Search Commercial Buildings ($0.01/Record)
    requests = [];
    const bldgSearch = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'building',
          operation: 'searchBuildings',
          borough: 'BK',
          minUnits: 20,
          loanDueBy: 2027,
          loanHolder: 'bank',
          signal: 'rent_stabilized',
          buildingLimit: 15,
        },
      }),
    );
    assert.equal(bldgSearch[0][0].json.bbl, '3012340056');
    assert.deepEqual(requests[0].query, {
      borough: 'BK',
      min_units: '20',
      loan_due_by: '2027',
      loan_holder: 'bank',
      signal: 'rent_stabilized',
      limit: '15',
    });

    // Building: Research NYC Building Owners ($0.00 quote when confirmMaxUsd=0, $0.05/owner with cap)
    requests = [];
    const bldgQuote = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'building',
          operation: 'researchBuildingOwners',
          bbls: '3012340056, 1008350041',
          confirmMaxUsd: 0,
        },
      }),
    );
    assert.equal(bldgQuote[0][0].json.data.quoted_only, true);
    assert.equal(requests[0].body.confirm_max_usd, undefined);

    const bldgConfirmed = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'building',
          operation: 'researchBuildingOwners',
          bbls: '3012340056, 1008350041',
          confirmMaxUsd: 0.5,
          buildingProjectName: 'Brooklyn Multifamily',
        },
      }),
    );
    assert.equal(bldgConfirmed[0][0].json.data.quoted_only, false);
    assert.equal(requests[1].body.confirm_max_usd, 0.5);
    assert.equal(requests[1].body.project_name, 'Brooklyn Multifamily');

    // Owner & Contact: Find Verified Owner & Find Contact by Role ($0.09/hit)
    requests = [];
    const ownerRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'ownerContact',
          operation: 'findOwner',
          ownerCompanyId: SAMPLE_UUID_1,
        },
      }),
    );
    assert.equal(ownerRes[0][0].json.cost_usd, 0.09);
    assert.equal(requests[0].pathname, '/api/v1/owners');

    const contactRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'ownerContact',
          operation: 'findContact',
          ownerCompanyId: SAMPLE_UUID_1,
          contactRole: 'CFO',
          personName: 'Jane Kowalski',
        },
      }),
    );
    assert.equal(contactRes[0][0].json.person.role, 'CFO');
    assert.equal(requests[1].pathname, '/api/v1/contacts');
    assert.deepEqual(requests[1].body, {
      company_id: SAMPLE_UUID_1,
      person: 'Jane Kowalski',
      role: 'CFO',
    });

    // Project & Blocklist: Annotate Companies, Add to Blocklist, List Blocklist ($0.00)
    requests = [];
    const annotateRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'projectBlocklist',
          operation: 'annotateCompanies',
          annotationMode: 'single',
          annotateCompanyId: SAMPLE_UUID_1,
          score: 94,
          verdict: 'priority',
          rationale: 'Licensed commercial HVAC operator',
          customFieldsJson: '{"b2b":true,"techs":35}',
          annotateProjectName: 'Ohio HVAC',
        },
      }),
    );
    assert.equal(annotateRes[0][0].json.data.updated_count, 1);
    assert.deepEqual(requests[0].body, {
      company_id: SAMPLE_UUID_1,
      score: 94,
      verdict: 'priority',
      rationale: 'Licensed commercial HVAC operator',
      custom_fields: { b2b: true, techs: 35 },
      project_name: 'Ohio HVAC',
    });

    const addBlockRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'projectBlocklist',
          operation: 'addToBlocklist',
          blocklistEntries: 'portfoliofirm.example\nndatarget.example',
          blocklistReason: 'nda',
        },
      }),
    );
    assert.equal(addBlockRes[0][0].json.data.added, 2);
    assert.deepEqual(requests[1].body, {
      entries: ['portfoliofirm.example', 'ndatarget.example'],
      default_reason: 'nda',
    });

    const listBlockRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'projectBlocklist',
          operation: 'listBlocklist',
          listBlocklistReason: 'nda',
        },
      }),
    );
    assert.equal(listBlockRes[0].length, 2);
    assert.equal(listBlockRes[0][0].json.domain, 'portfoliofirm.example');
    assert.equal(requests[2].query.reason, 'nda');

    // Account: Get Balance ($0.00)
    const balanceRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials,
        parameters: {
          resource: 'account',
          operation: 'getBalance',
        },
      }),
    );
    assert.equal(balanceRes[0][0].json.available_usd, 4.85);
    assert.equal(balanceRes[0][0].json.action_rates_usd.owner_hit, 0.09);

    // Error handling: HTTP 402 throws NodeApiError when continueOnFail=false, returns error item when continueOnFail=true
    await assert.rejects(
      () =>
        node.execute.call(
          createMockExecuteContext({
            nodeDescription: node.description,
            credentials: { apiKey: 'dp_depleted_key', baseUrl },
            parameters: {
              resource: 'ownerContact',
              operation: 'findOwner',
              ownerCompanyId: SAMPLE_UUID_1,
            },
          }),
        ),
      (err) => err instanceof NodeApiError,
    );

    const continuedRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials: { apiKey: 'dp_depleted_key', baseUrl },
        continueOnFail: true,
        parameters: {
          resource: 'ownerContact',
          operation: 'findOwner',
          ownerCompanyId: SAMPLE_UUID_1,
        },
      }),
    );
    assert.match(continuedRes[0][0].json.error, /Top up your USD balance/);

    // Validation error throws NodeOperationError
    await assert.rejects(
      () =>
        node.execute.call(
          createMockExecuteContext({
            nodeDescription: node.description,
            credentials,
            parameters: {
              resource: 'company',
              operation: 'getRecord',
              recordId: '   ',
            },
          }),
        ),
      (err) => err instanceof NodeOperationError,
    );
  });

  it('enforces Dealport V4 vocabulary invariants across every repository and dist file', () => {
    const walk = (dir) => {
      const out = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === '.git' || entry.name === 'node_modules') continue;
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else out.push(full);
      }
      return out;
    };

    const exactForbidden = [['Deal', 'Port'].join(''), '\u2014'];
    const regexForbidden = [
      ['\\bcred', 'its?\\b'].join(''),
      ['\\bwal', 'lets?\\b'].join(''),
      ['\\bwater', 'falls?\\b'].join(''),
      ['\\bwatch', 'lists?\\b'].join(''),
      ['\\bdoss', 'iers?\\b'].join(''),
      ['\\binstan', 'tly\\b'].join(''),
      ['\\binbox', 'kit\\b'].join(''),
      ['\\bsc', 'out\\b'].join(''),
      ['\\bpel', 'ham\\b'].join(''),
      ['\\bfounding\\s+part', 'ner\\b'].join(''),
      ['\\byour\\s+(?:personal\\s+)?ai\\s+ag', 'ent\\b'].join(''),
      ['\\bsales\\s+b', 'ot\\b'].join(''),
      ['\\bguaran', 'tee(?:d|s)?\\b'].join(''),
      ['\\$0\\.', '25'].join(''),
    ].map((pat) => new RegExp(pat, 'i'));

    const files = walk(REPO_ROOT);
    assert.ok(files.length >= 10);

    for (const filePath of files) {
      const rel = relative(REPO_ROOT, filePath).replaceAll('\\', '/');
      if (rel === 'package-lock.json') continue;
      const content = readFileSync(filePath, 'utf8');
      for (const exact of exactForbidden) {
        assert.equal(
          content.includes(exact),
          false,
          `Forbidden sequence "${exact === '\u2014' ? 'em-dash' : exact}" found in ${rel}`,
        );
      }
      for (const regex of regexForbidden) {
        assert.equal(regex.test(content), false, `Forbidden retired V4 term (${regex}) in ${rel}`);
      }
    }
  });

  it('rejects untrusted Dealport baseUrl values and accepts trusted HTTPS dealport.com origins (DEAL2-2189)', async () => {
    const validCases = [
      ['https://app.dealport.com', 'https://app.dealport.com'],
      ['https://app.dealport.com/', 'https://app.dealport.com'],
      ['https://staging.dealport.com', 'https://staging.dealport.com'],
      ['https://api.dealport.com', 'https://api.dealport.com'],
      ['https://dealport.com', 'https://dealport.com'],
      ['https://app.dealport.com:443', 'https://app.dealport.com'],
      ['https://app.dealport.com:443/', 'https://app.dealport.com'],
      ['  HTTPS://APP.DEALPORT.COM/  ', 'https://app.dealport.com'],
      ['', 'https://app.dealport.com'],
      ['   ', 'https://app.dealport.com'],
      [undefined, 'https://app.dealport.com'],
      [null, 'https://app.dealport.com'],
    ];

    const invalidCases = [
      'http://app.dealport.com',
      'http://127.0.0.1',
      'http://127.0.0.1:8080',
      'https://127.0.0.1',
      'https://[::1]',
      'https://evil.example',
      'https://evildealport.com',
      'https://app.dealport.com.evil.com',
      'https://user:pass@app.dealport.com',
      'https://user@app.dealport.com',
      'https://@app.dealport.com',
      'https://app.dealport.com@evil.com',
      'https://app.dealport.com:8443',
      'https://app.dealport.com:0443',
      'https://app.dealport.com/api',
      'https://app.dealport.com?next=https://evil.example',
      'https://app.dealport.com#frag',
      'https://app.dealport.com.',
      'https://.dealport.com',
      'https://-app.dealport.com',
      'https://app-.dealport.com',
      'https://a..dealport.com',
      'https://app.deal\tport.com',
      'https://app.deal\nport.com',
      '///',
      'not-a-url',
      123,
      {},
    ];

    const cred = new DealportApi();
    assert.equal(cred.test.request.baseURL.startsWith('={{'), true);
    const testBaseUrlExpr = cred.test.request.baseURL.slice(1);
    const node = new Dealport();

    for (const [input, expected] of validCases) {
      assert.equal(resolveDealportBaseUrl(input), expected, `Expected valid baseUrl: ${input}`);
      assert.equal(
        Expression.resolveWithoutWorkflow(testBaseUrlExpr, { $credentials: { baseUrl: input } }),
        expected,
        `Expected credential test expression to resolve valid baseUrl: ${input}`,
      );

      let seenUrl;
      await node.execute.call(
        createMockExecuteContext({
          nodeDescription: node.description,
          credentials: { apiKey: 'dp_secret_test', baseUrl: input },
          requestHandler: async (_credName, requestOptions) => {
            seenUrl = requestOptions.url;
            return { data: { available_usd: 5 } };
          },
          parameters: { resource: 'account', operation: 'getBalance' },
        }),
      );
      assert.equal(seenUrl, `${expected}/api/v1/balance`);
    }

    for (const input of invalidCases) {
      assert.throws(
        () => resolveDealportBaseUrl(input),
        `Expected resolveDealportBaseUrl to reject: ${JSON.stringify(input)}`,
      );
      assert.equal(
        Expression.resolveWithoutWorkflow(testBaseUrlExpr, { $credentials: { baseUrl: input } }),
        null,
        `Expected credential test expression to return null for: ${JSON.stringify(input)}`,
      );

      let called = false;
      await assert.rejects(
        () =>
          node.execute.call(
            createMockExecuteContext({
              nodeDescription: node.description,
              credentials: { apiKey: 'dp_secret_test', baseUrl: input },
              requestHandler: async () => {
                called = true;
                return {};
              },
              parameters: { resource: 'account', operation: 'getBalance' },
            }),
          ),
        (err) => err instanceof NodeOperationError,
      );
      assert.equal(called, false, `HTTP request must not fire for untrusted baseUrl: ${input}`);
    }
  });

  it('rejects non-finite, negative, or out-of-range deep research poll bounds before sending requests (DEAL2-2190)', async () => {
    const node = new Dealport();
    const invalidIntervals = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      'not-a-number',
      'Infinity',
      '-Infinity',
      '',
      '   ',
      0,
      -1,
      -2000,
      19,
      60_001,
      2_147_483_648,
      null,
      true,
      false,
      {},
    ];
    const invalidMaxWaits = [
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
      'not-a-number',
      'Infinity',
      '-Infinity',
      '',
      '   ',
      0,
      -1,
      -180,
      0.5,
      3601,
      1e308,
      null,
      true,
      false,
      [],
    ];

    for (const pollIntervalMs of invalidIntervals) {
      let requestsSeen = 0;
      await assert.rejects(
        () =>
          node.execute.call(
            createMockExecuteContext({
              nodeDescription: node.description,
              credentials: { apiKey: 'dp_local_test', baseUrl },
              requestHandler: async () => {
                requestsSeen += 1;
                return { research_id: RESEARCH_UUID, status: 'running' };
              },
              parameters: {
                resource: 'company',
                operation: 'deepResearch',
                researchCompanyId: SAMPLE_UUID_1,
                waitForCompletion: true,
                pollIntervalMs,
                maxWaitSeconds: 60,
              },
            }),
          ),
        (err) =>
          err instanceof NodeOperationError &&
          /Poll Interval \(Ms\) must be a finite number between 20 and 60000\./.test(err.message),
      );
      assert.equal(requestsSeen, 0, `Expected 0 requests for pollIntervalMs=${String(pollIntervalMs)}`);
    }

    for (const maxWaitSeconds of invalidMaxWaits) {
      let requestsSeen = 0;
      await assert.rejects(
        () =>
          node.execute.call(
            createMockExecuteContext({
              nodeDescription: node.description,
              credentials: { apiKey: 'dp_local_test', baseUrl },
              requestHandler: async () => {
                requestsSeen += 1;
                return { research_id: RESEARCH_UUID, status: 'running' };
              },
              parameters: {
                resource: 'company',
                operation: 'deepResearch',
                researchCompanyId: SAMPLE_UUID_1,
                waitForCompletion: true,
                pollIntervalMs: 20,
                maxWaitSeconds,
              },
            }),
          ),
        (err) =>
          err instanceof NodeOperationError &&
          /Max Wait \(Seconds\) must be a finite number between 1 and 3600\./.test(err.message),
      );
      assert.equal(requestsSeen, 0, `Expected 0 requests for maxWaitSeconds=${String(maxWaitSeconds)}`);
    }

    // Numeric strings within bounds remain accepted when waitForCompletion is true
    let polls = 0;
    const validRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials: { apiKey: 'dp_local_test', baseUrl },
        requestHandler: async (_credName, requestOptions) => {
          polls += 1;
          if (requestOptions.method === 'POST') {
            return { research_id: RESEARCH_UUID, status: 'running' };
          }
          return { research_id: RESEARCH_UUID, status: 'done' };
        },
        parameters: {
          resource: 'company',
          operation: 'deepResearch',
          researchCompanyId: SAMPLE_UUID_1,
          waitForCompletion: true,
          pollIntervalMs: '20',
          maxWaitSeconds: '5',
        },
      }),
    );
    assert.equal(polls, 2);
    assert.equal(validRes[0][0].json.status, 'done');

    // waitForCompletion=false does not require poll bounds
    let fireAndForgetCalls = 0;
    const noWaitRes = await node.execute.call(
      createMockExecuteContext({
        nodeDescription: node.description,
        credentials: { apiKey: 'dp_local_test', baseUrl },
        requestHandler: async () => {
          fireAndForgetCalls += 1;
          return { research_id: RESEARCH_UUID, status: 'running' };
        },
        parameters: {
          resource: 'company',
          operation: 'deepResearch',
          researchCompanyId: SAMPLE_UUID_1,
          waitForCompletion: false,
          pollIntervalMs: 'not-a-number',
          maxWaitSeconds: 'not-a-number',
        },
      }),
    );
    assert.equal(fireAndForgetCalls, 1);
    assert.equal(noWaitRes[0][0].json.status, 'running');
  });
});
