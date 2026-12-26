export function getBearerToken(request) {
  const header = request.headers.authorization || request.headers.Authorization;
  if (typeof header !== 'string') return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}
