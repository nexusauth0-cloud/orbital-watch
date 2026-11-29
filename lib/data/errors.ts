/** Public-facing error classes used to select safe HTTP status codes and messages. */
export class DatabaseUnavailableError extends Error {
  constructor(message = "Database unavailable") {
    super(message);
    this.name = "DatabaseUnavailableError";
  }
}

export class SyncAlreadyRunningError extends Error {
  constructor(message = "A synchronization is already running") {
    super(message);
    this.name = "SyncAlreadyRunningError";
  }
}

export class ProviderUnavailableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderUnavailableError";
  }
}
