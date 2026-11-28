export class TaskNotFoundError extends Error {
  constructor(id: string) {
    super(`Task ${id} was not found.`);
    this.name = "TaskNotFoundError";
  }
}

export class InvalidTaskStateError extends Error {
  constructor(from: string, to: string) {
    super(`A ${from} task cannot become ${to}.`);
    this.name = "InvalidTaskStateError";
  }
}

export class InvalidPostUrlError extends Error {
  constructor(platform: string) {
    super(`That link is not a ${platform} URL. Paste the link to the post you published.`);
    this.name = "InvalidPostUrlError";
  }
}

export class BriefTooCloseError extends Error {
  constructor(readonly sharedWords: number) {
    super(`The brief repeats ${sharedWords} words from the source in a row. It must recreate the pattern, not the text.`);
    this.name = "BriefTooCloseError";
  }
}

export class AccountSuspendedError extends Error {
  constructor() {
    super("This account has been suspended.");
    this.name = "AccountSuspendedError";
  }
}

export class EmailInUseError extends Error {
  constructor() {
    super("That email already belongs to a different account.");
    this.name = "EmailInUseError";
  }
}
