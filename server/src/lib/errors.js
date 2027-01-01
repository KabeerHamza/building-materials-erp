export class AppError extends Error {
  constructor(status, message, details) {
    super(message);
    this.status = status;
    this.details = details;   // extra fields for the screen, sent next to the message
  }
}
export const bad = (m) => new AppError(400, m);
export const forbidden = (m = 'You do not have access to this.') => new AppError(403, m);
export const notFound = (m = 'Not found.') => new AppError(404, m);
export const conflict = (m, details) => new AppError(409, m, details);
