import path from "node:path";
import { calculateVideoMetadata } from "../calculate-video-metadata";
import { renderQuizVideo } from "../render-quiz-video";
import { getCliHelpText, parseCliArgs } from "./args";

async function main() {
  const parsed = parseCliArgs(globalThis.process.argv.slice(2));
  if (parsed.help) {
    console.log(getCliHelpText());
    globalThis.process.exit(0);
  }

  const metadata = await calculateVideoMetadata(parsed.input);
  const outputPath = parsed.outPath
    ? path.resolve(parsed.outPath)
    : path.resolve(globalThis.process.cwd(), "out", metadata.defaultOutName);

  await renderQuizVideo(metadata.props, outputPath);

  const durationInSeconds = (metadata.durationInFrames / metadata.props.fps).toFixed(2);
  console.log("[video:render] Render completed.");
  console.log(`[video:render] Output: ${outputPath}`);
  console.log(`[video:render] Format: ${metadata.props.videoFormat}`);
  console.log(`[video:render] Duration: ${durationInSeconds}s (${metadata.durationInFrames} frames)`);
}

main().catch((error) => {
  console.error("[video:render] Failed:", error);
  globalThis.process.exit(1);
});
