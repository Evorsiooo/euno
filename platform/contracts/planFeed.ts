/**
 * Where newer free-plan numbers come from (ADR 0004, decision 7): the list file in the repository the update
 * notice reads. It gives the file's content as parsed JSON, not yet checked, or `null` when it cannot be read.
 */
export interface PlanFeed {
  latest(): Promise<unknown>;
}
