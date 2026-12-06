/** Extracts a human-readable message from HTTP, Error, or unknown error values. */
export function extractErrorMessage(err: unknown, fallback = 'Unknown error'): string {
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed.length > 0 ? trimmed : fallback;
  }

  if (err && typeof err === 'object') {
    const record = err as Record<string, unknown>;
    const nestedError = record['error'];
    if (nestedError && typeof nestedError === 'object') {
      const nestedRecord = nestedError as Record<string, unknown>;
      if (typeof nestedRecord['detail'] === 'string' && nestedRecord['detail'].trim()) {
        return nestedRecord['detail'];
      }
      if (typeof nestedRecord['message'] === 'string' && nestedRecord['message'].trim()) {
        return nestedRecord['message'];
      }
    }

    if (typeof record['message'] === 'string' && record['message'].trim()) {
      return record['message'];
    }
  }

  if (err instanceof Error && err.message.trim()) {
    return err.message;
  }

  return fallback;
}
