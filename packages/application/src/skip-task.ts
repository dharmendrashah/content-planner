import { canTransition } from "@planner/domain";
import { InvalidTaskStateError, TaskNotFoundError } from "./errors";
import type { TaskRepository } from "./ports";

export class SkipTask {
  constructor(private readonly tasks: TaskRepository) {}

  async execute(input: { taskId: string; reason: string }): Promise<void> {
    const task = await this.tasks.findById(input.taskId);
    if (!task) throw new TaskNotFoundError(input.taskId);
    if (!canTransition(task.status, "skipped")) throw new InvalidTaskStateError(task.status, "skipped");
    await this.tasks.markSkipped(task.id, input.reason.trim() || "No reason given");
  }
}
