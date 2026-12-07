import type {
  IAuthenticateGeneric,
  Icon,
  ICredentialTestRequest,
  ICredentialType,
  INodeProperties,
} from 'n8n-workflow';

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
  ];

  authenticate: IAuthenticateGeneric = {
    type: 'generic',
    properties: {
      headers: {
        Authorization: '=Bearer {{$credentials.apiKey}}',
      },
    },
  };

  test: ICredentialTestRequest = {
    request: {
      baseURL: 'https://app.dealport.com',
      url: '/api/v1/balance',
      method: 'GET',
    },
  };
}
