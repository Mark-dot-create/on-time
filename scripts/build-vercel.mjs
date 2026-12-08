// Packages the app for Vercel in its "Build Output" format, so it can be
// deployed straight from this laptop with `vercel deploy --prebuilt`:
//   .vercel/output/static/           the built web app (from dist/)
//   .vercel/output/functions/api/…   one bundled file per server function
import { cp, mkdir, rm, writeFile } from "node:fs/promises";
import { build } from "vite";

const OUTPUT = ".vercel/output";
/** Each function, and files it reads at run time (next to its code). */
const FUNCTIONS = {
  assistant: {},
  "bus-trip": { "data/mtd-gtfs.zip": "server/data/mtd-gtfs.zip" },
  "canvas-feed": {},
  "delete-account": {},
  // Leave reminders plan the bus on rainy and snowy days.
  "send-reminders": { "data/mtd-gtfs.zip": "server/data/mtd-gtfs.zip" },
};
/** Seconds a function may run, when it needs longer than Vercel's default. */
const MAX_DURATION = {
  // Gemini's free tier can be slow; askGemini tries two models, 12 s each.
  assistant: 30,
  // Each browser due may wait on Canvas and a push service, 10 s each.
  "send-reminders": 30,
};

await rm(OUTPUT, { recursive: true, force: true });
await mkdir(OUTPUT, { recursive: true });
await writeFile(`${OUTPUT}/config.json`, JSON.stringify({ version: 3 }));
await cp("dist", `${OUTPUT}/static`, { recursive: true });

for (const [name, files] of Object.entries(FUNCTIONS)) {
  const functionDir = `${OUTPUT}/functions/api/${name}.func`;
  await build({
    configFile: false,
    logLevel: "warn",
    publicDir: false,
    ssr: { noExternal: true, target: "node" },
    build: {
      ssr: `server/functions/${name}.ts`,
      outDir: functionDir,
      emptyOutDir: true,
      target: "node22",
      rollupOptions: { output: { format: "es", entryFileNames: "index.mjs" } },
    },
  });
  for (const [target, source] of Object.entries(files)) {
    await cp(source, `${functionDir}/${target}`);
  }
  await writeFile(
    `${functionDir}/.vc-config.json`,
    JSON.stringify({
      runtime: "nodejs22.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      ...(MAX_DURATION[name] ? { maxDuration: MAX_DURATION[name] } : {}),
    }),
  );
}
console.log(`Vercel build ready in ${OUTPUT}`);
