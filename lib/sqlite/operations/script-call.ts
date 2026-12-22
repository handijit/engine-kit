import { EngineError } from "@handijitcom/engine-kit";

import type { OperationTable } from "./operation-table";

/**
 * Calls one of the engine's operations from a sample or a setup script: its value, or its refusal
 * thrown (everything the script wrote is then undone).
 */
type SampleCall = <T = Record<string, unknown>>(
  channel: string,
  input?: unknown
) => T;

/** `call` of a script over the data process's operations; `sentence` opens what a refusal says. */
const scriptCall =
  (
    ops: OperationTable,
    {
      caller,
      sentence,
      reason,
    }: {
      readonly caller: string;
      readonly sentence: string;
      readonly reason: string;
    }
  ): SampleCall =>
  <T>(channel: string, input?: unknown): T => {
    const run = ops[channel];
    if (run === undefined)
      throw new TypeError(`${caller}: no operation "${channel}"`);
    const answer = run(input) as {
      ok?: boolean;
      value?: unknown;
      code?: string;
      message?: string;
    } | null;
    if (answer?.ok === false)
      throw new EngineError(
        `${sentence} ${answer.message as string}`,
        "BLOCKED",
        {
          details: {
            reason,
            channel,
            code: answer.code as string,
            message: answer.message as string,
          },
        }
      );
    return (
      answer?.ok === true && "value" in answer ? answer.value : answer
    ) as T;
  };

export type { SampleCall };
export { scriptCall };
