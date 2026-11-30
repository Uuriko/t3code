import { FileDiff, parsePatchFiles, registerCustomTheme } from "@pierre/diffs";
import light from "@pierre/theme/pierre-light";
import dark from "@pierre/theme/pierre-dark";

registerCustomTheme("pierre-light", async () => light);
registerCustomTheme("pierre-dark", async () => dark);

export function showPatch(container: HTMLElement, patch: string) {
  const files = parsePatchFiles(patch).flatMap(section => section.files);
  if (!files.length || files.length > 32) throw new Error("Use the original patch.");
  const views: FileDiff[] = [];
  const dispose = () => {
    for (const view of views) view.cleanUp();
    container.replaceChildren();
  };
  try {
    for (const fileDiff of files) {
      const view = new FileDiff({
        diffStyle: matchMedia("(max-width: 600px)").matches ? "unified" : "split",
        diffIndicators: "classic", overflow: "wrap", lineDiffType: "none",
        preferredHighlighter: "shiki-js", disableErrorHandling: true,
      });
      views.push(view);
      view.render({ containerWrapper: container, fileDiff: { ...fileDiff, lang: "text" } });
    }
  } catch (err) { dispose(); throw err; }
  return dispose;
}
