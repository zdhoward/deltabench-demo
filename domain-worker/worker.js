/**
 * Serves deltabench.zachtech.ca from the Cloudflare Pages project.
 * A Worker custom domain lets wrangler create the DNS record (its OAuth login has no DNS scope);
 * Pages stays the single build and deploy target.
 */
const ORIGIN = "https://deltabench-demo.pages.dev";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    return fetch(new Request(ORIGIN + url.pathname + url.search, request));
  },
};
