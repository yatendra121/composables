/// <reference types="vitest/config" />

import { defineConfig } from "vite";
import dts from "vite-plugin-dts";
import pkg from "./package.json" with { type: "json" };

export default defineConfig({
    plugins: [
        dts({
            include: ["src/**/*.ts"],
            exclude: ["src/**/__tests__/**"],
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
            entry: "src/index.ts",
            fileName: "index",
            // ES modules only. require() loads them too (Node 20.19+ and 22.12+), and gets
            // the same module import does, so an app that does both shares one instance.
            formats: ["es"]
        },
        // Every dependency and peer stays an import.
        rolldownOptions: { external: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }) }
    },
    test: {
        environment: "jsdom",
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
