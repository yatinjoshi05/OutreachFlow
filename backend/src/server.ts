import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import {
  HttpError,
  PipelineService,
  ValidationError,
  type ApproveDraftInput,
  type CreateProspectInput,
  type RecordProviderEventInput,
  type RejectDraftInput,
} from './services/pipeline.ts';

function setCorsHeaders(res: ServerResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  setCorsHeaders(res);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new ValidationError('Request body must be a JSON object.');
    }
    return parsed as Record<string, unknown>;
  } catch (err) {
    if (err instanceof ValidationError) {
      throw err;
    }
    throw new ValidationError('Invalid JSON in request body.');
  }
}

function parsePositiveId(raw: string, label: string): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) {
    throw new ValidationError(`Invalid ${label} id "${raw}".`);
  }
  return id;
}

export function createAppServer(service: PipelineService): Server {
  return createServer(async (req, res) => {
    setCorsHeaders(res);

    if (req.method === 'OPTIONS') {
      res.statusCode = 204;
      res.end();
      return;
    }

    const url = new URL(req.url ?? '/', `http://${req.headers.host ?? '127.0.0.1'}`);
    const pathname = url.pathname;
    const method = req.method ?? 'GET';

    try {
      if (method === 'GET' && pathname === '/api/health') {
        sendJson(res, 200, service.getHealth());
        return;
      }

      if (method === 'GET' && pathname === '/api/integrations/status') {
        sendJson(res, 200, service.getIntegrationStatus());
        return;
      }

      if (method === 'GET' && pathname === '/api/prospects') {
        sendJson(res, 200, service.listProspects());
        return;
      }

      if (method === 'POST' && pathname === '/api/prospects') {
        const body = await readJsonBody(req);
        const result = service.createProspect(body as CreateProspectInput);
        sendJson(res, 201, result);
        return;
      }

      const prospectMatch = pathname.match(/^\/api\/prospects\/([^/]+)$/);
      if (method === 'GET' && prospectMatch) {
        const prospectId = parsePositiveId(prospectMatch[1], 'prospect');
        sendJson(res, 200, service.getProspectDetail(prospectId));
        return;
      }

      const researchMatch = pathname.match(/^\/api\/prospects\/([^/]+)\/research$/);
      if (method === 'POST' && researchMatch) {
        const prospectId = parsePositiveId(researchMatch[1], 'prospect');
        sendJson(res, 200, await service.researchProspect(prospectId));
        return;
      }

      const draftMatch = pathname.match(/^\/api\/prospects\/([^/]+)\/draft$/);
      if (method === 'POST' && draftMatch) {
        const prospectId = parsePositiveId(draftMatch[1], 'prospect');
        sendJson(res, 200, await service.draftEmail(prospectId));
        return;
      }

      const hubspotSyncMatch = pathname.match(/^\/api\/prospects\/([^/]+)\/hubspot-sync$/);
      if (method === 'POST' && hubspotSyncMatch) {
        const prospectId = parsePositiveId(hubspotSyncMatch[1], 'prospect');
        sendJson(res, 200, await service.syncProspectToHubSpot(prospectId));
        return;
      }

      const checkRepliesMatch = pathname.match(/^\/api\/prospects\/([^/]+)\/check-replies$/);
      if (method === 'POST' && checkRepliesMatch) {
        const prospectId = parsePositiveId(checkRepliesMatch[1], 'prospect');
        sendJson(res, 200, await service.checkProspectReplies(prospectId));
        return;
      }

      const validateMatch = pathname.match(/^\/api\/drafts\/([^/]+)\/validate$/);
      if (method === 'POST' && validateMatch) {
        const draftId = parsePositiveId(validateMatch[1], 'draft');
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          service.validateDraft(
            draftId,
            body as { subject?: unknown; body?: unknown }
          )
        );
        return;
      }

      const approveMatch = pathname.match(/^\/api\/drafts\/([^/]+)\/approve$/);
      if (method === 'POST' && approveMatch) {
        const draftId = parsePositiveId(approveMatch[1], 'draft');
        const body = await readJsonBody(req);
        sendJson(res, 200, service.approveDraft(draftId, body as ApproveDraftInput));
        return;
      }

      const rejectMatch = pathname.match(/^\/api\/drafts\/([^/]+)\/reject$/);
      if (method === 'POST' && rejectMatch) {
        const draftId = parsePositiveId(rejectMatch[1], 'draft');
        const body = await readJsonBody(req);
        sendJson(res, 200, service.rejectDraft(draftId, body as RejectDraftInput));
        return;
      }

      const sendMatch = pathname.match(/^\/api\/drafts\/([^/]+)\/send$/);
      if (method === 'POST' && sendMatch) {
        const draftId = parsePositiveId(sendMatch[1], 'draft');
        const result = await service.sendDraft(draftId);
        sendJson(res, 200, result);
        return;
      }

      if (method === 'GET' && pathname === '/api/activity') {
        sendJson(res, 200, service.getActivity());
        return;
      }

      if (method === 'GET' && pathname === '/api/suppression') {
        sendJson(res, 200, service.listSuppressionList());
        return;
      }

      if (method === 'POST' && pathname === '/api/suppression') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          201,
          service.addSuppression(body.email, body.reason, body.source)
        );
        return;
      }

      if (method === 'POST' && pathname === '/api/events/provider') {
        const body = await readJsonBody(req);
        sendJson(
          res,
          200,
          service.recordProviderEvent(body as RecordProviderEventInput)
        );
        return;
      }

      sendJson(res, 404, { error: `Route ${method} ${pathname} not found.` });
    } catch (err) {
      if (err instanceof HttpError) {
        sendJson(res, err.statusCode, {
          error: err.message,
          ...(err.payload ?? {}),
        });
        return;
      }
      console.error('Unhandled server error:', err);
      sendJson(res, 500, { error: 'Internal server error' });
    }
  });
}
