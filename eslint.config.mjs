import babel from "@babel/eslint-parser";
import sonar from "eslint-plugin-sonarjs";

export default [
  {
    files: ["**/*.ts"],
    languageOptions: {
      parser: babel,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: { plugins: ["@babel/plugin-syntax-typescript"] },
      },
    },
  },
  {
    files: ["**/*.{mjs,ts,js}"],
    plugins: { sonar },
    rules: {
      "no-unreachable": "error",
      "no-constant-binary-expression": "error",
      "no-unsafe-finally": "error",
      "no-debugger": "error",
      "no-async-promise-executor": "error",
      "no-duplicate-imports": "error",
      "no-self-assign": "error",
      "sonar/cognitive-complexity": ["error", 15],
    },
  },
];
