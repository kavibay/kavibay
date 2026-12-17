import { widgetAgentPrompt } from "./widgetAgentPrompt";

function check(condition: boolean, message: string) {
  if (!condition) throw new Error(message);
}

const plain = widgetAgentPrompt("todo-copy", "  bigger checkboxes \n");
check(plain.includes('update widget "todo-copy"'), "names the widget package");
check(plain.endsWith("Changes I want: bigger checkboxes"), "ends with the trimmed request");
check(!plain.includes("set up the connection"), "no setup steps when the agent is connected");

const withSetup = widgetAgentPrompt("todo-copy", "", "SETUP STEPS");
check(withSetup.includes("SETUP STEPS\n\nChanges I want: "), "setup steps come before the request");
check(withSetup.endsWith("Changes I want: "), "an empty request leaves the line open to type into");

console.log("widgetAgentPrompt.assert: ok");
