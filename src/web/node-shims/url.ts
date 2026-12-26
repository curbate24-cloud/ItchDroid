export interface ParsedUrl {
  href?: string;
  protocol: string | null;
  slashes?: boolean | null;
  host: string | null;
  hostname: string | null;
  port: string | null;
  pathname: string | null;
  path: string | null;
  search: string | null;
  query: string | null;
  hash: string | null;
}

/**
 * Browser-safe subset of Node's `url.parse` built on WHATWG `URL`.
 * Used by `src/renderer/util/url.ts` via the `renderer/bridge` alias.
 */
export function parse(input: string): ParsedUrl {
  try {
    const parsed = new URL(input);
    const hasSlashes = input.includes("://");
    return {
      href: parsed.href,
      protocol: parsed.protocol || null,
      slashes: hasSlashes,
      host: parsed.host || null,
      hostname: parsed.hostname || null,
      port: parsed.port || null,
      pathname: parsed.pathname || null,
      path: `${parsed.pathname}${parsed.search}`,
      search: parsed.search || null,
      query: parsed.search ? parsed.search.slice(1) : null,
      hash: parsed.hash || null,
    };
  } catch {
    // Match Node's lenient handling for relative paths or scheme-less inputs
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(input);
    const protocol = schemeMatch ? `${schemeMatch[1].toLowerCase()}:` : null;
    const hashIdx = input.indexOf("#");
    const hash = hashIdx >= 0 ? input.slice(hashIdx) : null;
    const beforeHash = hashIdx >= 0 ? input.slice(0, hashIdx) : input;
    const queryIdx = beforeHash.indexOf("?");
    const search = queryIdx >= 0 ? beforeHash.slice(queryIdx) : null;
    const query = queryIdx >= 0 ? beforeHash.slice(queryIdx + 1) : null;
    const pathname =
      queryIdx >= 0 ? beforeHash.slice(0, queryIdx) : beforeHash;
    return {
      href: input,
      protocol,
      slashes: false,
      host: null,
      hostname: null,
      port: null,
      pathname: pathname || null,
      path: `${pathname}${search ?? ""}` || null,
      search,
      query,
      hash,
    };
  }
}

export function format(urlObject: Partial<ParsedUrl> | string): string {
  if (typeof urlObject === "string") {
    return urlObject;
  }
  const protocol = urlObject.protocol ?? "";
  const slashes = urlObject.slashes ? "//" : "";
  const host =
    urlObject.host ??
    (urlObject.hostname
      ? `${urlObject.hostname}${urlObject.port ? `:${urlObject.port}` : ""}`
      : "");
  const pathname = urlObject.pathname ?? "";
  const search =
    urlObject.search ?? (urlObject.query ? `?${urlObject.query}` : "");
  const hash = urlObject.hash ?? "";
  return `${protocol}${slashes}${host}${pathname}${search}${hash}`;
}
