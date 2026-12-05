/// <reference types="vitest/config" />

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
            bundleTypes: true
        })
    ],
    build: {
        // Node 20.19, the oldest the package supports, runs ES2022.
        target: "es2022",
        // Readable output: stack traces in an app point at real names, and the app's own
        // build minifies it anyway.
        minify: false,
        lib: {
            // Paths are relative to the project root.
            entry: { index: "src/index.ts", axios: "src/axios/index.ts" },
            fileName: (_format, entryName) => `${entryName}.js`,
            // ES modules only. require() loads them too (Node 20.19+ and 22.12+), and gets
            // the same module import does, so an app that does both shares one instance
            // and one onUnauthenticated handler instead of two copies with their own.
            formats: ["es"]
        },
        rolldownOptions: { external }
    },
    test: {
        environment: "jsdom",
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
