/*
 * Chrome's DevTools frontend probes this URL on every document load to discover
 * a workspace configuration. Returning 404 cleanly prevents spurious router noise.
 */
export const loader = () => new Response(null, { status: 404 });
