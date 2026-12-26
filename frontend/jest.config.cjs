module.exports = {
  testEnvironment: "jsdom",
  transform: {"^.+\\.tsx?$": ["ts-jest", {tsconfig: {module:"commonjs",moduleResolution:"node",jsx:"react-jsx"}}]}
};
