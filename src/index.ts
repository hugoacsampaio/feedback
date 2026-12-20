/**
 * Feedback — the Worker.
 *
 * A hand-rolled router: method plus pathname, no framework. Seven routes do not
 * need one, and a framework here would be a runtime dependency in a service
 * that is embedded in every app I build.
 *
 * Anything unmatched is a bodyless 404. There is no index page to discover and
 * nothing to enumerate — this service has no public read path.
 */

import {
  patchReport,
  listReports,
  summariseReports,
  listAppsRoute,
  getReport,
} from './routes/reports.ts';
import { serveEmbed } from './routes/embed.ts';
import { postReport, preflight } from './routes/report.ts';
import { bare } from './lib/http.ts';

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);

    if (pathname === '/report') {
      if (request.method === 'POST') return postReport(request, env);
      if (request.method === 'OPTIONS') return preflight(request, env);
      return bare(405, { allow: 'POST, OPTIONS' });
    }

    if (pathname === '/embed.js') {
      // HEAD as well as GET: this is the one route that behaves like a static
      // asset, and a cache or a link checker asking for its headers should not
      // be told the method is wrong. The runtime drops the body for a HEAD.
      if (request.method === 'GET' || request.method === 'HEAD') return serveEmbed(request);
      return bare(405, { allow: 'GET, HEAD' });
    }

    if (pathname === '/apps') {
      if (request.method === 'GET') return listAppsRoute(request, env);
      return bare(405, { allow: 'GET' });
    }

    if (pathname === '/reports') {
      if (request.method === 'GET') return listReports(request, env);
      return bare(405, { allow: 'GET' });
    }

    // Before the `/reports/:id` branch below, which would otherwise read
    // "summary" as a report id and answer 405 to a GET. Report ids are UUIDs,
    // so this shadows nothing that can exist.
    if (pathname === '/reports/summary') {
      if (request.method === 'GET') return summariseReports(request, env);
      return bare(405, { allow: 'GET' });
    }

    if (pathname.startsWith('/reports/')) {
      const id = decodeURIComponent(pathname.slice('/reports/'.length));
      // `/reports/` with nothing after it is not a report, and neither is
      // `/reports/a/b`. Both fall through to the 404 rather than reaching a
      // query with a nonsense id.
      if (id !== '' && !id.includes('/')) {
        if (request.method === 'GET') return getReport(request, env, id);
        if (request.method === 'PATCH') return patchReport(request, env, id);
        return bare(405, { allow: 'GET, PATCH' });
      }
    }

    return bare(404);
  },
} satisfies ExportedHandler<Env>;
