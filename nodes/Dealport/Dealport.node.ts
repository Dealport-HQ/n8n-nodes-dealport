import type {
  IDataObject,
  IExecuteFunctions,
  IHttpRequestMethods,
  IHttpRequestOptions,
  INodeExecutionData,
  INodeProperties,
  INodeType,
  INodeTypeDescription,
  JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';
import { resolveDealportBaseUrl } from '../../credentials/dealportBaseUrl';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MIN_POLL_INTERVAL_MS = 20;
const MAX_POLL_INTERVAL_MS = 60_000;
const MIN_MAX_WAIT_SECONDS = 1;
const MAX_WAIT_SECONDS = 3600;

function splitCsvList(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw
      .flatMap((entry) => String(entry).split(/[\n,]+/))
      .map((part) => part.trim())
      .filter(Boolean);
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[\n,]+/)
      .map((part) => part.trim())
      .filter(Boolean);
  }
  return [];
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parsePollBound(raw: unknown, label: string, min: number, max: number): number {
  const message = `${label} must be a finite number between ${min} and ${max}.`;
  if (typeof raw !== 'number' && typeof raw !== 'string') {
    throw new Error(message);
  }
  if (typeof raw === 'string' && raw.trim() === '') {
    throw new Error(message);
  }
  const value = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(message);
  }
  return value;
}

async function dealportApiRequest(
  context: IExecuteFunctions,
  method: IHttpRequestMethods,
  path: string,
  qs: IDataObject = {},
  body?: IDataObject,
): Promise<IDataObject> {
  const credentials = await context.getCredentials('dealportApi');
  let baseUrl: string;
  try {
    baseUrl = resolveDealportBaseUrl(credentials?.baseUrl);
  } catch (error) {
    throw new NodeOperationError(
      context.getNode(),
      error instanceof Error ? error.message : 'Invalid Dealport Base URL.',
    );
  }

  const options: IHttpRequestOptions = {
    method,
    url: `${baseUrl}${path}`,
    json: true,
    headers: {
      Accept: 'application/json',
      'User-Agent': 'n8n-nodes-dealport/0.1.0',
    },
  };

  if (Object.keys(qs).length > 0) {
    options.qs = qs;
  }
  if (body !== undefined) {
    options.body = body;
  }

  const response = await context.helpers.httpRequestWithAuthentication.call(
    context,
    'dealportApi',
    options,
  );
  return (response ?? {}) as IDataObject;
}

const companyBuyBoxFields: INodeProperties[] = [
  {
    displayName: 'State',
    name: 'state',
    type: 'string',
    default: '',
    placeholder: 'OH',
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Two-letter US state code (e.g. OH, TX, FL)',
  },
  {
    displayName: 'NAICS Codes',
    name: 'naics',
    type: 'string',
    default: '',
    placeholder: '238220, 332710',
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Comma-separated 2-to-6 digit NAICS industry codes',
  },
  {
    displayName: 'Company Name Prefix',
    name: 'q',
    type: 'string',
    default: '',
    placeholder: 'Buckeye',
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Filter companies whose name starts with this prefix',
  },
  {
    displayName: 'Keywords',
    name: 'keywords',
    type: 'string',
    default: '',
    placeholder: 'chiller, commercial hvac',
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Comma-separated storefront or capability keywords (mapped to store_words)',
  },
  {
    displayName: 'Min Employees',
    name: 'minEmployees',
    type: 'number',
    typeOptions: {
      minValue: 0,
    },
    default: 0,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Minimum employee headcount (leave at 0 to ignore)',
  },
  {
    displayName: 'Max Employees',
    name: 'maxEmployees',
    type: 'number',
    typeOptions: {
      minValue: 0,
    },
    default: 0,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Maximum employee headcount (leave at 0 to ignore)',
  },
  {
    displayName: 'Min Revenue (USD)',
    name: 'minRevenue',
    type: 'number',
    typeOptions: {
      minValue: 0,
    },
    default: 0,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Minimum annual revenue in USD (leave at 0 to ignore)',
  },
  {
    displayName: 'Max Revenue (USD)',
    name: 'maxRevenue',
    type: 'number',
    typeOptions: {
      minValue: 0,
    },
    default: 0,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description: 'Maximum annual revenue in USD (leave at 0 to ignore)',
  },
  {
    displayName: 'Independent Only',
    name: 'independent',
    type: 'boolean',
    default: false,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    description:
      'Whether to exclude SEC filers, nonprofits, government bodies, membership groups, and HOAs',
  },
  {
    displayName: 'Limit',
    name: 'limit',
    type: 'number',
    typeOptions: {
      minValue: 1,
      maxValue: 50,
    },
    default: 25,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['searchCompanies'],
      },
    },
    description: 'Max number of results to return',
  },
  {
    displayName: 'Cursor',
    name: 'cursor',
    type: 'string',
    default: '',
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['searchCompanies'],
      },
    },
    description: 'Pagination cursor from next_cursor on a previous Search Companies page',
  },
  {
    displayName: 'Return Full Envelope',
    name: 'returnFullResponse',
    type: 'boolean',
    default: false,
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['searchCompanies'],
      },
    },
    description:
      'Whether to return the raw API envelope (including next_cursor) instead of splitting each company into its own item',
  },
  {
    displayName: 'Additional Filters',
    name: 'additionalFilters',
    type: 'collection',
    placeholder: 'Add Filter',
    default: {},
    displayOptions: {
      show: {
        resource: ['company'],
        operation: ['previewMarket', 'searchCompanies'],
      },
    },
    options: [
      {
        displayName: 'Adviser (SEC Form ADV)',
        name: 'adviser',
        type: 'boolean',
        default: false,
        description: 'Whether to require SEC Form ADV investment adviser registration',
      },
      {
        displayName: 'Care Types',
        name: 'careTypes',
        type: 'string',
        default: '',
        description: 'Comma-separated NPI healthcare organization care types',
      },
      {
        displayName: 'Cities',
        name: 'cities',
        type: 'string',
        default: '',
        placeholder: 'Columbus, Dayton',
        description: 'Comma-separated city names within state',
      },
      {
        displayName: 'Counties',
        name: 'counties',
        type: 'string',
        default: '',
        placeholder: 'Franklin, Montgomery',
        description: 'Comma-separated county names within state',
      },
      {
        displayName: 'Domain',
        name: 'domain',
        type: 'string',
        default: '',
        placeholder: 'acme.com',
        description: 'Company website host or registrable domain',
      },
      {
        displayName: 'Exclude Franchises',
        name: 'excludeFranchises',
        type: 'boolean',
        default: false,
        description: 'Whether to exclude franchise brand operators so only non-franchised businesses match',
      },
      {
        displayName: 'Filed Revenue Only',
        name: 'filedRevenueOnly',
        type: 'boolean',
        default: false,
        description: 'Whether to restrict to primary filed revenue (CMS cost reports or PPP filings)',
      },
      {
        displayName: 'Founded Before Year',
        name: 'foundedBefore',
        type: 'number',
        default: 0,
        description: 'Only companies with a filed formation or officer-registry year on or before this year (e.g. 2006; 0 to ignore)',
      },
      {
        displayName: 'Licensed',
        name: 'licensed',
        type: 'boolean',
        default: false,
        description: 'Whether to require an active state license',
      },
      {
        displayName: 'Markets',
        name: 'markets',
        type: 'string',
        default: '',
        placeholder: 'IN|MI:Wayne,Oakland',
        description: 'Additional state or county markets for Search Companies',
      },
      {
        displayName: 'Medicare Enrolled',
        name: 'medicare',
        type: 'boolean',
        default: false,
        description: 'Whether to require Medicare enrollment (CMS certification number)',
      },
      {
        displayName: 'Min Online Reviews',
        name: 'minReviews',
        type: 'number',
        default: 0,
        description: 'Minimum online storefront review count (0 to ignore)',
      },
      {
        displayName: 'Online Store',
        name: 'onlineStore',
        type: 'boolean',
        default: false,
        description: 'Whether to require an indexed online storefront',
      },
      {
        displayName: 'Order',
        name: 'order',
        type: 'options',
        default: '',
        options: [
          { name: 'Default', value: '' },
          { name: 'Match', value: 'match' },
          { name: 'Products', value: 'products' },
          { name: 'Reviews', value: 'reviews' },
        ],
        description: 'Storefront sort order',
      },
      {
        displayName: 'Owner Businesses (Min)',
        name: 'ownerBusinesses',
        type: 'number',
        default: 0,
        description: 'Minimum businesses associated with the same owner (2 to 25, or 0 to ignore)',
      },
      {
        displayName: 'Owner Contact On File',
        name: 'ownerContact',
        type: 'boolean',
        default: false,
        description: 'Whether to require an owner phone or email already on file',
      },
      {
        displayName: 'Owner Operated',
        name: 'ownerOperated',
        type: 'boolean',
        default: false,
        description: 'Whether to require owner-operated status in CMS filings',
      },
      {
        displayName: 'Sells Categories',
        name: 'sells',
        type: 'string',
        default: '',
        description: 'Comma-separated online store product categories',
      },
      {
        displayName: 'Signal Window (Days)',
        name: 'signalDays',
        type: 'number',
        default: 0,
        description: 'Restrict signals to filings or observations within the last N days (e.g. 90; 0 to ignore)',
      },
      {
        displayName: 'Signals',
        name: 'signals',
        type: 'string',
        default: '',
        placeholder: 'hiring_signal, sba_loan, gov_contract',
        description: 'Comma-separated lower-middle-market catalyst signals (e.g. hiring_signal, news_signal, exec_hire, sba_loan, ucc_lien, gov_contract, succession_20yr)',
      },
      {
        displayName: 'Size Unknown Included',
        name: 'sizeUnknown',
        type: 'boolean',
        default: false,
        description: 'Whether to include companies without reported size alongside sized matches',
      },
      {
        displayName: 'Wealth Adviser',
        name: 'wealthAdviser',
        type: 'boolean',
        default: false,
        description: 'Whether to require individual wealth adviser profile',
      },
    ],
  },
];

