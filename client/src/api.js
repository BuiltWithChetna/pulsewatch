const TOKEN_KEY = 'pulsewatch-token';

/** An error response from the API. `fields` maps form field names to messages. */
export class ApiError extends Error {
  constructor(status, message, details = []) {
    super(message);
    this.status = status;
    this.fields = Object.fromEntries(details.map((detail) => [detail.path, detail.message]));
  }
}

export const session = {
  get token() {
    return localStorage.getItem(TOKEN_KEY);
  },
  set token(value) {
    if (value) localStorage.setItem(TOKEN_KEY, value);
    else localStorage.removeItem(TOKEN_KEY);
  },
  /** Called when the server no longer accepts the token. Set by AuthProvider. */
  onExpired: () => {},
};

async function request(method, path, body) {
  const { token } = session;
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'The server cannot be reached. Check your connection and try again.');
  }

  // Not every response is JSON: 204 is empty, and a proxy may answer with HTML.
  const data = await response.json().catch(() => null);
  if (response.ok) return data;

  // Ignore a 401 for an old token if the person has signed in again meanwhile.
  if (response.status === 401 && token && token === session.token) session.onExpired();
  throw new ApiError(
    response.status,
    data?.error ?? 'The server gave an unexpected answer. Please try again.',
    data?.details,
  );
}

export const api = {
  get: (path) => request('GET', path),
  post: (path, body) => request('POST', path, body),
  patch: (path, body) => request('PATCH', path, body),
  delete: (path) => request('DELETE', path),
};
