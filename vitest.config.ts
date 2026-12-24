import { defineConfig } from "vitest/config";

export default defineConfig({
    test: {
        environment: "jsdom",
        // Git worktrees in .claude/ have their own copy of the specs.
        exclude: ["**/node_modules/**", "**/dist/**", ".claude/**"]
    }
});
