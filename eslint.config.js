import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

// The layers and who may import whom are checked by
// scripts/check-layers.mjs, not here.
export default tseslint.config(
  {
    ignores: [
      "dist/**",
      "node_modules/**",
      "src-tauri/target/**",
      "src-tauri/gen/**",
      // Plugins that come with the app, as their repository has them.
      "src-tauri/builtin-plugins/**",
      ".claude/**",
      ".cache/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  reactHooks.configs.flat.recommended,
  {
    files: ["src/**/*.{ts,tsx}"],
    languageOptions: { globals: globals.browser },
    rules: {
      // A value of unknown shape is `unknown`, narrowed where it is read.
      "@typescript-eslint/no-explicit-any": "error",
      // These compiler-oriented rules reject intentional latest-value refs
      // and adapter patterns used by Milkdown. The conventional hooks rules
      // remain enabled, including dependency checking and rules-of-hooks.
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
      "react-hooks/immutability": "off",
      "react-hooks/static-components": "off",
      "react-hooks/exhaustive-deps": "error",
    },
  },
  {
    files: ["src/**/*.{ts,tsx}"],
    ignores: [
      "**/*.test.*",
      "src/platform/ipc.ts",
      "src/platform/bindings/**",
      "src/platform/prefs/SettingsContext.tsx",
      "src/editor/extension-points.ts",
      "src/editor/api.ts",
      "src/platform/i18n/strings.ts",
    ],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            "ExportNamedDeclaration[source.value=/^\\./], ExportAllDeclaration[source.value=/^\\./]",
          message:
            "Import the name from the module that declares it; only the folder facades re-export.",
        },
        {
          selector:
            "CallExpression[callee.property.name='replace'][arguments.0.value=/^\\{[a-zA-Z]+\\}$/]",
          message:
            "Fill a template with fill(template, { name }) (platform/i18n/fill.ts).",
        },
        {
          selector:
            "MemberExpression[property.name='isComposing'], BinaryExpression[right.value=229]",
          message:
            "Ask isImeKey(event, view?) (platform/utils/ime.ts) whether a key belongs to an input method.",
        },
      ],
    },
  },
  {
    files: [
      "src/panels/plugins/host/runtime/**/*.js",
      "public/plugins/**/*.js",
    ],
    ignores: ["public/plugins/**/lib/**"],
    languageOptions: {
      sourceType: "script",
      globals: {
        ...globals.browser,
        textus: "readonly",
        acquireTextusApi: "readonly",
        exports: "writable",
        module: "writable",
      },
    },
  },
  {
    // Parts of one script, joined at build time: each alone names what
    // another declares.
    files: [
      "src/panels/plugins/host/runtime/host-*.js",
      "src/panels/plugins/host/runtime/webview-*.js",
    ],
    rules: {
      "no-undef": "off",
      "no-redeclare": "off",
      "@typescript-eslint/no-unused-vars": "off",
    },
  },
  {
    files: ["scripts/**/*.mjs", "*.config.{js,ts}", "vite.*.ts"],
    languageOptions: { globals: globals.node },
  },
);
