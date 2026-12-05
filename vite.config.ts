/// <reference types="vitest/config" />

import { defineConfig } from "vite";
import { resolve } from "node:path";
import dts from "vite-plugin-dts";

export default defineConfig({
    plugins: [
        dts({
            tsconfigPath: "./tsconfig.json",
            include: ["src/**/*.ts"],
            compilerOptions: { noEmit: false, declaration: true },
            bundleTypes: true
        })
    ],
    build: {
        target: "esnext",
        lib: {
            entry: {
                index: resolve(__dirname, "src/index.ts"),
                axios: resolve(__dirname, "src/axios/index.ts")
            },
            fileName: (format, entryName) =>
                format === "es" ? `${entryName}.js` : `${entryName}.${format}`,
            formats: ["es", "cjs"]
        },
        rolldownOptions: {
            external: ["axios", "vue", "@qnx/client"]
        }
    },
    test: {
        globals: true,
        environment: "jsdom",
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
