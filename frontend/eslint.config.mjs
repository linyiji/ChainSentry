import next from "eslint-config-next/core-web-vitals";
export default [...next, { ignores: ["src/lib/abis/**", ".next/**"] }];
