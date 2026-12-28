import base from "./vitest.config.ts";
const b = base as any;
const probe = b.test.projects.find((p: any) => p.test?.name === "probe");
export default { ...b, test: { ...b.test, projects: undefined, ...probe.test, retry: 0, include: ["src/main/host/chrome/chromeEngine.integration.test.ts"], maxWorkers: 1, globalSetup: undefined, sequence: undefined } };
