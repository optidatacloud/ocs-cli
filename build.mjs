import { build } from "esbuild";

await build({
  entryPoints: ["actions/login/src/main.ts"],
  outfile: "actions/login/dist/index.js",
  bundle: true,
  minify: true,
  platform: "node",
  target: "node24",
  format: "esm",
  legalComments: "none",
  banner: {
    js: 'import { createRequire } from "node:module"; const require = createRequire(import.meta.url);',
  },
});
