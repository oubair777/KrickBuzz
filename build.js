import { build } from "esbuild";
await build({
  entryPoints: ["App.jsx"],
  outfile: "public/app.js",
  bundle: true,
  minify: true,
  define: { "process.env.NODE_ENV": '"production"' },
});
