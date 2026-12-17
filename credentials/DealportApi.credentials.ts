import type {
  IAuthenticateGeneric,
  Icon,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';
import {
  DEALPORT_TEST_BASE_URL_EXPRESSION,
  DEFAULT_DEALPORT_BASE_URL,
} from './dealportBaseUrl';

export class DealportApi implements ICredentialType {
  name = 'dealportApi';

  displayName = 'Dealport API';

  icon: Icon = 'file:../nodes/Dealport/dealport.svg';

  documentationUrl = 'https://dealport.com/docs';

  properties: INodeProperties[] = [
    {
      displayName: 'API Key',
      name: 'apiKey',
      type: 'string',
      typeOptions: {
        password: true,
      },
      default: '',
      required: true,
      placeholder: 'dp_live_...',
      description:
        'Workspace API key created at https://app.dealport.com/connect?tab=keys (starts with a $5.00 free USD balance)',
    },
    {
      displayName: 'Base URL',
      name: 'baseUrl',
      type: 'options',
      noDataExpression: true,
      options: [
        {
          name: 'Production (app.dealport.com)',
          value: 'https://app.dealport.com',
        },
        {
          name: 'API (api.dealport.com)',
          value: 'https://api.dealport.com',
        },
        {
          name: 'Staging (staging.dealport.com)',
          value: 'https://staging.dealport.com',
        },
      ],
      default: DEFAULT_DEALPORT_BASE_URL,
      required: true,
      description: 'Dealport API environment (restricted to trusted HTTPS dealport.com hosts)',
    },
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.apiKey}}',
      },
    },
  };

  // n8n evaluates test.request directly without running node code, so enforce
  // the same HTTPS dealport.com allowlist in the expression (resolving to null
  // on tampered/legacy untrusted values so the request fails without egress).
  test: ICredentialTestRequest = {
    request: {
      baseURL: DEALPORT_TEST_BASE_URL_EXPRESSION,
      url: '/api/v1/balance',
      method: 'GET',
    },
  };
}