function buildCompanyFilters(
  context: IExecuteFunctions,
  itemIndex: number,
  mode: 'previewBody' | 'searchQuery',
): IDataObject {
  const state = (context.getNodeParameter('state', itemIndex, '') as string).trim().toUpperCase();
  const naicsList = splitCsvList(context.getNodeParameter('naics', itemIndex, ''));
  const q = (context.getNodeParameter('q', itemIndex, '') as string).trim();
  const keywordsList = splitCsvList(context.getNodeParameter('keywords', itemIndex, ''));
  const minEmployees = Number(context.getNodeParameter('minEmployees', itemIndex, 0));
  const maxEmployees = Number(context.getNodeParameter('maxEmployees', itemIndex, 0));
  const minRevenue = Number(context.getNodeParameter('minRevenue', itemIndex, 0));
  const maxRevenue = Number(context.getNodeParameter('maxRevenue', itemIndex, 0));
  const independent = Boolean(context.getNodeParameter('independent', itemIndex, false));
  const additional = (context.getNodeParameter('additionalFilters', itemIndex, {}) ??
    {}) as IDataObject;

  const out: IDataObject = {};
  const setArrayField = (key: string, items: string[]) => {
    if (items.length === 0) return;
    out[key] = mode === 'previewBody' ? items : items.join(',');
  };
  const setBoolField = (key: string, val: unknown) => {
    if (val === true) {
      out[key] = mode === 'previewBody' ? true : '1';
    }
  };

  if (state) out.state = state;
  setArrayField('naics', naicsList);
  if (q) out.q = q;
  setArrayField('store_words', keywordsList);

  if (minEmployees > 0) out.min_employees = minEmployees;
  if (maxEmployees > 0) out.max_employees = maxEmployees;
  if (minRevenue > 0) out.min_revenue = minRevenue;
  if (maxRevenue > 0) out.max_revenue = maxRevenue;
  setBoolField('independent', independent);

  setArrayField('counties', splitCsvList(additional.counties));
  setArrayField('cities', splitCsvList(additional.cities));
  setArrayField('care_types', splitCsvList(additional.careTypes));
  setArrayField('sells', splitCsvList(additional.sells));
  setArrayField('signals', splitCsvList(additional.signals));

  if (typeof additional.domain === 'string' && additional.domain.trim()) {
    out.domain = additional.domain.trim();
  }
  if (mode === 'searchQuery' && typeof additional.markets === 'string' && additional.markets.trim()) {
    out.markets = additional.markets.trim();
  }
  if (typeof additional.order === 'string' && additional.order.trim()) {
    out.order = additional.order.trim();
  }
  if (Number(additional.ownerBusinesses) >= 2) {
    out.owner_businesses = Number(additional.ownerBusinesses);
  }
  if (Number(additional.minReviews) > 0) {
    out.min_reviews = Number(additional.minReviews);
  }
  if (Number(additional.foundedBefore) >= 1800 && Number(additional.foundedBefore) <= 2100) {
    out.founded_before = Math.round(Number(additional.foundedBefore));
  }
  if (Number(additional.signalDays) > 0) {
    out.signal_days = Math.round(Number(additional.signalDays));
  }

  setBoolField('exclude_franchises', additional.excludeFranchises);
  setBoolField('filed_revenue_only', additional.filedRevenueOnly);
  setBoolField('size_unknown', additional.sizeUnknown);
  setBoolField('medicare', additional.medicare);
  setBoolField('owner_operated', additional.ownerOperated);
  setBoolField('owner_contact', additional.ownerContact);
  setBoolField('licensed', additional.licensed);
  setBoolField('adviser', additional.adviser);
  setBoolField('wealth_adviser', additional.wealthAdviser);
  setBoolField('online_store', additional.onlineStore);

  return out;
}

