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
