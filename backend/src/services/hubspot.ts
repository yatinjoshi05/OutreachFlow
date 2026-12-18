import {
  BadGatewayError,
  HttpError,
  ServiceUnavailableError,
} from '../errors.ts';

const HUBSPOT_CONTACTS_BASE_URL = 'https://api.hubapi.com/crm/v3/objects/contacts';
const HUBSPOT_CONTACTS_SEARCH_URL = `${HUBSPOT_CONTACTS_BASE_URL}/search`;
const HUBSPOT_TIMEOUT_MS = 15000;

export interface HubSpotConfig {
  accessToken: string;
}

export interface HubSpotDeps {
  fetchImpl?: typeof fetch;
  accessToken?: string;
}

export interface HubSpotProspectInput {
  name: string;
  email: string;
  company: string;
  role: string;
  website?: string;
}

export interface HubSpotSyncResult {
  contactId: string;
  action: 'created' | 'updated';
  syncedAt: string;
}

export function getHubSpotConfig(): HubSpotConfig {
  return {
    accessToken: process.env.HUBSPOT_ACCESS_TOKEN?.trim() ?? '',
  };
}

export function isHubSpotConfigured(deps: HubSpotDeps = {}): boolean {
  const token = (deps.accessToken ?? getHubSpotConfig().accessToken).trim();
  return Boolean(token);
}

function splitName(fullName: string): { firstname: string; lastname: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return { firstname: '', lastname: '' };
  }
  if (parts.length === 1) {
    return { firstname: parts[0], lastname: '' };
  }
  return {
    firstname: parts[0],
    lastname: parts.slice(1).join(' '),
  };
}

async function parseHubSpotError(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { message?: string; category?: string };
    if (body?.message) {
      return `${fallback}: ${body.message}`;
    }
  } catch {
    // Ignore JSON parse failure
  }
  return `${fallback} (HTTP ${response.status})`;
}

export async function syncContactToHubSpot(
  prospect: HubSpotProspectInput,
  _activityNote?: string,
  deps: HubSpotDeps = {}
): Promise<HubSpotSyncResult> {
  const accessToken = (deps.accessToken ?? getHubSpotConfig().accessToken).trim();
  if (!accessToken) {
    throw new ServiceUnavailableError(
      'HUBSPOT_ACCESS_TOKEN is not configured. Set it to sync contacts with HubSpot.'
    );
  }

  const fetchImpl = deps.fetchImpl ?? fetch;
  const { firstname, lastname } = splitName(prospect.name);
  const properties = {
    email: prospect.email.trim(),
    firstname,
    lastname,
    company: prospect.company.trim(),
    website: (prospect.website ?? '').trim(),
    jobtitle: prospect.role.trim(),
  };

  let searchResponse: Response;
  try {
    searchResponse = await fetchImpl(HUBSPOT_CONTACTS_SEARCH_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        filterGroups: [
          {
            filters: [
              {
                propertyName: 'email',
                operator: 'EQ',
                value: properties.email,
              },
            ],
          },
        ],
        limit: 1,
      }),
      signal: AbortSignal.timeout(HUBSPOT_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`HubSpot contact search failed: ${message}`);
  }

  if (searchResponse.status === 429) {
    const detail = await parseHubSpotError(searchResponse, 'HubSpot rate limit exceeded');
    throw new HttpError(429, detail);
  }

  if (!searchResponse.ok) {
    const detail = await parseHubSpotError(searchResponse, 'HubSpot contact search failed');
    throw new BadGatewayError(detail);
  }

  const searchBody = (await searchResponse.json()) as {
    results?: Array<{ id?: string }>;
  };
  const existingId = searchBody.results?.[0]?.id?.trim();

  if (existingId) {
    let updateResponse: Response;
    try {
      updateResponse = await fetchImpl(
        `${HUBSPOT_CONTACTS_BASE_URL}/${encodeURIComponent(existingId)}`,
        {
          method: 'PATCH',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ properties }),
          signal: AbortSignal.timeout(HUBSPOT_TIMEOUT_MS),
        }
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      throw new BadGatewayError(`HubSpot contact update failed: ${message}`);
    }

    if (updateResponse.status === 429) {
      const detail = await parseHubSpotError(updateResponse, 'HubSpot rate limit exceeded');
      throw new HttpError(429, detail);
    }

    if (!updateResponse.ok) {
      const detail = await parseHubSpotError(updateResponse, 'HubSpot contact update failed');
      throw new BadGatewayError(detail);
    }

    return {
      contactId: existingId,
      action: 'updated',
      syncedAt: new Date().toISOString(),
    };
  }

  let createResponse: Response;
  try {
    createResponse = await fetchImpl(HUBSPOT_CONTACTS_BASE_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ properties }),
      signal: AbortSignal.timeout(HUBSPOT_TIMEOUT_MS),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    throw new BadGatewayError(`HubSpot contact create failed: ${message}`);
  }

  if (createResponse.status === 429) {
    const detail = await parseHubSpotError(createResponse, 'HubSpot rate limit exceeded');
    throw new HttpError(429, detail);
  }

  if (!createResponse.ok) {
    const detail = await parseHubSpotError(createResponse, 'HubSpot contact create failed');
    throw new BadGatewayError(detail);
  }

  const createBody = (await createResponse.json()) as { id?: string };
  if (!createBody.id) {
    throw new BadGatewayError('HubSpot contact create returned no contact id.');
  }

  return {
    contactId: createBody.id,
    action: 'created',
    syncedAt: new Date().toISOString(),
  };
}
