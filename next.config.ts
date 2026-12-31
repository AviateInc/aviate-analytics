import type { NextConfig } from "next";
const config: NextConfig = {
    poweredByHeader: false,
    generateBuildId: () => process.env.AVIATE_BUILD_ID || null,
};
export default config;
