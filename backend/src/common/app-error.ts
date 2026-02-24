export class AppError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
    readonly errors: string[] = [message],
  ) {
    super(message);
    this.name = "AppError";
  }
}
