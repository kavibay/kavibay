/** Plain-language names for runtime package permissions, for a widget's Settings > Permissions. */
const INFO: Record<string, { title: string; hint: string }> = {
  "storage.instance": { title: "Save its data", hint: "Keeps this widget's own data on this computer" },
  "network.declared": { title: "Internet access", hint: "Calls the web addresses this widget lists" },
  "background.pop": {
    title: "Run in the background",
    hint: "Keeps running while Kavibay is hidden and may bring its card to the front",
  },
  "clipboard.write": { title: "Copy to clipboard", hint: "Puts text on your clipboard when you click" },
  "open.external": { title: "Open links", hint: "Opens https links in your browser" },
};

export function permissionInfo(id: string): { known: boolean; title: string; hint: string } {
  const info = INFO[id];
  return info ? { known: true, ...info } : { known: false, title: id, hint: "" };
}
