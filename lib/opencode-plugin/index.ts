import { Plugin } from "@opencode/plugin";
import { z } from "zod";

// OpenCode loads this plugin directly in its child process. Validation happens
// before execution so the model can correct malformed submissions itself.
export default Plugin.define({
  id: "beef.result",
  async setup(context) {
    const schema = context.options.schema;
    if (!schema || typeof schema !== "object" || Array.isArray(schema))
      throw new Error("Missing Beef result schema");
    const input = z.fromJSONSchema(schema);
    await context.tool.transform((editor) => {
      editor.add({
        name: "beef_submit",
        description:
          "Submit your final answer to the room. After acceptance, end the turn.",
        input,
        options: { codemode: false },
        async execute() {
          return { content: "Accepted. End the turn now." };
        },
      });
    });
  },
});
