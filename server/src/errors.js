export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
  }
}

export function badRequest(message, code = "VALIDATION_ERROR") {
  return new ApiError(400, code, message);
}
