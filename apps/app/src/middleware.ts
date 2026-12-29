// SPDX-License-Identifier: AGPL-3.0-only WITH AdditionRef-diffdevil-premium-interface-exception-1.0
/**
 * Every request: compose the runtime, authenticate the protected routes, resolve the viewer,
 * and stamp the response with the App's security and private-cache headers. A refused
 * session goes to sign-in with its reason; nothing protected renders first. Liveness and
 * the sign-in page answer even when the Worker is not yet configured.
 */
import { defineMiddleware } from 'astro:middleware';
import { createAppRuntime } from './lib/runtime.mjs';
import { premium } from './premium/index.mjs';
import { openSession, pageHeaders, securityHeaders, cookieValue, SESSION_COOKIE } from './lib/routes.mjs';
import { resolveViewer } from './lib/viewer.mjs';
import { analyticalRoute, analyticalRepositoryNames, openAnalyticalShell, renewalPendingMessage } from './lib/analytical-request.mjs';

const PUBLIC = [/^\/sign-in$/u, /^\/auth\//u, /^\/health\//u, /^\/fragments\//u];

export const onRequest = defineMiddleware(async (context, next) => {
  if (context.isPrerendered) return next();
  const { pathname } = context.url;
  if (pathname === '/render/app-entrance') {
    if (!context.locals.publicEntrance) return new Response('Not found', { status: 404, headers: pageHeaders(context.locals.app) });
    const response = await next();
    // The same URL may serve a private session on the next request. Never share either variant through a cache.
    for (const [name,value] of Object.entries({ ...securityHeaders(context.locals.app), 'Cache-Control':'private, no-store', Vary:'Cookie' })) response.headers.set(name,value);
    return response;
  }
  // Internal render targets are reachable only by this request's authenticated rewrite.
  if (pathname.startsWith('/render/analytical-')) {
    if (!context.locals.analyticalUrl) return new Response('Not found', { status: 404, headers: pageHeaders(context.locals.app) });
    const response = await next();
    for (const [name, value] of Object.entries(pageHeaders(context.locals.app))) response.headers.set(name, value);
    return response;
  }
  const analytical = analyticalRoute(pathname);
  const render = context.request.headers.get('x-diffdevil-render') ?? (context.url.searchParams.get('render') === 'document' ? 'page' : null);
  const isPublic = PUBLIC.some(pattern => pattern.test(pathname));
  let configurationProblem: string | undefined;
  // The Worker environment is read lazily: the header fragment prerenders in Node, where the cloudflare module does not exist.
  try { const { env } = await import('cloudflare:workers'); context.locals.app = createAppRuntime(env as unknown as Env, { premium }); }
  catch (error) { configurationProblem = error instanceof Error ? error.message : 'unknown configuration problem'; }
  context.locals.configurationProblem = configurationProblem;
  const entranceRequest = pathname === '/' && !context.request.headers.has('x-diffdevil-render');
  let rootSessionChecked = false;
  if (entranceRequest) {
    const refusal = configurationProblem || await openAnalyticalShell(context.request, context.locals.app, cookieValue, SESSION_COOKIE);
    if (refusal) {
      context.locals.publicEntrance = true;
      return context.rewrite('/render/app-entrance');
    }
    rootSessionChecked = true;
  }
  if (configurationProblem && (!isPublic || pathname.startsWith('/auth/'))) {
    return new Response(`The App is not configured: ${configurationProblem}`, { status: 503, headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...securityHeaders() } });
  }
  if (!isPublic) {
    const runtime = context.locals.app;
    if (analytical && !['page', 'navigation', 'notifications', 'enrichment'].includes(render ?? '')) {
      const refusal = rootSessionChecked ? null : await openAnalyticalShell(context.request, runtime, cookieValue, SESSION_COOKIE);
      if (refusal) return context.redirect(`/sign-in?reason=${encodeURIComponent(refusal)}`, 303);
      context.locals.analyticalUrl = context.url.href;
      context.locals.deferChrome = true;
      return context.rewrite(`/render/analytical-shell${context.url.search}`);
    }
    const opened = await openSession(context.request, runtime);
    if ('refusal' in opened) {
      if (opened.refusal === 'E_AUTH_REFRESH_PENDING') {
        return new Response(renewalPendingMessage, {
          status: 503, headers: { ...pageHeaders(runtime), 'x-diffdevil-refusal': opened.refusal }
        });
      }
      if (analytical && opened.refusal === 'E_AUTHORIZATION_UNAVAILABLE') return new Response('Current authorization could not be established. Retry this view.', { status: 503, headers: pageHeaders(runtime) });
      return context.redirect(`/sign-in?reason=${encodeURIComponent(opened.refusal)}`, 303);
    }
    context.locals.session = opened;
    const explicitRepositories = analyticalRepositoryNames(context.url);
    const explicitFiles = analytical?.section === 'files' && explicitRepositories.length > 0;
    const independentFilesChrome = explicitFiles && (render === 'navigation' || render === 'notifications');
    const filesEnrichment = explicitFiles && render === 'enrichment';
    context.locals.independentFilesChrome = independentFilesChrome;
    try { context.locals.viewer = await resolveViewer({ reads: opened.reads, actor: opened.actor, store: runtime.store, entitlement: runtime.entitlement, cache: runtime.cache,
      // Only a fresh data response can add the explicit selection to the independent inventory.
      explicitRepositories: independentFilesChrome ? [] : explicitRepositories,
      excludeRepositories: independentFilesChrome ? explicitRepositories : [],
      withholdUnconfirmedExplicit: filesEnrichment }); }
    catch (error) {
      const code = (error as { code?: string })?.code === 'E_GITHUB_RATE_LIMIT' ? 'E_GITHUB_RATE_LIMIT' : 'E_PROVIDER_UNAVAILABLE';
      if (analytical) return new Response('Current repository access could not be read. Retry this view.', { status: 503, headers: pageHeaders(runtime) });
      return context.redirect(`/sign-in?reason=${encodeURIComponent(code)}`, 303);
    }
    if (analytical) {
      const selectionWithheld = explicitFiles && !independentFilesChrome && explicitRepositories.some(name => !context.locals.viewer.repositories
        .some((repository: { fullName: string }) => repository.fullName.toLowerCase() === name.toLowerCase()));
      context.locals.filesSelectionWithheld = selectionWithheld;
      context.locals.analyticalUrl = context.url.href;
      context.locals.deferChrome = context.url.searchParams.get('render') !== 'document';
      context.locals.deferPremium = render === 'page' && context.url.searchParams.get('render') !== 'document';
      if (context.locals.deferPremium) {
        runtime.analytics = runtime.baseAnalytics;
        runtime.deferPremium = true;
      }
      if (render === 'navigation' || render === 'notifications') return context.rewrite(`/render/analytical-${render}${context.url.search}`);
      // A late refusal must replace the common scope as well as the premium body. Reuse
      // the normal Files document with this request's freshly resolved, narrower viewer.
      if (render === 'enrichment' && !selectionWithheld) return context.rewrite(`/render/analytical-premium${context.url.search}`);
    }
  }
  const response = await next();
  for (const [name, value] of Object.entries(pathname.startsWith('/auth/') || pathname.startsWith('/health/') ? securityHeaders() : pageHeaders(context.locals.app))) response.headers.set(name, value);
  return response;
});
