export class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export const badRequest = (code, message, details) => new ApiError(400, code, message, details);
export const unauthorized = (message = '请先登录') => new ApiError(401, 'UNAUTHORIZED', message);
export const forbidden = (message = '没有权限执行该操作') => new ApiError(403, 'FORBIDDEN', message);
export const notFound = (message = '资源不存在') => new ApiError(404, 'NOT_FOUND', message);
export const conflict = (code, message, details) => new ApiError(409, code, message, details);

export function requireString(value, field, { min = 1, max = 500 } = {}) {
  if (typeof value !== 'string') throw badRequest('INVALID_INPUT', `${field} 必须为字符串`);
  const trimmed = value.trim();
  if (trimmed.length < min || trimmed.length > max) {
    throw badRequest('INVALID_INPUT', `${field} 长度需在 ${min} 到 ${max} 个字符之间`);
  }
  return trimmed;
}

export function optionalString(value, field, options = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw badRequest('INVALID_INPUT', `${field} 必须为字符串`);
  if (value.trim() === '') return '';
  return requireString(value, field, options);
}

export function requireInt(value, field, { min = -Infinity, max = Infinity } = {}) {
  if (!Number.isInteger(value) || value < min || value > max) {
    throw badRequest('INVALID_INPUT', `${field} 必须为 ${min} 到 ${max} 之间的整数`);
  }
  return value;
}

export function requireNumber(value, field, { min = -Infinity, max = Infinity } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
    throw badRequest('INVALID_INPUT', `${field} 必须为 ${min} 到 ${max} 之间的数字`);
  }
  return value;
}
