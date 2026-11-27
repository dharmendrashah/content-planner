import { createServices, parseEnv, type Services } from "@planner/infrastructure";

const store = globalThis as unknown as { __planner?: Services };

export const getServices = (): Services => {
  store.__planner ??= createServices(parseEnv(process.env));
  return store.__planner;
};
