/// <reference types="vitest/config" />

import { defineConfig } from "vite";
import dts from "vite-plugin-dts";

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
        target: "esnext",
        lib: {
            // Paths are relative to the project root.
            entry: { index: "src/index.ts", axios: "src/axios/index.ts" },
            fileName: (format, entryName) =>
                format === "es" ? `${entryName}.js` : `${entryName}.${format}`,
            formats: ["es", "cjs"]
        },
        rolldownOptions: {
            external: ["axios", "vue", "@qnx/client"]
        }
    },
    test: {
        environment: "jsdom",
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
