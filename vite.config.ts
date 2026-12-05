/// <reference types="vitest/config" />

import { copyFile } from "node:fs/promises";
import { defineConfig } from "vite";
import dts from "vite-plugin-dts";
import pkg from "./package.json" with { type: "json" };

// Every dependency and peer stays an import, subpaths included (`vue/server-renderer`).
const external = [...Object.keys(pkg.dependencies), ...Object.keys(pkg.peerDependencies)].map(
    (name) => new RegExp(`^${name.replace("/", "\\/")}(/|$)`)
);

export default defineConfig({
    plugins: [
        dts({
            tsconfigPath: "./tsconfig.json",
            include: ["src/**/*.ts"],
            exclude: ["src/**/__tests__/**"],
            compilerOptions: { noEmit: false, declaration: true },
            bundleTypes: true,
            // The package is "type": "module", so TypeScript reads a .d.ts as ESM. require()
            // gets its own copy as .d.cts, read as CommonJS, matching the .cjs it describes.
            afterBuild: async (emitted) => {
                for (const file of emitted.keys()) {
                    if (file.endsWith(".d.ts")) await copyFile(file, file.replace(/\.d\.ts$/, ".d.cts"));
                }
            }
        })
    ],
    build: {
        // Node 18, the oldest the package supports, runs ES2022.
        target: "es2022",
        // Readable output: stack traces in an app point at real names, and the app's own
        // build minifies it anyway.
        minify: false,
        lib: {
            // Paths are relative to the project root.
            entry: { index: "src/index.ts", axios: "src/axios/index.ts" },
            fileName: (format, entryName) =>
                format === "es" ? `${entryName}.js` : `${entryName}.${format}`,
            formats: ["es", "cjs"]
        },
        rolldownOptions: { external }
    },
    test: {
        environment: "jsdom",
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
