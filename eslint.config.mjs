import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";
import prettier from "eslint-config-prettier/flat";

export default defineConfig([
    ...nextVitals,
    ...nextTs,
    prettier,
    globalIgnores([
        "**/node_modules/**",
        "**/.next/**",
        "**/.npm-cache/**",
        "**/out/**",
        "**/build/**",
        "**/dist/**",
        "**/coverage/**",
        "**/next-env.d.ts",
        "data/**",
    ]),
    {
        rules: {
            curly: ["error", "all"],
            "@typescript-eslint/no-unused-vars": [
                "error",
                { argsIgnorePattern: "^_", ignoreRestSiblings: true },
            ],
        },
    },
]);
