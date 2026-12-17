export const DEFAULT_DEALPORT_BASE_URL = 'https://app.dealport.com';

const TRUSTED_HOSTNAME_PATTERN =
  /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*dealport\.com$/;

export const TRUSTED_DEALPORT_BASE_URL_PATTERN =
  /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*dealport\.com(?::443)?\/*$/i;

export const DEALPORT_TEST_BASE_URL_EXPRESSION =
  `={{typeof $credentials.baseUrl === "string" && /${TRUSTED_DEALPORT_BASE_URL_PATTERN.source}/i.test($credentials.baseUrl.trim()) ? $credentials.baseUrl.trim().replace(/\\/+$/, "").toLowerCase().replace(/:443$/, "") : ($credentials.baseUrl === undefined || $credentials.baseUrl === null || (typeof $credentials.baseUrl === "string" && $credentials.baseUrl.trim() === "") ? "${DEFAULT_DEALPORT_BASE_URL}" : null)}}`;

export function resolveDealportBaseUrl(rawBaseUrl: unknown): string {
  if (rawBaseUrl === undefined || rawBaseUrl === null) {
    return DEFAULT_DEALPORT_BASE_URL;
  }
  if (typeof rawBaseUrl !== 'string') {
    throw new Error('Dealport Base URL must be an HTTPS dealport.com URL.');
  }

  const trimmed = rawBaseUrl.trim();
  if (!trimmed) {
    return DEFAULT_DEALPORT_BASE_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error('Dealport Base URL is not a valid URL.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Dealport Base URL must use HTTPS.');
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new Error('Dealport Base URL must not include embedded username or password.');
  }
  if (parsed.port !== '') {
    throw new Error('Dealport Base URL must use the default HTTPS port (443).');
  }
  if (parsed.pathname.replace(/\/+$/, '') !== '' || parsed.search !== '' || parsed.hash !== '') {
    throw new Error('Dealport Base URL must not include a path, query string, or fragment.');
  }

  const hostname = parsed.hostname.toLowerCase();
  const isTrustedHost = hostname === 'dealport.com' || hostname.endsWith('.dealport.com');
  if (!isTrustedHost || hostname.length > 253 || !TRUSTED_HOSTNAME_PATTERN.test(hostname)) {
    throw new Error('Dealport Base URL host must be dealport.com or a *.dealport.com subdomain.');
  }

  if (!TRUSTED_DEALPORT_BASE_URL_PATTERN.test(trimmed)) {
    throw new Error('Dealport Base URL must be a valid HTTPS dealport.com origin.');
  }

  return `https://${hostname}`;
}
