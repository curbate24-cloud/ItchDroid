import env from "common/env";

const browserApp = {
  getName: () => "itch",
  isPackaged: process.env.NODE_ENV === "production",
};

export default {
  ...env,
  isCanary: env.isCanary(browserApp),
  channel: env.channel(browserApp),
  appName: env.appName(browserApp),
  development: env.development(browserApp),
  production: env.production(browserApp),
};
