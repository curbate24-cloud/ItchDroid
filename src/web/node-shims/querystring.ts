export type ParsedUrlQuery = Record<string, string | string[]>;
export type ParsedUrlQueryInput = Record<
  string,
  string | number | boolean | readonly (string | number | boolean)[] | null | undefined
>;

/**
 * Browser-safe subset of Node's `querystring` built on `URLSearchParams`.
 */
export function parse(str: string): ParsedUrlQuery {
  const params = new URLSearchParams(str);
  const result: ParsedUrlQuery = {};
  for (const [key, value] of params.entries()) {
    const existing = result[key];
    if (existing === undefined) {
      result[key] = value;
    } else if (Array.isArray(existing)) {
      existing.push(value);
    } else {
      result[key] = [existing, value];
    }
  }
  return result;
}

export function stringify(obj: ParsedUrlQueryInput = {}): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) {
      continue;
    }
    if (Array.isArray(value)) {
      for (const item of value) {
        if (item !== undefined && item !== null) {
          params.append(key, String(item));
        }
      }
    } else {
      params.append(key, String(value));
    }
  }
  return params.toString();
}
