import fs from "node:fs/promises";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { QuizYoutubeLandscapeProps } from "./types";
import { withVideoWebpackOverride } from "./webpack-override";

export async function renderQuizVideo(props: QuizYoutubeLandscapeProps, outputPath: string) {
  await fs.mkdir(path.dirname(outputPath), { recursive: true });

  const entryPoint = path.resolve(globalThis.process.cwd(), "video/entry.ts");
  const bundleLocation = await bundle({
    entryPoint,
    webpackOverride: (config) => withVideoWebpackOverride(config),
  });

  const composition = await selectComposition({
    serveUrl: bundleLocation,
    id: "QuizYoutubeLandscape",
    inputProps: props,
  });

  await renderMedia({
    serveUrl: bundleLocation,
    composition,
    codec: "h264",
    outputLocation: outputPath,
    inputProps: props,
    crf: 20,
    overwrite: true,
  });
}
