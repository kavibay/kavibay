/**
 * A prompt to paste into a coding agent (Claude Code, Codex) that changes one
 * widget through Kavibay's MCP server. The Wizard has the same handoff
 * (`wizardMcpContinuationPrompt`); core may not import it, so the card's
 * Change chat builds its own here.
 */

export function widgetAgentPrompt(packageId: string, request: string, setup?: string): string {
  // With `setup`, one paste works whether or not the agent is connected yet.
  const connect = setup
    ? `If you do not have the Kavibay MCP tools yet, set up the connection first. If you must be restarted before you can use them, say so and stop there; I will paste this prompt again afterwards.\n\n${setup}\n\n`
    : "";
  return `Use Kavibay MCP to update widget ${JSON.stringify(packageId)}.
Read the Kavibay authoring guide and the widget's latest draft first. If no draft exists, read the saved widget and check it out into a draft.
Continue from the existing files, preserve unrelated behavior, and pass the latest revision as expectedRevision when editing. Validate the draft after your changes. Kavibay then offers your change in the widget's own chat with an Apply button, so just tell me in one sentence what you changed; I do not need to open the Widget Wizard.

${connect}Changes I want: ${request.trim()}`;
}