export class Dealport implements INodeType {
  description: INodeTypeDescription = {
    displayName: 'Dealport',
    name: 'dealport',
    icon: 'file:dealport.svg',
    group: ['transform'],
    version: 1,
    subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
    description:
      'Search 28M+ US private companies, commercial buildings, cited Records, Projects, and verified human owners via Dealport',
    defaults: {
      name: 'Dealport',
    },
    inputs: [NodeConnectionTypes.Main],
    outputs: [NodeConnectionTypes.Main],
    usableAsTool: true,
    credentials: [
      {
        name: 'dealportApi',
        required: true,
      },
    ],
    properties: [
      {
        displayName: 'Resource',
        name: 'resource',
        type: 'options',
        noDataExpression: true,
        options: [
          {
            name: 'Company',
            value: 'company',
          },
          {
            name: 'Building',
            value: 'building',
          },
          {
            name: 'Owner & Contact',
            value: 'ownerContact',
          },
          {
            name: 'Project & Blocklist',
            value: 'projectBlocklist',
          },
          {
            name: 'Account',
            value: 'account',
          },
        ],
        default: 'company',
      },

      // ------------------------------------------------------------------
      // Operations per Resource
      // ------------------------------------------------------------------
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['company'],
          },
        },
        options: [
          {
            name: 'Deep Research Company ($0.50)',
            value: 'deepResearch',
            description:
              'Start or poll deep cited company research covering operations, ownership, and principal contacts ($0.50; 30d repeat $0.00)',
            action: 'Deep research a company',
          },
          {
            name: 'Fetch Website Pages',
            value: 'fetchPages',
            description:
              'Read clean Markdown from company websites by UUID or domain ($0.00 cached / $0.01 live)',
            action: 'Fetch company website pages',
          },
          {
            name: 'Get Record ($0.01)',
            value: 'getRecord',
            description:
              'Open a cited company Record (UUID) or NYC building Record (10-digit BBL) with primary public-filing citations ($0.01; 30d repeat $0.00)',
            action: 'Get a company or building Record',
          },
          {
            name: 'Match Company List ($0.00)',
            value: 'matchCompanyList',
            description:
              'Match CSV text or structured company rows against 28M+ US private companies ($0.00)',
            action: 'Match a company list',
          },
          {
            name: 'Preview Market ($0.00)',
            value: 'previewMarket',
            description:
              'Size a US company buy-box for $0.00 and inspect up to 5 sample companies before spending balance',
            action: 'Preview a company market',
          },
          {
            name: 'Search Companies ($0.01/Record)',
            value: 'searchCompanies',
            description:
              'Search 28M+ US private company Records across state, NAICS, revenue, headcount, and independence ($0.01/Record; 30d repeat $0.00)',
            action: 'Search companies',
          },
        ],
        default: 'previewMarket',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['building'],
          },
        },
        options: [
          {
            name: 'Research NYC Building Owners ($0.05/Owner)',
            value: 'researchBuildingOwners',
            description:
              'Quote ($0.00) or resolve ($0.05/owner) human principals and contacts behind 1 to 50 NYC building BBLs',
            action: 'Research NYC building owners',
          },
          {
            name: 'Search Commercial Buildings ($0.01/Record)',
            value: 'searchBuildings',
            description:
              'Search NYC multifamily and commercial buildings by borough, units, loan maturity, lender category, and signals ($0.01/Record)',
            action: 'Search commercial buildings',
          },
        ],
        default: 'searchBuildings',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['ownerContact'],
          },
        },
        options: [
          {
            name: 'Find Contact by Role ($0.09/Hit, $0.00 Miss)',
            value: 'findContact',
            description:
              'Find verified direct phone, email, and profile for a stakeholder by role or name ($0.09 on hit; $0.00 on miss)',
            action: 'Find a contact by role',
          },
          {
            name: 'Find Verified Owner ($0.09/Hit, $0.00 Miss)',
            value: 'findOwner',
            description:
              'Resolve the human owner behind a company with verified direct phone, email, and profile ($0.09 on hit; $0.00 on miss)',
            action: 'Find a verified company owner',
          },
        ],
        default: 'findOwner',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
          },
        },
        options: [
          {
            name: 'Add to Blocklist ($0.00)',
            value: 'addToBlocklist',
            description:
              'Add domains, company names, or company UUIDs to workspace exclusions ($0.00)',
            action: 'Add entries to blocklist',
          },
          {
            name: 'Annotate Companies ($0.00)',
            value: 'annotateCompanies',
            description:
              'Save 0-100 scores, verdicts, rationales, and custom fields into a Dealport Project ($0.00)',
            action: 'Annotate companies in a Project',
          },
          {
            name: 'List Blocklist ($0.00)',
            value: 'listBlocklist',
            description:
              'List NDA, portfolio, CRM, passed-deal, and manual exclusions in the workspace blocklist ($0.00)',
            action: 'List blocklist entries',
          },
        ],
        default: 'annotateCompanies',
      },
      {
        displayName: 'Operation',
        name: 'operation',
        type: 'options',
        noDataExpression: true,
        displayOptions: {
          show: {
            resource: ['account'],
          },
        },
        options: [
          {
            name: 'Get Balance ($0.00)',
            value: 'getBalance',
            description:
              'Read workspace USD balance, spend caps, granted key scopes, and per-action USD rates ($0.00)',
            action: 'Get workspace balance',
          },
        ],
        default: 'getBalance',
      },

      // ------------------------------------------------------------------
      // Company: Preview Market & Search Companies
      // ------------------------------------------------------------------
      ...companyBuyBoxFields,

      // ------------------------------------------------------------------
      // Company: Get Record
      // ------------------------------------------------------------------
      {
        displayName: 'Record ID',
        name: 'recordId',
        type: 'string',
        required: true,
        default: '',
        placeholder: '11111111-2222-3333-4444-555555555555 or 3012340056',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['getRecord'],
          },
        },
        description: 'Dealport company UUID or 10-digit NYC building BBL',
      },
      {
        displayName: 'Include Primary Filing Evidence ($0.00)',
        name: 'includeEvidence',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['getRecord'],
          },
        },
        description:
          'Whether to also fetch GET /api/v1/records/{id}/evidence ($0.00) and attach primary filing citations under evidence',
      },
      {
        displayName: 'Include Facility Site Intelligence ($0.00)',
        name: 'includeSite',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['getRecord'],
          },
        },
        description:
          'Whether to pass include_site=1 ($0.00) to attach point-scoped physical facility, utility, floodplain, and environmental screening metrics',
      },

      // ------------------------------------------------------------------
      // Company: Match Company List
      // ------------------------------------------------------------------
      {
        displayName: 'Input Mode',
        name: 'matchInputMode',
        type: 'options',
        default: 'csv',
        options: [
          { name: 'CSV Text', value: 'csv' },
          { name: 'JSON Items Array', value: 'itemsJson' },
        ],
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
          },
        },
        description: 'How to pass companies to match (up to 250 rows per call)',
      },
      {
        displayName: 'CSV Text',
        name: 'csv',
        type: 'string',
        typeOptions: {
          rows: 5,
        },
        required: true,
        default: '',
        placeholder: 'name,domain,city,state\nBuckeye Climate Control,buckeyeclimate.com,Columbus,OH',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
            matchInputMode: ['csv'],
          },
        },
        description: 'Raw CSV string including a header row (name, domain, city, state, external_id)',
      },
      {
        displayName: 'Items (JSON Array)',
        name: 'matchItemsJson',
        type: 'json',
        required: true,
        default: '[{"name":"Buckeye Climate Control","domain":"buckeyeclimate.com","city":"Columbus","state":"OH"}]',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
            matchInputMode: ['itemsJson'],
          },
        },
        description: 'JSON array of objects with name, domain, city, state, or external_id',
      },
      {
        displayName: 'Project Name',
        name: 'matchProjectName',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
          },
        },
        description: 'Optional Dealport Project name to associate with matched companies',
      },
      {
        displayName: 'Project ID',
        name: 'matchProjectId',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
          },
        },
        description: 'Optional Dealport Project UUID',
      },
      {
        displayName: 'Watch Matched Companies ($0.05/Company/Month)',
        name: 'matchWatch',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['matchCompanyList'],
          },
        },
        description:
          'Whether to enable weekly Project change monitoring on matched companies ($0.05/company/month)',
      },

      // ------------------------------------------------------------------
      // Company: Fetch Website Pages
      // ------------------------------------------------------------------
      {
        displayName: 'Company IDs or Domains',
        name: 'targets',
        type: 'string',
        required: true,
        default: '',
        placeholder: 'acme.com, 11111111-2222-3333-4444-555555555555',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['fetchPages'],
          },
        },
        description:
          'Comma-separated Dealport company UUIDs and/or website domains (1 to 10 per call)',
      },
      {
        displayName: 'Paths',
        name: 'paths',
        type: 'string',
        default: '',
        placeholder: '/, /about, /services',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['fetchPages'],
          },
        },
        description: 'Optional comma-separated URL paths to read (up to 5 paths)',
      },
      {
        displayName: 'Force Live Refresh ($0.01/Company)',
        name: 'forceRefresh',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['fetchPages'],
          },
        },
        description:
          'Whether to bypass the free 30-day Markdown cache and fetch live ($0.01 per live company website)',
      },

      // ------------------------------------------------------------------
      // Company: Deep Research Company
      // ------------------------------------------------------------------
      {
        displayName: 'Company ID',
        name: 'researchCompanyId',
        type: 'string',
        required: true,
        default: '',
        placeholder: '11111111-2222-3333-4444-555555555555',
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['deepResearch'],
          },
        },
        description: 'Dealport company UUID to investigate ($0.50; 30-day workspace repeat $0.00)',
      },
      {
        displayName: 'Wait for Completion',
        name: 'waitForCompletion',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['deepResearch'],
          },
        },
        description:
          'Whether to poll GET /api/v1/research/{researchId} ($0.00) until status is done or failed',
      },
      {
        displayName: 'Poll Interval (Ms)',
        name: 'pollIntervalMs',
        type: 'number',
        typeOptions: {
          minValue: MIN_POLL_INTERVAL_MS,
          maxValue: MAX_POLL_INTERVAL_MS,
        },
        default: 2000,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['deepResearch'],
            waitForCompletion: [true],
          },
        },
        description: 'Milliseconds between research status polls (20 to 60000)',
      },
      {
        displayName: 'Max Wait (Seconds)',
        name: 'maxWaitSeconds',
        type: 'number',
        typeOptions: {
          minValue: MIN_MAX_WAIT_SECONDS,
          maxValue: MAX_WAIT_SECONDS,
        },
        default: 180,
        displayOptions: {
          show: {
            resource: ['company'],
            operation: ['deepResearch'],
            waitForCompletion: [true],
          },
        },
        description: 'Maximum seconds to wait for deep research completion before timing out (1 to 3600)',
      },

      // ------------------------------------------------------------------
      // Building: Search Commercial Buildings
      // ------------------------------------------------------------------
      {
        displayName: 'Borough',
        name: 'borough',
        type: 'options',
        required: true,
        default: 'MN',
        options: [
          { name: 'Bronx (BX)', value: 'BX' },
          { name: 'Brooklyn (BK)', value: 'BK' },
          { name: 'Manhattan (MN)', value: 'MN' },
          { name: 'Queens (QN)', value: 'QN' },
          { name: 'Staten Island (SI)', value: 'SI' },
        ],
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'NYC borough code',
      },
      {
        displayName: 'Min Residential Units',
        name: 'minUnits',
        type: 'number',
        typeOptions: {
          minValue: 0,
        },
        default: 10,
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Minimum residential unit count',
      },
      {
        displayName: 'Address or Owner Query',
        name: 'buildingQuery',
        type: 'string',
        default: '',
        placeholder: 'Atlantic Avenue',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Optional address or owner-of-record substring match',
      },
      {
        displayName: 'Loan Maturity Year Ceiling',
        name: 'loanDueBy',
        type: 'number',
        default: 0,
        placeholder: '2027',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Estimated mortgage maturity year upper bound (leave at 0 to ignore)',
      },
      {
        displayName: 'Loan Holder Category',
        name: 'loanHolder',
        type: 'options',
        default: '',
        options: [
          { name: 'Any', value: '' },
          { name: 'Agency', value: 'agency' },
          { name: 'Bank', value: 'bank' },
          { name: 'CMBS', value: 'cmbs' },
        ],
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Current mortgage lender category',
      },
      {
        displayName: 'Property Signal',
        name: 'signal',
        type: 'options',
        default: '',
        options: [
          { name: 'Any', value: '' },
          { name: 'DOB Penalties', value: 'dob_penalties' },
          { name: 'Failing Inspection', value: 'failing_inspection' },
          { name: 'Housing Court', value: 'housing_court' },
          { name: 'Local Law 97 (LL97)', value: 'll97' },
          { name: 'Rent Stabilized', value: 'rent_stabilized' },
          { name: 'Section 8 Expiring', value: 'section8_expiring' },
          { name: 'Tax Abatement Ending (tax_credit_ending)', value: 'tax_credit_ending' },
          { name: 'Tax Lien', value: 'tax_lien' },
        ],
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Optional regulatory, distress, or assisted-housing signal filter',
      },
      {
        displayName: 'Limit',
        name: 'buildingLimit',
        type: 'number',
        typeOptions: {
          minValue: 1,
          maxValue: 50,
        },
        default: 25,
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Max number of buildings to return',
      },
      {
        displayName: 'Cursor',
        name: 'buildingCursor',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description: 'Optional pagination offset cursor',
      },
      {
        displayName: 'Return Full Envelope',
        name: 'buildingReturnFullResponse',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['searchBuildings'],
          },
        },
        description:
          'Whether to return the raw API envelope instead of splitting each building into its own item',
      },

      // ------------------------------------------------------------------
      // Building: Research NYC Building Owners
      // ------------------------------------------------------------------
      {
        displayName: 'NYC Building BBLs',
        name: 'bbls',
        type: 'string',
        required: true,
        default: '',
        placeholder: '3012340056, 1008350041',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['researchBuildingOwners'],
          },
        },
        description: 'Comma-separated 10-digit NYC BBL identifiers (1 to 50 BBLs)',
      },
      {
        displayName: 'Confirm Max USD Cap (0 for $0.00 Quote)',
        name: 'confirmMaxUsd',
        type: 'number',
        typeOptions: {
          minValue: 0,
        },
        default: 0,
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['researchBuildingOwners'],
          },
        },
        description:
          'Safety spend cap in USD ($0.05 per distinct owner). Leave at 0 to get a free $0.00 quote without spending balance.',
      },
      {
        displayName: 'Project Name',
        name: 'buildingProjectName',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['researchBuildingOwners'],
          },
        },
        description: 'Optional Dealport Project name for resolved building owners',
      },
      {
        displayName: 'Project ID',
        name: 'buildingProjectId',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['building'],
            operation: ['researchBuildingOwners'],
          },
        },
        description: 'Optional Dealport Project UUID',
      },

      // ------------------------------------------------------------------
      // Owner & Contact: Find Verified Owner & Find Contact by Role
      // ------------------------------------------------------------------
      {
        displayName: 'Company ID',
        name: 'ownerCompanyId',
        type: 'string',
        required: true,
        default: '',
        placeholder: '11111111-2222-3333-4444-555555555555',
        displayOptions: {
          show: {
            resource: ['ownerContact'],
            operation: ['findOwner', 'findContact'],
          },
        },
        description:
          'Dealport company UUID ($0.09 on verified phone/email hit; $0.00 on miss or 30-day workspace repeat)',
      },
      {
        displayName: 'Role or Title',
        name: 'contactRole',
        type: 'string',
        default: '',
        placeholder: 'CFO',
        displayOptions: {
          show: {
            resource: ['ownerContact'],
            operation: ['findContact'],
          },
        },
        description: 'Optional target title or role (e.g. President, CFO, VP Operations)',
      },
      {
        displayName: 'Person Full Name',
        name: 'personName',
        type: 'string',
        default: '',
        placeholder: 'Martin Kowalski',
        displayOptions: {
          show: {
            resource: ['ownerContact'],
            operation: ['findOwner', 'findContact'],
          },
        },
        description: 'Optional full name of a specific principal on the company Record',
      },

      // ------------------------------------------------------------------
      // Project & Blocklist: Annotate Companies
      // ------------------------------------------------------------------
      {
        displayName: 'Annotation Mode',
        name: 'annotationMode',
        type: 'options',
        default: 'single',
        options: [
          { name: 'Single Company', value: 'single' },
          { name: 'Batch Items (JSON)', value: 'batch' },
        ],
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
          },
        },
        description: 'Annotate one company Record or up to 100 companies in a single batch ($0.00)',
      },
      {
        displayName: 'Company ID',
        name: 'annotateCompanyId',
        type: 'string',
        required: true,
        default: '',
        placeholder: '11111111-2222-3333-4444-555555555555',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['single'],
          },
        },
        description: 'Dealport company UUID to score and save into a Project',
      },
      {
        displayName: 'Score (0-100)',
        name: 'score',
        type: 'number',
        typeOptions: {
          minValue: 0,
          maxValue: 100,
        },
        default: 80,
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['single'],
          },
        },
        description: 'Qualification rubric score from 0 to 100',
      },
      {
        displayName: 'Verdict',
        name: 'verdict',
        type: 'options',
        default: 'qualified',
        options: [
          { name: 'Pass', value: 'pass' },
          { name: 'Priority', value: 'priority' },
          { name: 'Qualified', value: 'qualified' },
          { name: 'Watch', value: 'watch' },
        ],
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['single'],
          },
        },
        description: 'Qualification verdict for the company in the Project',
      },
      {
        displayName: 'Rationale',
        name: 'rationale',
        type: 'string',
        typeOptions: {
          rows: 3,
        },
        default: '',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['single'],
          },
        },
        description: 'Concise cited qualification rationale',
      },
      {
        displayName: 'Custom Fields (JSON Object)',
        name: 'customFieldsJson',
        type: 'json',
        default: '{}',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['single'],
          },
        },
        description: 'Optional scalar custom fields object (string, number, boolean, or null values)',
      },
      {
        displayName: 'Batch Items (JSON Array)',
        name: 'annotateItemsJson',
        type: 'json',
        required: true,
        default:
          '[{"company_id":"11111111-2222-3333-4444-555555555555","score":90,"verdict":"priority","rationale":"Strong mandate fit"}]',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
            annotationMode: ['batch'],
          },
        },
        description:
          'JSON array of 1 to 100 annotation items ({ company_id, score, verdict, rationale, custom_fields })',
      },
      {
        displayName: 'Project Name',
        name: 'annotateProjectName',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
          },
        },
        description: 'Optional target Dealport Project name',
      },
      {
        displayName: 'Project ID',
        name: 'annotateProjectId',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
          },
        },
        description: 'Optional target Dealport Project UUID',
      },
      {
        displayName: 'Agent Label',
        name: 'agentLabel',
        type: 'string',
        default: '',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
          },
        },
        description: 'Optional label identifying the workflow or agent writing annotations',
      },
      {
        displayName: 'Enable Weekly Watch ($0.05/Company/Month)',
        name: 'annotateWatch',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['annotateCompanies'],
          },
        },
        description:
          'Whether to also enable weekly Project monitoring on annotated companies ($0.05/company/month)',
      },

      // ------------------------------------------------------------------
      // Project & Blocklist: Add to Blocklist & List Blocklist
      // ------------------------------------------------------------------
      {
        displayName: 'Entries',
        name: 'blocklistEntries',
        type: 'string',
        typeOptions: {
          rows: 3,
        },
        required: true,
        default: '',
        placeholder: 'portfoliofirm.com, existingclient.com',
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['addToBlocklist'],
          },
        },
        description:
          'Comma- or newline-separated domains, company names, or Dealport company UUIDs to exclude',
      },
      {
        displayName: 'Reason',
        name: 'blocklistReason',
        type: 'options',
        default: 'manual',
        options: [
          { name: 'CRM Existing Account', value: 'crm' },
          { name: 'Manual Exclusion', value: 'manual' },
          { name: 'NDA Active', value: 'nda' },
          { name: 'Passed / Dead Deal', value: 'dead_deal' },
          { name: 'Portfolio Company', value: 'portfolio' },
        ],
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['addToBlocklist'],
          },
        },
        description: 'Default exclusion reason applied to added blocklist entries',
      },
      {
        displayName: 'Filter by Reason',
        name: 'listBlocklistReason',
        type: 'options',
        default: '',
        options: [
          { name: 'All Reasons', value: '' },
          { name: 'CRM Existing Account', value: 'crm' },
          { name: 'Manual Exclusion', value: 'manual' },
          { name: 'NDA Active', value: 'nda' },
          { name: 'Passed / Dead Deal', value: 'dead_deal' },
          { name: 'Portfolio Company', value: 'portfolio' },
        ],
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['listBlocklist'],
          },
        },
        description: 'Optional reason filter when listing workspace exclusions',
      },
      {
        displayName: 'Return Full Envelope',
        name: 'blocklistReturnFullResponse',
        type: 'boolean',
        default: false,
        displayOptions: {
          show: {
            resource: ['projectBlocklist'],
            operation: ['listBlocklist'],
          },
        },
        description:
          'Whether to return the raw API envelope instead of splitting each blocklist entry into its own item',
      },
    ],
  };

  async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
    const items = this.getInputData();
    const returnData: INodeExecutionData[] = [];

    const pushJsonItems = (payloads: IDataObject[], itemIndex: number) => {
      for (const payload of payloads) {
        returnData.push({
          json: payload,
          pairedItem: { item: itemIndex },
        });
      }
    };

    for (let i = 0; i < items.length; i++) {
      try {
        const resource = this.getNodeParameter('resource', i) as string;
        const operation = this.getNodeParameter('operation', i) as string;

        if (resource === 'company') {
          if (operation === 'previewMarket') {
            const body = buildCompanyFilters(this, i, 'previewBody');
            const response = await dealportApiRequest(
              this,
              'POST',
              '/api/v1/companies/preview',
              {},
              body,
            );
            pushJsonItems([response], i);
          } else if (operation === 'searchCompanies') {
            const qs = buildCompanyFilters(this, i, 'searchQuery');
            qs.limit = Number(this.getNodeParameter('limit', i, 25));
            const cursor = (this.getNodeParameter('cursor', i, '') as string).trim();
            if (cursor) qs.cursor = cursor;

            const response = await dealportApiRequest(this, 'GET', '/api/v1/companies', qs);
            const returnFull = Boolean(this.getNodeParameter('returnFullResponse', i, false));
            if (!returnFull && Array.isArray(response.data)) {
              pushJsonItems(response.data as IDataObject[], i);
            } else {
              pushJsonItems([response], i);
            }
          } else if (operation === 'getRecord') {
            const recordId = (this.getNodeParameter('recordId', i) as string).trim();
            if (!recordId) {
              throw new NodeOperationError(this.getNode(), 'Record ID is required.', {
                itemIndex: i,
              });
            }
            const encodedId = encodeURIComponent(recordId);
            const includeSite = Boolean(this.getNodeParameter('includeSite', i, false));
            const recordQs: IDataObject = includeSite ? { include_site: '1' } : {};
            const recordRes = await dealportApiRequest(this, 'GET', `/api/v1/records/${encodedId}`, recordQs);
            const includeEvidence = Boolean(this.getNodeParameter('includeEvidence', i, false));
            if (includeEvidence) {
              const evidenceRes = await dealportApiRequest(
                this,
                'GET',
                `/api/v1/records/${encodedId}/evidence`,
              );
              pushJsonItems(
                [
                  {
                    ...recordRes,
                    evidence: (evidenceRes.data as IDataObject) ?? evidenceRes,
                  },
                ],
                i,
              );
            } else {
              pushJsonItems([recordRes], i);
            }
          } else if (operation === 'matchCompanyList') {
            const mode = this.getNodeParameter('matchInputMode', i, 'csv') as string;
            const body: IDataObject = {};
            if (mode === 'itemsJson') {
              const rawItems = this.getNodeParameter('matchItemsJson', i);
              const parsed =
                typeof rawItems === 'string' ? (JSON.parse(rawItems) as unknown) : rawItems;
              if (!Array.isArray(parsed) || parsed.length === 0) {
                throw new NodeOperationError(
                  this.getNode(),
                  'Items (JSON Array) must be a non-empty JSON array.',
                  { itemIndex: i },
                );
              }
              body.items = parsed as IDataObject[];
            } else {
              const csv = (this.getNodeParameter('csv', i, '') as string).trim();
              if (!csv) {
                throw new NodeOperationError(this.getNode(), 'CSV Text is required.', {
                  itemIndex: i,
                });
              }
              body.csv = csv;
            }
            const projectName = (this.getNodeParameter('matchProjectName', i, '') as string).trim();
            const projectId = (this.getNodeParameter('matchProjectId', i, '') as string).trim();
            const watch = Boolean(this.getNodeParameter('matchWatch', i, false));
            if (projectName) body.project_name = projectName;
            if (projectId) body.project_id = projectId;
            if (watch) body.watch = true;

            const response = await dealportApiRequest(
              this,
              'POST',
              '/api/v1/companies/match',
              {},
              body,
            );
            pushJsonItems([response], i);
          } else if (operation === 'fetchPages') {
            const targetList = splitCsvList(this.getNodeParameter('targets', i, ''));
            if (targetList.length === 0) {
              throw new NodeOperationError(
                this.getNode(),
                'At least one company UUID or website domain is required.',
                { itemIndex: i },
              );
            }
            const companyIds = targetList.filter((entry) => UUID_REGEX.test(entry));
            const domains = targetList.filter((entry) => !UUID_REGEX.test(entry));
            const paths = splitCsvList(this.getNodeParameter('paths', i, ''));
            const forceRefresh = Boolean(this.getNodeParameter('forceRefresh', i, false));

            const body: IDataObject = {};
            if (companyIds.length > 0) body.company_ids = companyIds;
            if (domains.length > 0) body.domains = domains;
            if (paths.length > 0) body.paths = paths;
            if (forceRefresh) body.force_refresh = true;

            const response = await dealportApiRequest(this, 'POST', '/api/v1/pages', {}, body);
            pushJsonItems([response], i);
          } else if (operation === 'deepResearch') {
            const companyId = (this.getNodeParameter('researchCompanyId', i) as string).trim();
            if (!companyId) {
              throw new NodeOperationError(this.getNode(), 'Company ID is required.', {
                itemIndex: i,
              });
            }
            const waitForCompletion = Boolean(
              this.getNodeParameter('waitForCompletion', i, false),
            );
            let pollConfig: { intervalMs: number; maxWaitSeconds: number } | undefined;
            if (waitForCompletion) {
              try {
                pollConfig = {
                  intervalMs: parsePollBound(
                    this.getNodeParameter('pollIntervalMs', i, 2000),
                    'Poll Interval (Ms)',
                    MIN_POLL_INTERVAL_MS,
                    MAX_POLL_INTERVAL_MS,
                  ),
                  maxWaitSeconds: parsePollBound(
                    this.getNodeParameter('maxWaitSeconds', i, 180),
                    'Max Wait (Seconds)',
                    MIN_MAX_WAIT_SECONDS,
                    MAX_WAIT_SECONDS,
                  ),
                };
              } catch (error) {
                throw new NodeOperationError(
                  this.getNode(),
                  error instanceof Error ? error.message : 'Invalid deep research polling bounds.',
                  { itemIndex: i },
                );
              }
            }
            let current = await dealportApiRequest(this, 'POST', '/api/v1/research', {}, {
              company_id: companyId,
            });
            if (pollConfig) {
              const { intervalMs, maxWaitSeconds } = pollConfig;
              const deadline = Date.now() + maxWaitSeconds * 1000;
              const getStatus = (payload: IDataObject): string => {
                const nested = payload.data as IDataObject | undefined;
                return String(nested?.status ?? payload.status ?? '');
              };
              const getResearchId = (payload: IDataObject): string => {
                const nested = payload.data as IDataObject | undefined;
                return String(nested?.research_id ?? payload.research_id ?? '');
              };
              const researchId = getResearchId(current);
              while (researchId && getStatus(current) === 'running') {
                const remainingMs = deadline - Date.now();
                if (!Number.isFinite(remainingMs) || remainingMs <= 0) {
                  throw new NodeOperationError(
                    this.getNode(),
                    `Timed out waiting for Dealport research ${researchId} after ${maxWaitSeconds}s.`,
                    { itemIndex: i },
                  );
                }
                await sleepMs(Math.min(intervalMs, remainingMs));
                current = await dealportApiRequest(
                  this,
                  'GET',
                  `/api/v1/research/${encodeURIComponent(researchId)}`,
                );
              }
            }
            pushJsonItems([current], i);
          } else {
            throw new NodeOperationError(
              this.getNode(),
              `Unsupported Company operation: ${operation}`,
              { itemIndex: i },
            );
          }
        } else if (resource === 'building') {
          if (operation === 'searchBuildings') {
            const borough = (this.getNodeParameter('borough', i) as string).trim().toUpperCase();
            const minUnits = Number(this.getNodeParameter('minUnits', i, 10));
            const q = (this.getNodeParameter('buildingQuery', i, '') as string).trim();
            const loanDueBy = Number(this.getNodeParameter('loanDueBy', i, 0));
            const loanHolder = (this.getNodeParameter('loanHolder', i, '') as string).trim();
            const signal = (this.getNodeParameter('signal', i, '') as string).trim();
            const limit = Number(this.getNodeParameter('buildingLimit', i, 25));
            const cursor = (this.getNodeParameter('buildingCursor', i, '') as string).trim();

            const qs: IDataObject = {
              borough,
              min_units: minUnits,
              limit,
            };
            if (q) qs.q = q;
            if (loanDueBy > 0) qs.loan_due_by = loanDueBy;
            if (loanHolder) qs.loan_holder = loanHolder;
            if (signal) qs.signal = signal;
            if (cursor) qs.cursor = cursor;

            const response = await dealportApiRequest(this, 'GET', '/api/v1/buildings', qs);
            const returnFull = Boolean(
              this.getNodeParameter('buildingReturnFullResponse', i, false),
            );
            if (!returnFull && Array.isArray(response.data)) {
              pushJsonItems(response.data as IDataObject[], i);
            } else {
              pushJsonItems([response], i);
            }
          } else if (operation === 'researchBuildingOwners') {
            const bbls = splitCsvList(this.getNodeParameter('bbls', i, ''));
            if (bbls.length === 0) {
              throw new NodeOperationError(
                this.getNode(),
                'At least one 10-digit NYC building BBL is required.',
                { itemIndex: i },
              );
            }
            const confirmMaxUsd = Number(this.getNodeParameter('confirmMaxUsd', i, 0));
            const projectName = (
              this.getNodeParameter('buildingProjectName', i, '') as string
            ).trim();
            const projectId = (this.getNodeParameter('buildingProjectId', i, '') as string).trim();

            const body: IDataObject = { bbls };
            if (confirmMaxUsd > 0) {
              body.confirm_max_usd = confirmMaxUsd;
            }
            if (projectName) body.project_name = projectName;
            if (projectId) body.project_id = projectId;

            const response = await dealportApiRequest(
              this,
              'POST',
              '/api/v1/buildings/owners',
              {},
              body,
            );
            pushJsonItems([response], i);
          } else {
            throw new NodeOperationError(
              this.getNode(),
              `Unsupported Building operation: ${operation}`,
              { itemIndex: i },
            );
          }
        } else if (resource === 'ownerContact') {
          const companyId = (this.getNodeParameter('ownerCompanyId', i) as string).trim();
          if (!companyId) {
            throw new NodeOperationError(this.getNode(), 'Company ID is required.', {
              itemIndex: i,
            });
          }
          const person = (this.getNodeParameter('personName', i, '') as string).trim();
          const body: IDataObject = { company_id: companyId };
          if (person) body.person = person;

          if (operation === 'findOwner') {
            const response = await dealportApiRequest(this, 'POST', '/api/v1/owners', {}, body);
            pushJsonItems([response], i);
          } else if (operation === 'findContact') {
            const role = (this.getNodeParameter('contactRole', i, '') as string).trim();
            if (role) body.role = role;
            const response = await dealportApiRequest(this, 'POST', '/api/v1/contacts', {}, body);
            pushJsonItems([response], i);
          } else {
            throw new NodeOperationError(
              this.getNode(),
              `Unsupported Owner & Contact operation: ${operation}`,
              { itemIndex: i },
            );
          }
        } else if (resource === 'projectBlocklist') {
          if (operation === 'annotateCompanies') {
            const mode = this.getNodeParameter('annotationMode', i, 'single') as string;
            const body: IDataObject = {};

            if (mode === 'batch') {
              const rawItems = this.getNodeParameter('annotateItemsJson', i);
              const parsed =
                typeof rawItems === 'string' ? (JSON.parse(rawItems) as unknown) : rawItems;
              if (!Array.isArray(parsed) || parsed.length === 0) {
                throw new NodeOperationError(
                  this.getNode(),
                  'Batch Items (JSON Array) must be a non-empty JSON array.',
                  { itemIndex: i },
                );
              }
              body.items = parsed as IDataObject[];
            } else {
              const companyId = (this.getNodeParameter('annotateCompanyId', i) as string).trim();
              if (!companyId) {
                throw new NodeOperationError(this.getNode(), 'Company ID is required.', {
                  itemIndex: i,
                });
              }
              body.company_id = companyId;
              body.score = Number(this.getNodeParameter('score', i, 80));
              body.verdict = this.getNodeParameter('verdict', i, 'qualified') as string;
              const rationale = (this.getNodeParameter('rationale', i, '') as string).trim();
              if (rationale) body.rationale = rationale;

              const rawCustomFields = this.getNodeParameter('customFieldsJson', i, '{}');
              const parsedFields =
                typeof rawCustomFields === 'string'
                  ? (JSON.parse(rawCustomFields || '{}') as IDataObject)
                  : ((rawCustomFields ?? {}) as IDataObject);
              if (parsedFields && Object.keys(parsedFields).length > 0) {
                body.custom_fields = parsedFields;
              }
            }

            const projectName = (
              this.getNodeParameter('annotateProjectName', i, '') as string
            ).trim();
            const projectId = (this.getNodeParameter('annotateProjectId', i, '') as string).trim();
            const agentLabel = (this.getNodeParameter('agentLabel', i, '') as string).trim();
            const watch = Boolean(this.getNodeParameter('annotateWatch', i, false));

            if (projectName) body.project_name = projectName;
            if (projectId) body.project_id = projectId;
            if (agentLabel) body.agent_label = agentLabel;
            if (watch) body.watch = true;

            const response = await dealportApiRequest(
              this,
              'POST',
              '/api/v1/annotations',
              {},
              body,
            );
            pushJsonItems([response], i);
          } else if (operation === 'addToBlocklist') {
            const entries = splitCsvList(this.getNodeParameter('blocklistEntries', i, ''));
            if (entries.length === 0) {
              throw new NodeOperationError(
                this.getNode(),
                'At least one domain, company name, or company UUID is required.',
                { itemIndex: i },
              );
            }
            const defaultReason = (
              this.getNodeParameter('blocklistReason', i, 'manual') as string
            ).trim();
            const body: IDataObject = {
              entries,
              ...(defaultReason ? { default_reason: defaultReason } : {}),
            };
            const response = await dealportApiRequest(
              this,
              'POST',
              '/api/v1/blocklist',
              {},
              body,
            );
            pushJsonItems([response], i);
          } else if (operation === 'listBlocklist') {
            const reason = (this.getNodeParameter('listBlocklistReason', i, '') as string).trim();
            const qs: IDataObject = {};
            if (reason) qs.reason = reason;
            const response = await dealportApiRequest(this, 'GET', '/api/v1/blocklist', qs);
            const returnFull = Boolean(
              this.getNodeParameter('blocklistReturnFullResponse', i, false),
            );
            const nested = response.data as IDataObject | undefined;
            if (!returnFull && nested && Array.isArray(nested.entries)) {
              pushJsonItems(nested.entries as IDataObject[], i);
            } else {
              pushJsonItems([response], i);
            }
          } else {
            throw new NodeOperationError(
              this.getNode(),
              `Unsupported Project & Blocklist operation: ${operation}`,
              { itemIndex: i },
            );
          }
        } else if (resource === 'account') {
          if (operation === 'getBalance') {
            const response = await dealportApiRequest(this, 'GET', '/api/v1/balance');
            const payload = (response.data as IDataObject | undefined) ?? response;
            pushJsonItems([payload], i);
          } else {
            throw new NodeOperationError(
              this.getNode(),
              `Unsupported Account operation: ${operation}`,
              { itemIndex: i },
            );
          }
        } else {
          throw new NodeOperationError(this.getNode(), `Unsupported resource: ${resource}`, {
            itemIndex: i,
          });
        }
      } catch (error) {
        if (this.continueOnFail()) {
          returnData.push({
            json: {
              error: error instanceof Error ? error.message : String(error),
            },
            pairedItem: { item: i },
          });
          continue;
        }
        if (error instanceof NodeOperationError || error instanceof NodeApiError) {
          throw error;
        }
        throw new NodeApiError(this.getNode(), error as JsonObject, { itemIndex: i });
      }
    }

    return [returnData];
  }
}
