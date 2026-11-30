import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    exclude: ["**/node_modules/**", "**/private_backup/**"],
    coverage: {
      provider: "v8",
      reportsDirectory: "coverage",
      reporter: ["text", "json-summary", "html"],
      include: ["src/js/**/*.js"],
      exclude: [
        "src/js/ui/components/**",
        "src/js/ui/modals/**",
        "src/js/types.js",
        "src/js/core/version.js",
      ],
    },
  },
});
